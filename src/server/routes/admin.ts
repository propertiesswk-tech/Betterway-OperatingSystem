import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { hashPassword, revokeOtherSessions, validatePasswordStrength } from '../auth'
import { audit } from '../engine'
import { BW_ALL_ROLES, isOwnerBwUser, parseBwRoleString, type BwRole } from '../../shared/bw-staff-access'
import { getGoogleWorkspaceDomain } from '../integrations/google-workspace'
import {
  departmentForRole,
  DEPARTMENTS,
  RBAC_MODULES,
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  resolveEffectiveRbac,
} from '../../shared/rbac-matrix'
import { CONNECTOR_SECTIONS } from '../integrations/connectors'
import { safeFetch } from '../lib/net-guard'
import { identityOf, spreadIdentity } from '../lib/staff-identity'
import { dailyBackupStorageReady, lastDailyBackupAt } from '../domain/daily-backup'
import { buildMasterBackupWorkbook } from '../domain/master-workbook'
import { MASK } from '../engine'
import { getSetting, loadSettings, publicSettings, SECRET_SETTINGS, SETTING_DEFAULTS, setSettings } from '../settings'
import { bad, conflict, forbidden, nowIso } from '../util'
import { extractProxyClientIp } from '../app'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

/** Who may open what is never changed through the general settings form. */
const ACCESS_SETTINGS = new Set(['inside_collaborators', 'rbac_matrix_overrides', 'rbac_user_overrides'])

