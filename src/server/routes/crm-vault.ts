import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { MASK, nextSeq } from '../engine'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { decryptSecret, encryptSecret, hmacWithAppSecret } from '../settings'
import { bad, forbidden, notFound, nowIso, todayStr } from '../util'
import { body, idOf, logAudit, reqCtx } from './helpers'

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 4) return MASK
  return `+971 *** *** ${digits.slice(-4)}`
}

function maskEmail(raw: string): string {
  const parts = raw.split('@')
  if (parts.length !== 2) return MASK
  return `${parts[0]!.slice(0, 2)}***@${parts[1]}`
}

export const crmVaultRoutes: FastifyPluginAsync = async app => {
  app.get('/api/crm-vault/leads', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Staff only')
    const owner = isOwnerBwUser(user)
    const rows = owner
      ? q.all<any>(`SELECT * FROM crm_vault_leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 500`)
      : q.all<any>(
          `SELECT * FROM crm_vault_leads WHERE deleted_at IS NULL AND assigned_user_id = ? ORDER BY id DESC LIMIT 500`,
          user.id,
        )

    const leads = rows.map(r => {
      const name = decryptSecret(r.client_name_enc)
      const phone = decryptSecret(r.phone_enc)
      const email = decryptSecret(r.email_enc)
      // An Owner can share the contact details with the assigned person; otherwise they stay hidden from staff.
      const shared = !owner && r.share_mode === 'unmasked'
      const canUnmask = shared || (owner && (req.query as any)?.unmask === '1')
      return {
        id: r.id,
        vaultRef: r.vault_ref,
        clientName: owner || shared ? name : `Vault Client #${r.id}`,
        phone: canUnmask ? phone : maskPhone(phone),
        email: canUnmask ? email : email ? maskEmail(email) : '',
        phoneLast4: r.phone_last4,
        communityArea: r.community_area,
        mortgagePurpose: r.mortgage_purpose,
        loanBand: r.loan_band,
        source: r.source,
        advisorBrief: r.advisor_brief,
        shareMode: r.share_mode,
        status: r.status,
        assignedUserId: r.assigned_user_id,
        assignedAt: r.assigned_at,
        agentNotes: r.agent_notes,
        lastContactedAt: r.last_contacted_at,
        createdAt: r.created_at,
      }
    })

    if (owner && (req.query as any)?.unmask === '1' && rows.length) {
      logAudit(reqCtx(req), 'crm_vault_leads', 0, 'reveal_list', { count: rows.length })
    }
    return { ok: true, isOwner: owner, leads }
  })

  app.post('/api/crm-vault/leads', async (req, reply) => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can load records into the CRM Privacy Vault')
    const b = body<Record<string, any>>(req)
    const name = String(b.client_name ?? b.name ?? '').trim()
    const phone = String(b.phone ?? '').trim()
    if (!name || !phone) throw bad('client_name and phone are required')
    const email = String(b.email ?? '').trim()
    const digits = phone.replace(/\D/g, '')
    const now = nowIso()
    const vaultRef = `VLT-${todayStr().slice(2, 4)}${String(nextSeq('crm_vault_leads')).padStart(5, '0')}`
    const id = q.insert(
      `INSERT INTO crm_vault_leads(
         vault_ref, phone_last4, client_name_enc, phone_enc, phone_hash, email_enc, email_hash,
         private_details_enc, community_area, mortgage_purpose, loan_band, source, advisor_brief,
         share_mode, status, assigned_user_id, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'In Vault', ?, ?, ?, ?)`,
      vaultRef,
      digits.slice(-4),
      encryptSecret(name),
      encryptSecret(phone),
      hmacWithAppSecret(`vault_phone:${digits}`),
      email ? encryptSecret(email) : '',
      email ? hmacWithAppSecret(`vault_email:${email.toLowerCase()}`) : '',
      b.private_details ? encryptSecret(String(b.private_details)) : '',
      b.community_area || '',
      b.mortgage_purpose || 'Residential Purchase',
      b.loan_band || '',
      b.source || 'Owner Vault',
      b.advisor_brief || '',
      b.share_mode === 'unmasked' ? 'unmasked' : 'masked',
      b.assigned_user_id ? Number(b.assigned_user_id) : null,
      req.user!.id,
      now,
      now,
    )
    reply.code(201)
    return { ok: true, id, vaultRef, phoneLast4: digits.slice(-4) }
  })

  app.post('/api/crm-vault/leads/:id/assign', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners can assign vault leads')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ user_id?: number; advisor_brief?: string; share_mode?: string }>(req)
    const targetUserId = b.user_id ? Number(b.user_id) : null
    // Every new assignment starts hidden unless the Owner chooses to share the contact details with this person.
    const shareMode = targetUserId && b.share_mode === 'unmasked' ? 'unmasked' : 'masked'
    const now = nowIso()
    q.run(
      `UPDATE crm_vault_leads
       SET assigned_user_id = ?, assigned_by_user_id = ?, assigned_at = ?, advisor_brief = COALESCE(?, advisor_brief), status = COALESCE(?, status), share_mode = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      targetUserId,
      req.user!.id,
      now,
      b.advisor_brief ?? null,
      targetUserId ? 'Assigned' : 'In Vault',
      shareMode,
      now,
      id,
    )
    q.insert(
      `INSERT INTO crm_vault_logs(vault_lead_id, user_id, user_name, channel, status, summary, created_at)
       VALUES (?, ?, ?, 'ASSIGN', 'Assigned', ?, ?)`,
      id,
      req.user!.id,
      req.user!.name,
      targetUserId ? `Assigned to user #${targetUserId}, contact details ${shareMode === 'unmasked' ? 'shared' : 'hidden'}` : 'Taken back into the vault',
      now,
    )
    return { ok: true }
  })

  app.post('/api/crm-vault/leads/:id/reveal', async req => {
    if (!isOwnerBwUser(req.user)) throw forbidden('Only Co-Owners may unmask CRM Vault numbers')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ reason?: string }>(req)
    const reason = String(b.reason ?? '').trim()
    if (reason.length < 4) throw bad('Provide an audit reason before unmasking vault PII')
    const row = q.get<any>(`SELECT * FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Vault lead not found')

    q.insert(
      `INSERT INTO crm_vault_logs(vault_lead_id, user_id, user_name, channel, status, summary, created_at)
       VALUES (?, ?, ?, 'UNMASK', 'Revealed', ?, ?)`,
      id,
      req.user!.id,
      req.user!.name,
      `Owner reveal: ${reason.slice(0, 200)}`,
      nowIso(),
    )
    return {
      ok: true,
      id,
      clientName: decryptSecret(row.client_name_enc),
      phone: decryptSecret(row.phone_enc),
      email: decryptSecret(row.email_enc),
      privateDetails: decryptSecret(row.private_details_enc),
    }
  })

  app.post('/api/crm-vault/leads/:id/log', async (req, reply) => {
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<{ assigned_user_id: number | null }>(`SELECT assigned_user_id FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Vault lead not found')
    if (!isOwnerBwUser(req.user) && Number(row.assigned_user_id) !== Number(req.user!.id)) {
      throw forbidden('Vault lead not assigned to you')
    }
    const b = body<{ channel?: string; status?: string; summary?: string }>(req)
    const now = nowIso()
    const logId = q.insert(
      `INSERT INTO crm_vault_logs(vault_lead_id, user_id, user_name, channel, status, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      req.user!.name,
      b.channel || 'Call',
      b.status || 'Logged',
      String(b.summary ?? '').slice(0, 1000),
      now,
    )
    q.run(`UPDATE crm_vault_leads SET last_contacted_at = ?, updated_at = ? WHERE id = ?`, now, now, id)
    reply.code(201)
    return { ok: true, id: logId }
  })

  app.post('/api/crm-vault/leads/:id/remark', async (req, reply) => {
    const id = idOf((req.params as { id: string }).id)
    const row = q.get<{ assigned_user_id: number | null }>(`SELECT assigned_user_id FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`, id)
    if (!row) throw notFound('Vault lead not found')
    if (!isOwnerBwUser(req.user) && Number(row.assigned_user_id) !== Number(req.user!.id)) {
      throw forbidden('Vault lead not assigned to you')
    }
    const b = body<{ outcome?: string; body?: string; next_follow_up_at?: string }>(req)
    const now = nowIso()
    const rid = q.insert(
      `INSERT INTO crm_vault_remarks(vault_lead_id, user_id, user_name, outcome, body, next_follow_up_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      req.user!.name,
      b.outcome || 'Follow-Up',
      String(b.body ?? '').slice(0, 2000),
      b.next_follow_up_at || null,
      now,
    )
    reply.code(201)
    return { ok: true, id: rid, token: crypto.randomUUID() }
  })

  // ---------------- CRM Lead Routing Rules CRUD ----------------
  app.get('/api/crm/routing-rules', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const rules = q.all<Record<string, any>>(
      `SELECT * FROM lead_routing_rules WHERE deleted_at IS NULL ORDER BY priority ASC, id DESC LIMIT 100`,
    )
    return { ok: true, rules }
  })

  app.post('/api/crm/routing-rules', async (req, reply) => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const b = body<{
      name?: string
      strategy?: string
      area_filter?: string
      min_loan_aed?: number
      max_loan_aed?: number
      assigned_user_id?: number
      assigned_user_name?: string
      priority?: number
      active?: boolean
    }>(req)
    const name = String(b.name ?? '').trim()
    if (!name) throw bad('Routing rule name is required')
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO lead_routing_rules(
         name, strategy, area_filter, min_loan_aed, max_loan_aed,
         assigned_user_id, assigned_user_name, priority, active, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      name.slice(0, 140),
      String(b.strategy || 'round_robin').slice(0, 40),
      String(b.area_filter ?? '').slice(0, 140),
      Math.max(0, Number(b.min_loan_aed || 0)),
      Math.max(0, Number(b.max_loan_aed || 0)),
      b.assigned_user_id ? Number(b.assigned_user_id) : null,
      String(b.assigned_user_name ?? '').slice(0, 120),
      Number(b.priority ?? 10),
      b.active === false ? 0 : 1,
      req.user!.id,
      now,
      now,
    )
    reply.code(201)
    return { ok: true, rule: q.get(`SELECT * FROM lead_routing_rules WHERE id = ?`, id) }
  })

  app.patch('/api/crm/routing-rules/:id', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const id = idOf((req.params as { id: string }).id)
    const b = body<{ active?: boolean; priority?: number; name?: string; area_filter?: string; assigned_user_name?: string }>(req)
    q.run(
      `UPDATE lead_routing_rules
       SET active = COALESCE(?, active),
           priority = COALESCE(?, priority),
           name = COALESCE(?, name),
           area_filter = COALESCE(?, area_filter),
           assigned_user_name = COALESCE(?, assigned_user_name),
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      b.active === undefined ? null : b.active ? 1 : 0,
      b.priority !== undefined ? Number(b.priority) : null,
      b.name ?? null,
      b.area_filter ?? null,
      b.assigned_user_name ?? null,
      nowIso(),
      id,
    )
    return { ok: true, rule: q.get(`SELECT * FROM lead_routing_rules WHERE id = ?`, id) }
  })

  app.delete('/api/crm/routing-rules/:id', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const id = idOf((req.params as { id: string }).id)
    q.run(`UPDATE lead_routing_rules SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    return { ok: true }
  })
}
