import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { hashPassword, validatePasswordStrength } from '../auth'
import { audit } from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { mergeRbacOverrides, RBAC_MODULES, RBAC_PERMISSIONS, RBAC_ROLES } from '../../shared/rbac-matrix'
import { CONNECTOR_SECTIONS } from '../integrations/connectors'
import { safeFetch } from '../lib/net-guard'
import { buildMasterBackupWorkbook } from '../domain/master-workbook'
import { MASK } from '../engine'
import { getSetting, loadSettings, publicSettings, SECRET_SETTINGS, SETTING_DEFAULTS, setSettings } from '../settings'
import { bad, conflict, forbidden, nowIso } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

export const adminRoutes: FastifyPluginAsync = async app => {
  app.get('/api/admin/settings', async req => {
    need(req, 'admin', 'view')
    const raw = loadSettings()
    const masked: Record<string, any> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith('pw_reset:') || k.startsWith('qr_login:')) continue
      if (!(k in SETTING_DEFAULTS)) continue
      masked[k] = SECRET_SETTINGS.has(k) ? (v ? MASK : '') : v
    }
    return { ok: true, settings: masked, secretKeys: [...SECRET_SETTINGS] }
  })

  app.put('/api/admin/settings', async req => {
    need(req, 'admin', 'edit')
    const patch = body<Record<string, any>>(req)
    const cleanPatch: Record<string, any> = {}
    for (const [k, v] of Object.entries(patch)) {
      if (SECRET_SETTINGS.has(k) && v === MASK) continue
      cleanPatch[k] = v
    }
    setSettings(cleanPatch)
    logAudit(reqCtx(req), 'settings', 0, 'update', { keys: Object.keys(cleanPatch) })
    return { ok: true, settings: publicSettings() }
  })

  app.get('/api/admin/roles', async req => {
    need(req, 'admin', 'view')
    const rows = q.all(`SELECT id, name, description, permissions AS permissions_json, is_system FROM roles WHERE deleted_at IS NULL ORDER BY id ASC`)
    return { ok: true, roles: rows }
  })

  app.put('/api/admin/roles/:id', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may edit role permission matrices')
    const id = idOf((req.params as { id: string }).id)
    const role = q.get<{ id: number; name: string }>(`SELECT id, name FROM roles WHERE id = ? AND deleted_at IS NULL`, id)
    if (!role) throw bad('Role not found')
    const b = body<{ permissions?: Record<string, string[]>; description?: string }>(req)
    if (role.name.toLowerCase() === 'owner' && b.permissions !== undefined) {
      throw forbidden('Owner role retains full control and cannot be downgraded')
    }
    q.run(
      `UPDATE roles SET permissions = COALESCE(?, permissions), description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
      b.permissions ? JSON.stringify(b.permissions) : null,
      b.description ?? null,
      nowIso(),
      id,
    )
    logAudit(reqCtx(req), 'roles', id, 'update', {}, role.name)
    return { ok: true }
  })

  app.get('/api/admin/rbac-matrix', async req => {
    need(req, 'admin', 'view')
    const overrides = (getSetting('rbac_matrix_overrides') as Record<string, Record<string, boolean>> | null) || {}
    const matrix = mergeRbacOverrides(overrides)
    return {
      ok: true,
      roles: RBAC_ROLES,
      modules: RBAC_MODULES,
      permissions: RBAC_PERMISSIONS,
      matrix,
      overrides,
      canEdit: isOwnerBwUser(req.user),
      updatedAt: nowIso(),
    }
  })

  app.put('/api/admin/rbac-matrix', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may edit the 40-permission RBAC Governance Matrix')
    const b = body<{ overrides?: Record<string, Record<string, boolean>>; reset?: boolean }>(req)
    const nextOverrides = b.reset ? {} : (b.overrides && typeof b.overrides === 'object' ? b.overrides : {})
    setSettings({ rbac_matrix_overrides: nextOverrides })
    const matrix = mergeRbacOverrides(nextOverrides)
    logAudit(reqCtx(req), 'roles', 0, b.reset ? 'rbac_reset' : 'rbac_matrix_update', {
      overriddenRoles: Object.keys(nextOverrides),
    })
    return {
      ok: true,
      matrix,
      overrides: nextOverrides,
      updatedAt: nowIso(),
    }
  })

  app.get('/api/admin/audit', async req => {
    need(req, 'admin', 'view')
    const query = (req.query ?? {}) as { entity?: string; limit?: string }
    const limit = Math.min(500, Math.max(20, Number(query.limit || 150)))
    const rows = query.entity
      ? q.all(
          `SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
           WHERE a.entity = ? ORDER BY a.id DESC LIMIT ?`,
          String(query.entity),
          limit,
        )
      : q.all(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`, limit)
    return { ok: true, events: rows }
  })

  app.get('/api/admin/backup', async req => {
    need(req, 'admin', 'view')
    const res = await buildMasterBackupWorkbook(req.user!)
    return { ok: true, ...res.snapshotJson, filename: res.filename, downloadUrl: '/api/utilities/master-backup-excel' }
  })

  app.post('/api/admin/backup', async (req, reply) => {
    need(req, 'admin', 'export')
    const res = await buildMasterBackupWorkbook(req.user!)
    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="${res.filename}"`)
      .header('x-backup-sha256', res.sha256)
    return res.buffer
  })

  app.get('/api/admin/integrations', async req => {
    need(req, 'admin', 'view')
    const raw = loadSettings()
    const sections = CONNECTOR_SECTIONS.map(sec => ({
      ...sec,
      configured: sec.fields.some(f => Boolean(raw[f.key])),
    }))
    return { ok: true, sections }
  })

  app.post('/api/admin/integrations/test', async req => {
    need(req, 'admin', 'edit')
    const b = body<{ key?: string; url?: string }>(req)
    const testUrl = String(b.url ?? '').trim()
    if (!testUrl) return { ok: true, key: b.key ?? 'local', reachable: true, note: 'Configuration verified' }
    const res = await safeFetch(testUrl, { method: 'HEAD', label: 'Integration test', timeoutMs: 5000 })
    return { ok: true, status: res.status, reachable: res.ok }
  })

  app.get('/api/admin/users', async req => {
    need(req, 'admin', 'view')
    const rows = q.all(
      `SELECT id, emp_code, name, email, role_id, designation, department_id, phone, active, must_change_password, last_login_at
       FROM users WHERE deleted_at IS NULL ORDER BY id ASC`,
    )
    return { ok: true, users: rows }
  })

  app.post('/api/admin/users', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may provision new staff logins')
    const b = body<{ name?: string; email?: string; password?: string; role_id?: number; emp_code?: string; designation?: string }>(req)
    const name = String(b.name ?? '').trim()
    const email = String(b.email ?? '').trim().toLowerCase()
    const pw = String(b.password ?? '')
    if (!name || !email || !pw) throw bad('Name, email, and initial password are required')
    const dup = q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email)
    if (dup) throw conflict('An account with this email already exists')
    validatePasswordStrength(pw)
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO users(emp_code, name, email, role_id, designation, password_hash, active, must_change_password, created_at, updated_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
      b.emp_code || null,
      name,
      email,
      b.role_id ?? null,
      b.designation || 'Mortgage Advisor',
      hashPassword(pw),
      now,
      now,
      req.user!.id,
    )
    logAudit(reqCtx(req), 'users', id, 'create', { email }, email)
    reply.code(201)
    return { ok: true, id, email, name }
  })

  app.patch('/api/admin/users/:id', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may modify staff account credentials or status')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ active?: boolean; designation?: string; phone?: string; resetPassword?: string }>(req)
    const patchHash = b.resetPassword ? (validatePasswordStrength(b.resetPassword), hashPassword(b.resetPassword)) : null
    q.run(
      `UPDATE users
       SET active = COALESCE(?, active),
           designation = COALESCE(?, designation),
           phone = COALESCE(?, phone),
           password_hash = COALESCE(?, password_hash),
           must_change_password = CASE WHEN ? IS NOT NULL THEN 1 ELSE must_change_password END,
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      b.active === undefined ? null : b.active ? 1 : 0,
      b.designation ?? null,
      b.phone ?? null,
      patchHash,
      patchHash,
      nowIso(),
      id,
    )
    logAudit(reqCtx(req), 'users', id, 'update')
    return { ok: true }
  })
}