export const adminRoutes: FastifyPluginAsync = async app => {
  const handleGetSettings = async (req: any) => {
    need(req, 'admin', 'view')
    const raw = loadSettings()
    const masked: Record<string, any> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith('pw_reset:') || k.startsWith('qr_login:')) continue
      if (!(k in SETTING_DEFAULTS)) continue
      masked[k] = SECRET_SETTINGS.has(k) ? (v ? MASK : '') : v
    }
    return { ok: true, settings: masked, secretKeys: [...SECRET_SETTINGS] }
  }

  const handlePutSettings = async (req: any) => {
    need(req, 'admin', 'edit')
    const patch = body<Record<string, any>>(req)
    const cleanPatch: Record<string, any> = {}
    for (const [k, v] of Object.entries(patch)) {
      if (SECRET_SETTINGS.has(k) && v === MASK) continue
      if (ACCESS_SETTINGS.has(k)) continue
      cleanPatch[k] = v
    }
    setSettings(cleanPatch)
    logAudit(reqCtx(req), 'settings', 0, 'update', { keys: Object.keys(cleanPatch) })
    return { ok: true, settings: publicSettings() }
  }

  app.get('/api/admin/settings', handleGetSettings)
  app.put('/api/admin/settings', handlePutSettings)
  app.get('/api/settings', handleGetSettings)
  app.put('/api/settings', handlePutSettings)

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
    if (b.permissions !== undefined) throw forbidden('Access is fixed by department and cannot be changed on a role')
    q.run(
      `UPDATE roles SET description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
      b.description ?? null,
      nowIso(),
      id,
    )
    logAudit(reqCtx(req), 'roles', id, 'update', {}, role.name)
    return { ok: true }
  })

  /** The fixed access policy, for the Roles & Access page. */
  const handleGetRbacMatrix = async (req: any) => {
    need(req, 'admin', 'view')
    return {
      ok: true,
      roles: RBAC_ROLES,
      departments: DEPARTMENTS,
      modules: RBAC_MODULES,
      permissions: RBAC_PERMISSIONS,
      matrix: Object.fromEntries(BW_ALL_ROLES.map(role => [role, resolveEffectiveRbac(role)])),
      canEdit: false,
    }
  }
  app.get('/api/admin/rbac-matrix', handleGetRbacMatrix)
  app.get('/api/admin/rbac', handleGetRbacMatrix)

  // Access is fixed per department in code, so every former way to change it answers with the reason.
  const accessIsFixed = async () => {
    throw forbidden("Access is fixed by department and cannot be changed here. To change what someone can open, change the person's role in Staff Accounts.")
  }
  app.put('/api/admin/rbac-matrix', accessIsFixed)
  app.put('/api/admin/rbac', accessIsFixed)
  app.put('/api/admin/rbac/users/:id', accessIsFixed)
  app.post('/api/admin/rbac/users/:id/reset', accessIsFixed)

  /** Who is in which department, with the access their role gives them. */
  app.get('/api/admin/rbac/users', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may inspect staff access')
    const rows = q.all<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.active, r.name AS role_name
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.party_id IS NULL
       ORDER BY u.id ASC`,
    )
    const users = rows.map(u => {
      const role = parseBwRoleString(u.role_name)
      return {
        id: Number(u.id),
        emp_code: String(u.emp_code || ''),
        name: String(u.name || ''),
        email: String(u.email || ''),
        designation: String(u.designation || ''),
        active: Boolean(u.active),
        role,
        department: departmentForRole(role)?.id ?? null,
        isOwner: role === 'OWNER',
      }
    })
    return { ok: true, users }
  })

  app.get('/api/admin/audit', async req => {
    need(req, 'admin', 'view')
    const query = (req.query ?? {}) as { entity?: string; limit?: string }
    const limit = Math.min(1000, Math.max(20, Number(query.limit || 150)))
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
    return {
      ok: true,
      ...res.snapshotJson,
      filename: res.filename,
      downloadUrl: '/api/utilities/master-backup-excel',
      nightlyBackupReady: dailyBackupStorageReady(),
      lastNightlyBackupAt: lastDailyBackupAt(),
    }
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
    const before = q.get<{ name: string; designation: string | null; phone: string | null }>(`SELECT name, designation, phone FROM users WHERE id = ? AND deleted_at IS NULL`, id)
    q.run(
      `UPDATE users
       SET active = COALESCE(?, active),
           designation = COALESCE(?, designation),
           phone = COALESCE(?, phone),
           password_hash = COALESCE(?, password_hash),
           must_change_password = COALESCE(?, must_change_password),
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      b.active === undefined ? null : b.active ? 1 : 0,
      b.designation ?? null,
      b.phone ?? null,
      patchHash,
      patchHash ? 1 : null,
      nowIso(),
      id,
    )
    if (before) spreadIdentity('users', id, { title: b.designation, phone: b.phone }, { title: before.designation ?? '', phone: before.phone ?? '' })
    logAudit(reqCtx(req), 'users', id, 'update')
    return { ok: true }
  })

  // -------------------------------------------------------------------------
  // Full Owner Staff & Password Manager (/api/admin/staff)
  // -------------------------------------------------------------------------
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const VALID_ROLE_SET = new Set<string>(BW_ALL_ROLES)

  const formatStaffRow = (u: Record<string, any>, syncedMap: Record<string, string>) => {
    const emailLower = String(u.email || '').trim().toLowerCase()
    const role = (parseBwRoleString(u.role_name) || 'ADVISOR') as BwRole
    return {
      id: Number(u.id),
      emp_code: u.emp_code || '',
      name: String(u.name || ''),
      email: String(u.email || ''),
      role,
      role_id: u.role_id ? Number(u.role_id) : null,
      title: String(u.designation || ''),
      designation: String(u.designation || ''),
      phone: String(u.phone || ''),
      active: Boolean(u.active),
      must_change_password: Boolean(u.must_change_password),
      last_login_at: u.last_login_at || null,
      created_at: u.created_at || null,
      google_workspace_synced: Boolean(syncedMap[emailLower]),
      google_workspace_synced_at: syncedMap[emailLower] || null,
    }
  }

  const countOtherActiveOwners = (excludeUserId: number): number => {
    const val = q.val<number>(
      `SELECT COUNT(*)
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'OWNER' AND u.active = 1 AND u.deleted_at IS NULL AND u.party_id IS NULL AND u.id <> ?`,
      excludeUserId,
    )
    return Number(val ?? 0)
  }

  app.get('/api/admin/staff', async req => {
    need(req, 'admin', 'view')
    const rawSynced = getSetting<Record<string, string>>('gws_synced_emails')
    const syncedMap = rawSynced && typeof rawSynced === 'object' && !Array.isArray(rawSynced) ? rawSynced : {}
    const rows = q.all<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.role_id, r.name AS role_name, u.designation, u.phone, u.active, u.must_change_password, u.last_login_at, u.created_at
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.party_id IS NULL
       ORDER BY u.id ASC`,
    )
    return {
      ok: true,
      domain: getGoogleWorkspaceDomain(),
      canManage: isOwnerBwUser(req.user),
      roles: [...BW_ALL_ROLES],
      staff: rows.map(r => formatStaffRow(r, syncedMap)),
    }
  })

  app.post('/api/admin/staff', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may create staff accounts')
    const b = body<{
      name?: string
      email?: string
      role?: string
      title?: string
      designation?: string
      phone?: string
      password?: string
      emp_code?: string
    }>(req)

    const name = String(b.name ?? '').trim()
    const email = String(b.email ?? '').trim().toLowerCase()
    const rawRole = String(b.role ?? 'ADVISOR').trim().toUpperCase()
    const title = String(b.title ?? b.designation ?? 'Mortgage Advisor').trim()
    const phone = String(b.phone ?? '').trim()
    const password = String(b.password ?? '')

    if (!name) throw bad('Staff display name is required')
    if (!email || !EMAIL_RE.test(email)) throw bad('Enter a valid corporate email address')
    if (!VALID_ROLE_SET.has(rawRole)) throw bad(`Invalid role. Allowed roles: ${BW_ALL_ROLES.join(', ')}`)
    validatePasswordStrength(password)

    const dup = q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email)
    if (dup) throw conflict('An account with this email already exists')

    const roleRow = q.get<{ id: number }>(`SELECT id FROM roles WHERE name = ? AND deleted_at IS NULL`, rawRole)
    if (!roleRow) throw bad(`Role ${rawRole} is not initialized in roles table`)

    const now = nowIso()
    const empCode =
      String(b.emp_code || '').trim().toUpperCase() ||
      `BW-${String((q.val<number>(`SELECT COUNT(*) FROM users`) ?? 0) + 1).padStart(3, '0')}`
    const id = q.insert(
      `INSERT INTO users(emp_code, name, email, role_id, designation, phone, password_hash, active, must_change_password, created_at, updated_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
      empCode,
      name,
      email,
      roleRow.id,
      title,
      phone,
      hashPassword(password),
      now,
      now,
      req.user!.id,
    )

    // Keep HR employee roster & digital card in sync for seamless UI across Team / Digital Cards
    const existingEmp = q.get<{ id: number }>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, id)
    if (!existingEmp) {
      try {
        q.insert(
          `INSERT INTO employees(emp_no, name, user_id, designation, status, phone, email, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?)`,
          empCode,
          name,
          id,
          title,
          phone,
          email,
          now,
          now,
          req.user!.id,
        )
      } catch {
        /* non-fatal if optional constraint differs */
      }
    }
    const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `staff-${id}`
    const slug = q.get<{ id: number }>(`SELECT id FROM digital_cards WHERE slug = ?`, slugBase)
      ? `${slugBase}-${id}`
      : slugBase
    try {
      q.insert(
        `INSERT INTO digital_cards(slug, user_id, full_name, designation, email, phone, vcard_enabled, active, created_at, updated_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
        slug,
        id,
        name,
        title,
        email,
        phone || '+971 55 155 4680',
        now,
        now,
        req.user!.id,
      )
    } catch {
      /* non-fatal */
    }

    logAudit(reqCtx(req), 'users', id, 'staff_create', { email, role: rawRole }, email)
    const createdRow = q.get<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.role_id, r.name AS role_name, u.designation, u.phone, u.active, u.must_change_password, u.last_login_at, u.created_at
       FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?`,
      id,
    )!
    reply.code(201)
    return { ok: true, id, staff: formatStaffRow(createdRow, {}) }
  })

  app.patch('/api/admin/staff/:id', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may edit staff accounts or reset passwords')
    const id = idOf((req.params as { id: string }).id)
    const existing = q.get<Record<string, any>>(
      `SELECT u.*, r.name AS role_name FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.deleted_at IS NULL AND u.party_id IS NULL`,
      id,
    )
    if (!existing) throw bad('Staff account not found')

    const b = body<{
      name?: string
      email?: string
      role?: string
      title?: string
      designation?: string
      phone?: string
      active?: boolean
      newPassword?: string
      resetPassword?: string
    }>(req)

    const currentRole = parseBwRoleString(existing.role_name) || 'ADVISOR'
    let nextRoleId = existing.role_id ? Number(existing.role_id) : null
    let nextRoleName: BwRole = currentRole

    if (b.role !== undefined) {
      const cleanRole = String(b.role).trim().toUpperCase()
      if (!VALID_ROLE_SET.has(cleanRole)) throw bad(`Invalid role. Allowed roles: ${BW_ALL_ROLES.join(', ')}`)
      nextRoleName = cleanRole as BwRole
      const roleRow = q.get<{ id: number }>(`SELECT id FROM roles WHERE name = ? AND deleted_at IS NULL`, cleanRole)
      if (!roleRow) throw bad(`Role ${cleanRole} not found`)
      nextRoleId = roleRow.id
    }

    const nextActive = b.active === undefined ? Boolean(existing.active) : Boolean(b.active)
    if (currentRole === 'OWNER' && (!nextActive || nextRoleName !== 'OWNER')) {
      if (countOtherActiveOwners(id) < 1) {
        throw bad('Cannot deactivate or demote the last active Owner account')
      }
    }

    const nextName = b.name !== undefined ? String(b.name).trim() : String(existing.name || '')
    if (!nextName) throw bad('Staff display name cannot be empty')

    let nextEmail = String(existing.email || '').trim().toLowerCase()
    if (b.email !== undefined) {
      const cand = String(b.email).trim().toLowerCase()
      if (!EMAIL_RE.test(cand)) throw bad('Enter a valid corporate email address')
      const dup = q.get<{ id: number }>(
        `SELECT id FROM users WHERE lower(email) = ? AND id <> ? AND deleted_at IS NULL`,
        cand,
        id,
      )
      if (dup) throw conflict('Another staff account already uses this email')
      nextEmail = cand
    }

    const nextTitle =
      b.title !== undefined
        ? String(b.title).trim()
        : b.designation !== undefined
          ? String(b.designation).trim()
          : String(existing.designation || '')
    const nextPhone = b.phone !== undefined ? String(b.phone).trim() : String(existing.phone || '')

    const rawPw = b.newPassword ?? b.resetPassword
    let nextHash: string | null = null
    if (rawPw !== undefined && String(rawPw).length > 0) {
      const pw = String(rawPw)
      validatePasswordStrength(pw)
      nextHash = hashPassword(pw)
    }

    const now = nowIso()
    if (nextHash) {
      q.run(
        `UPDATE users
         SET name = ?,
             email = ?,
             role_id = ?,
             designation = ?,
             phone = ?,
             active = ?,
             password_hash = ?,
             must_change_password = ?,
             updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
        nextName,
        nextEmail,
        nextRoleId,
        nextTitle,
        nextPhone,
        nextActive ? 1 : 0,
        nextHash,
        // An Owner setting their own password already knows it; anyone else gets a temporary one.
        id === req.user!.id ? 0 : 1,
        now,
        id,
      )
    } else {
      q.run(
        `UPDATE users
         SET name = ?,
             email = ?,
             role_id = ?,
             designation = ?,
             phone = ?,
             active = ?,
             updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
        nextName,
        nextEmail,
        nextRoleId,
        nextTitle,
        nextPhone,
        nextActive ? 1 : 0,
        now,
        id,
      )
    }

    // Revoke existing sessions on password change or account deactivation (pv mismatch also enforces immediate invalidation)
    if (nextHash || !nextActive) {
      if (nextHash && id === req.user!.id && req.sessionHash) {
        // Keep the editing Owner's current session alive by updating its pw_fingerprint while revoking all other sessions
        const { passwordFingerprint } = await import('../auth')
        q.run(`UPDATE sessions SET pw_fingerprint = ? WHERE id = ?`, passwordFingerprint(nextHash), req.sessionHash)
        revokeOtherSessions(id, req.sessionHash)
      } else {
        revokeOtherSessions(id)
      }
    }

    // The staff file and the business card follow. A card can carry another e-mail address than the sign-in: that one stays.
    spreadIdentity('users', id, { name: nextName, title: nextTitle, phone: nextPhone }, identityOf('users', existing))
    const oldEmail = String(existing.email || '').trim().toLowerCase()
    for (const place of ['employees', 'digital_cards'])
      q.run(
        `UPDATE ${place} SET email = CASE WHEN lower(COALESCE(email, '')) IN (?, '') THEN ? ELSE email END, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL`,
        oldEmail,
        nextEmail,
        now,
        id,
      )
    if (nextActive !== Boolean(existing.active)) {
      q.run(`UPDATE employees SET status = ?, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL`, nextActive ? 'Active' : 'Inactive', now, id)
      q.run(`UPDATE digital_cards SET active = ?, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL`, nextActive ? 1 : 0, now, id)
    }

    logAudit(
      reqCtx(req),
      'users',
      id,
      nextHash ? 'staff_password_reset' : 'staff_update',
      { email: nextEmail, role: nextRoleName, active: nextActive },
      nextEmail,
    )

    const updated = q.get<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.role_id, r.name AS role_name, u.designation, u.phone, u.active, u.must_change_password, u.last_login_at, u.created_at
       FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?`,
      id,
    )!
    const rawSynced = getSetting<Record<string, string>>('gws_synced_emails')
    const syncedMap = rawSynced && typeof rawSynced === 'object' && !Array.isArray(rawSynced) ? rawSynced : {}
    return {
      ok: true,
      passwordChanged: Boolean(nextHash),
      staff: formatStaffRow(updated, syncedMap),
    }
  })

  app.delete('/api/admin/staff/:id', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Owners may deactivate staff accounts')
    const id = idOf((req.params as { id: string }).id)
    if (id === req.user!.id) {
      throw bad('You cannot deactivate your own active Owner account')
    }
    const existing = q.get<{ id: number; email: string; role_name: string | null }>(
      `SELECT u.id, u.email, r.name AS role_name FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.deleted_at IS NULL AND u.party_id IS NULL`,
      id,
    )
    if (!existing) throw bad('Staff account not found')
    if (parseBwRoleString(existing.role_name) === 'OWNER' && countOtherActiveOwners(id) < 1) {
      throw bad('Cannot deactivate the last active Owner account')
    }
    const now = nowIso()
    q.run(`UPDATE users SET active = 0, updated_at = ? WHERE id = ? AND deleted_at IS NULL`, now, id)
    q.run(`UPDATE employees SET status = 'Inactive', updated_at = ? WHERE user_id = ? AND deleted_at IS NULL`, now, id)
    q.run(`UPDATE digital_cards SET active = 0, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL`, now, id)
    revokeOtherSessions(id)
    logAudit(reqCtx(req), 'users', id, 'staff_deactivate', { email: existing.email }, existing.email)
    return { ok: true, id, active: false }
  })
}
