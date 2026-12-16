import crypto from 'node:crypto'
import path from 'node:path'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { storage } from '../integrations/storage'
import { notify } from '../notify'
import { canAccessAdminLogic, isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { bad, forbidden, notFound, nowIso, safeJson } from '../util'
import { body, logAudit, reqCtx } from './helpers'

export const SOCIAL_PLATFORMS = [
  'instagram',
  'linkedin',
  'tiktok',
  'youtube_shorts',
  'facebook',
  'x',
  'whatsapp_status',
] as const

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]

const PLATFORM_SET = new Set<string>(SOCIAL_PLATFORMS)
const CONTENT_TYPES = new Set(['video', 'reel', 'photo', 'testimonial', 'script'])
const PRIORITIES = new Set(['normal', 'high', 'urgent'])
const CAMPAIGN_STATUSES = new Set(['active', 'paused', 'completed', 'archived'])
const REVIEW_STATUSES = new Set(['approved', 'revision_requested', 'published'])

const MAX_SOCIAL_UPLOAD_BYTES = 50 * 1024 * 1024 // 50 MB

const ALLOWED_EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.pdf': 'application/pdf',
}

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-m4v': '.m4v',
  'video/mpeg': '.mpeg',
  'application/pdf': '.pdf',
}

const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,120}$/

function canManageSocial(user: { role?: string | null; bw_role?: string | null; email?: string | null; party_id?: number | null } | null): boolean {
  if (!user || user.party_id) return false
  const norm = {
    role: user.role ?? undefined,
    bw_role: user.bw_role ?? undefined,
    email: user.email ?? undefined,
  }
  if (isOwnerBwUser(norm) || canAccessAdminLogic(norm)) return true
  const bwRole = resolveBwRole(norm)
  return bwRole === 'OWNER' || bwRole === 'OFFICE_ADMIN' || bwRole === 'OPERATIONS_MANAGER' || bwRole === 'IT_MARKETING'
}

function normalizePlatforms(raw: unknown, fallbackAll = false): SocialPlatform[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\s]+/)
      : []
  const cleaned = Array.from(
    new Set(
      arr
        .map(v => String(v ?? '').trim().toLowerCase())
        .filter(v => PLATFORM_SET.has(v)),
    ),
  ) as SocialPlatform[]
  if (cleaned.length > 0) return cleaned
  return fallbackAll ? [...SOCIAL_PLATFORMS] : []
}

function sanitizeOptionalMediaUrl(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (s.startsWith('/api/v1/social-media/media/')) {
    const file = s.slice('/api/v1/social-media/media/'.length)
    if (!SAFE_MEDIA_FILENAME_RE.test(file) || file.includes('..')) {
      throw bad('Invalid social media asset URL')
    }
    return `/api/v1/social-media/media/${file}`
  }
  if (/^https?:\/\//i.test(s)) {
    return s.slice(0, 1000)
  }
  throw bad('Media URL must be an uploaded social media asset path or an https:// URL')
}

function sanitizeOptionalExternalUrl(raw: unknown, label = 'URL'): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (/^https?:\/\//i.test(s)) return s.slice(0, 1000)
  if (s.startsWith('/api/v1/social-media/media/')) return sanitizeOptionalMediaUrl(s)
  throw bad(`${label} must start with https:// or http://`)
}

function formatCampaignRow(row: Record<string, any>) {
  return {
    id: Number(row.id),
    title: String(row.title || ''),
    caption: String(row.caption || ''),
    hashtags: String(row.hashtags || ''),
    platforms: normalizePlatforms(safeJson<string[]>(row.platforms_json, []), false),
    mediaUrl: row.media_url ? String(row.media_url) : null,
    mediaName: row.media_name ? String(row.media_name) : null,
    mediaMime: row.media_mime ? String(row.media_mime) : null,
    dueDate: row.due_date ? String(row.due_date) : null,
    priority: String(row.priority || 'normal'),
    status: String(row.status || 'active'),
    createdBy: Number(row.created_by || 0),
    createdByName: String(row.created_by_name || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

function formatSubmissionRow(row: Record<string, any>) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    userName: String(row.user_name || ''),
    title: String(row.title || ''),
    contentType: String(row.content_type || 'video'),
    targetPlatforms: normalizePlatforms(safeJson<string[]>(row.target_platforms_json, []), false),
    captionIdea: String(row.caption_idea || ''),
    mediaUrl: row.media_url ? String(row.media_url) : null,
    mediaName: row.media_name ? String(row.media_name) : null,
    mediaMime: row.media_mime ? String(row.media_mime) : null,
    mediaSizeBytes: Number(row.media_size_bytes || 0),
    status: String(row.status || 'submitted'),
    reviewerNotes: String(row.reviewer_notes || ''),
    reviewedBy: row.reviewed_by ? Number(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  }
}

function listActiveStaff(): Array<{ id: number; name: string; email: string; role: string }> {
  return q.all<{ id: number; name: string; email: string; role: string }>(
    `SELECT u.id, u.name, u.email, COALESCE(r.name, '') AS role
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
      WHERE u.active = 1 AND u.deleted_at IS NULL AND u.party_id IS NULL
      ORDER BY u.id ASC`,
  )
}

function notifyAllActiveStaff(title: string, message: string, dedupeKey: string) {
  const staff = listActiveStaff()
  for (const s of staff) {
    notify(s.id, title, message, '/social-media', 'info', `${dedupeKey}:u${s.id}`)
  }
}

function notifySocialManagers(title: string, message: string, dedupeKey: string) {
  const staff = listActiveStaff()
  for (const s of staff) {
    if (canManageSocial(s)) {
      notify(s.id, title, message, '/social-media', 'info', `${dedupeKey}:m${s.id}`)
    }
  }
}

function resolveAllowedMediaType(origName: string, rawMime: string): { ext: string; mime: string } {
  const cleanMime = String(rawMime || '').split(';')[0]!.trim().toLowerCase()
  const rawExt = path.extname(origName || '').toLowerCase()
  if (rawExt && ALLOWED_EXT_TO_MIME[rawExt]) {
    if (cleanMime && cleanMime !== 'application/octet-stream' && !ALLOWED_MIME_TO_EXT[cleanMime]) {
      throw bad(`Unsupported file type "${cleanMime}". Allowed: images, videos (MP4/MOV/WebM), and PDF.`)
    }
    return { ext: rawExt, mime: ALLOWED_MIME_TO_EXT[cleanMime] ? cleanMime : ALLOWED_EXT_TO_MIME[rawExt]! }
  }
  if (cleanMime && ALLOWED_MIME_TO_EXT[cleanMime]) {
    return { ext: ALLOWED_MIME_TO_EXT[cleanMime]!, mime: cleanMime }
  }
  throw bad('Unsupported file format. Allowed: PNG, JPG, WebP, GIF, MP4, MOV, WebM, M4V, or PDF.')
}

export const socialMediaRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/social-media/overview', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Social Media Hub is restricted to Betterway staff')
    const manager = canManageSocial(user)

    const campaignRows = q.all<Record<string, any>>(
      `SELECT * FROM social_campaigns WHERE deleted_at IS NULL AND status <> 'archived' AND COALESCE(platforms_json, '[]') <> '[]' ORDER BY id DESC LIMIT 120`,
    )
    const activeStaff = listActiveStaff()
    const totalStaffCount = activeStaff.length

    const postRows = q.all<Record<string, any>>(
      `SELECT * FROM social_staff_posts ORDER BY id DESC`,
    )

    // Group posts by campaign_id
    const postsByCampaign = new Map<number, Record<string, any>[]>()
    for (const p of postRows) {
      const cid = Number(p.campaign_id)
      const bucket = postsByCampaign.get(cid)
      if (bucket) bucket.push(p)
      else postsByCampaign.set(cid, [p])
    }

    let myRequiredSlots = 0
    let myPostedCount = 0

    const campaigns = campaignRows.map(row => {
      const c = formatCampaignRow(row)
      const cPosts = postsByCampaign.get(c.id) ?? []
      const platformCounts: Record<string, number> = {}
      for (const plat of c.platforms) platformCounts[plat] = 0

      const myPosts: Record<
        string,
        { status: 'pending' | 'posted'; postUrl: string | null; proofFileUrl: string | null; notes: string; postedAt: string | null }
      > = {}

      for (const plat of c.platforms) {
        myPosts[plat] = { status: 'pending', postUrl: null, proofFileUrl: null, notes: '', postedAt: null }
      }

      let totalPostedSlots = 0
      for (const p of cPosts) {
        const plat = String(p.platform || '')
        if (!c.platforms.includes(plat as SocialPlatform)) continue
        const isPosted = String(p.status) === 'posted'
        if (isPosted) {
          platformCounts[plat] = (platformCounts[plat] ?? 0) + 1
          totalPostedSlots += 1
        }
        if (Number(p.user_id) === Number(user.id)) {
          myPosts[plat] = {
            status: isPosted ? 'posted' : 'pending',
            postUrl: p.post_url ? String(p.post_url) : null,
            proofFileUrl: p.proof_file_url ? String(p.proof_file_url) : null,
            notes: String(p.notes || ''),
            postedAt: p.posted_at ? String(p.posted_at) : null,
          }
        }
      }

      if (c.status === 'active') {
        myRequiredSlots += c.platforms.length
        myPostedCount += Object.values(myPosts).filter(x => x.status === 'posted').length
      }

      const expectedTotalSlots = c.platforms.length * totalStaffCount
      return {
        ...c,
        platformCounts,
        totalStaffCount,
        totalPostedSlots,
        expectedTotalSlots,
        completionPct: expectedTotalSlots > 0 ? Math.round((totalPostedSlots / expectedTotalSlots) * 100) : 0,
        myPosts,
      }
    })

    const submissionRows = manager
      ? q.all<Record<string, any>>(`SELECT * FROM social_submissions ORDER BY id DESC LIMIT 120`)
      : q.all<Record<string, any>>(
          `SELECT * FROM social_submissions WHERE user_id = ? OR status = 'published' ORDER BY id DESC LIMIT 120`,
          user.id,
        )
    const submissions = submissionRows.map(formatSubmissionRow)

    // Team x Platform Compliance Matrix (visible to Owner / Admin / Operations / Marketing)
    const activeCampaigns = campaigns.filter(c => c.status === 'active')
    const complianceMatrix = manager
      ? activeStaff.map(staff => {
          let postedCount = 0
          let requiredCount = 0
          const byCampaign: Record<
            string,
            Record<string, { status: 'pending' | 'posted'; postUrl: string | null; proofFileUrl: string | null; postedAt: string | null }>
          > = {}
          for (const camp of activeCampaigns) {
            const cPosts = (postsByCampaign.get(camp.id) ?? []).filter(p => Number(p.user_id) === Number(staff.id))
            const platMap: Record<
              string,
              { status: 'pending' | 'posted'; postUrl: string | null; proofFileUrl: string | null; postedAt: string | null }
            > = {}
            for (const plat of camp.platforms) {
              requiredCount += 1
              const match = cPosts.find(p => String(p.platform) === plat)
              const isPosted = match && String(match.status) === 'posted'
              if (isPosted) postedCount += 1
              platMap[plat] = {
                status: isPosted ? 'posted' : 'pending',
                postUrl: match?.post_url ? String(match.post_url) : null,
                proofFileUrl: match?.proof_file_url ? String(match.proof_file_url) : null,
                postedAt: match?.posted_at ? String(match.posted_at) : null,
              }
            }
            byCampaign[String(camp.id)] = platMap
          }
          return {
            userId: Number(staff.id),
            userName: String(staff.name || ''),
            email: String(staff.email || ''),
            role: String(staff.role || ''),
            postedCount,
            requiredCount,
            pendingCount: Math.max(0, requiredCount - postedCount),
            completionPct: requiredCount > 0 ? Math.round((postedCount / requiredCount) * 100) : 100,
            campaigns: byCampaign,
          }
        })
      : []

    return {
      ok: true,
      platforms: [...SOCIAL_PLATFORMS],
      canManage: manager,
      summary: {
        activeCampaigns: activeCampaigns.length,
        myPostedCount,
        myRequiredSlots,
        myPendingPosts: Math.max(0, myRequiredSlots - myPostedCount),
        myCompletionPct: myRequiredSlots > 0 ? Math.round((myPostedCount / myRequiredSlots) * 100) : 100,
        pendingSubmissions: submissions.filter(s => s.status === 'submitted').length,
      },
      campaigns,
      submissions,
      complianceMatrix,
    }
  })

  app.post('/api/v1/social-media/campaigns', async (req, reply) => {
    const user = req.user!
    if (!canManageSocial(user)) throw forbidden('Only Owner, Office Admin, Operations, or Marketing can create social campaigns')

    const b = body<{
      title?: string
      caption?: string
      hashtags?: string
      platforms?: string[] | string
      media_url?: string
      mediaUrl?: string
      media_name?: string
      mediaName?: string
      media_mime?: string
      mediaMime?: string
      due_date?: string
      dueDate?: string
      priority?: string
    }>(req)

    const title = String(b.title ?? '').trim().slice(0, 180)
    if (!title) throw bad('Campaign title is required')

    const caption = String(b.caption ?? '').trim().slice(0, 4000)
    const hashtags = String(b.hashtags ?? '').trim().slice(0, 500)
    const platforms = normalizePlatforms(b.platforms, true)
    const mediaUrl = sanitizeOptionalMediaUrl(b.media_url ?? b.mediaUrl)
    const mediaName = String(b.media_name ?? b.mediaName ?? '').trim().slice(0, 200) || null
    const mediaMime = String(b.media_mime ?? b.mediaMime ?? '').trim().slice(0, 120) || null
    const dueDate = String(b.due_date ?? b.dueDate ?? '').trim().slice(0, 40) || null
    const rawPriority = String(b.priority ?? 'normal').trim().toLowerCase()
    const priority = PRIORITIES.has(rawPriority) ? rawPriority : 'normal'
    const now = nowIso()

    const id = q.insert(
      `INSERT INTO social_campaigns(
         title, caption, hashtags, platforms_json, media_url, media_name, media_mime,
         due_date, priority, status, created_by, created_by_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
      title,
      caption,
      hashtags,
      JSON.stringify(platforms),
      mediaUrl,
      mediaName,
      mediaMime,
      dueDate,
      priority,
      user.id,
      user.name,
      now,
      now,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM social_campaigns WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'social_campaigns', id, 'create', { title, platforms }, title)
    notifyAllActiveStaff(
      `New Social Post Pack: ${title}`,
      `Post on ${platforms.join(', ')}${dueDate ? ` · Due ${dueDate}` : ''}`,
      `social:campaign:${id}`,
    )

    reply.code(201)
    return { ok: true, campaign: formatCampaignRow(row) }
  })

  app.patch('/api/v1/social-media/campaigns/:id', async req => {
    const user = req.user!
    if (!canManageSocial(user)) throw forbidden('Only Owner, Office Admin, Operations, or Marketing can edit social campaigns')

    const id = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(id) || id <= 0) throw bad('Invalid campaign id')
    const existing = q.get<Record<string, any>>(`SELECT * FROM social_campaigns WHERE id = ?`, id)
    if (!existing) throw notFound('Social campaign not found')

    const b = body<Record<string, unknown>>(req)
    const title = b.title !== undefined ? String(b.title).trim().slice(0, 180) : String(existing.title)
    if (!title) throw bad('Campaign title cannot be empty')
    const caption = b.caption !== undefined ? String(b.caption).trim().slice(0, 4000) : String(existing.caption || '')
    const hashtags = b.hashtags !== undefined ? String(b.hashtags).trim().slice(0, 500) : String(existing.hashtags || '')
    const platforms =
      b.platforms !== undefined
        ? normalizePlatforms(b.platforms, true)
        : normalizePlatforms(safeJson<string[]>(existing.platforms_json, []), true)
    const rawMediaUrl = b.media_url !== undefined ? b.media_url : b.mediaUrl
    const mediaUrl = rawMediaUrl !== undefined ? sanitizeOptionalMediaUrl(rawMediaUrl) : (existing.media_url ?? null)
    const rawMediaName = b.media_name !== undefined ? b.media_name : b.mediaName
    const mediaName = rawMediaName !== undefined ? (String(rawMediaName || '').trim().slice(0, 200) || null) : (existing.media_name ?? null)
    const rawMediaMime = b.media_mime !== undefined ? b.media_mime : b.mediaMime
    const mediaMime = rawMediaMime !== undefined ? (String(rawMediaMime || '').trim().slice(0, 120) || null) : (existing.media_mime ?? null)
    const rawDue = b.due_date !== undefined ? b.due_date : b.dueDate
    const dueDate = rawDue !== undefined ? (String(rawDue || '').trim().slice(0, 40) || null) : (existing.due_date ?? null)
    const rawPriority = b.priority !== undefined ? String(b.priority).trim().toLowerCase() : String(existing.priority || 'normal')
    const priority = PRIORITIES.has(rawPriority) ? rawPriority : String(existing.priority || 'normal')
    const rawStatus = b.status !== undefined ? String(b.status).trim().toLowerCase() : String(existing.status || 'active')
    const status = CAMPAIGN_STATUSES.has(rawStatus) ? rawStatus : String(existing.status || 'active')
    const now = nowIso()

    q.run(
      `UPDATE social_campaigns
          SET title = ?, caption = ?, hashtags = ?, platforms_json = ?,
              media_url = ?, media_name = ?, media_mime = ?,
              due_date = ?, priority = ?, status = ?, updated_at = ?
        WHERE id = ?`,
      title,
      caption,
      hashtags,
      JSON.stringify(platforms),
      mediaUrl,
      mediaName,
      mediaMime,
      dueDate,
      priority,
      status,
      now,
      id,
    )

    const updated = q.get<Record<string, any>>(`SELECT * FROM social_campaigns WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'social_campaigns', id, 'update', { status, priority }, title)
    return { ok: true, campaign: formatCampaignRow(updated) }
  })

  app.delete('/api/v1/social-media/campaigns/:id', async req => {
    const user = req.user!
    if (!canManageSocial(user)) throw forbidden('Only Owner, Office Admin, Operations, or Marketing can archive social campaigns')

    const id = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(id) || id <= 0) throw bad('Invalid campaign id')
    const existing = q.get<Record<string, any>>(`SELECT * FROM social_campaigns WHERE id = ?`, id)
    if (!existing) throw notFound('Social campaign not found')

    q.run(`UPDATE social_campaigns SET status = 'archived', updated_at = ? WHERE id = ?`, nowIso(), id)
    logAudit(reqCtx(req), 'social_campaigns', id, 'archive', {}, String(existing.title || ''))
    return { ok: true, archivedId: id }
  })

  app.post('/api/v1/social-media/campaigns/:id/mark-posted', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Social Media Hub is restricted to Betterway staff')

    const campaignId = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(campaignId) || campaignId <= 0) throw bad('Invalid campaign id')
    const campaign = q.get<Record<string, any>>(
      `SELECT * FROM social_campaigns WHERE id = ? AND deleted_at IS NULL AND status <> 'archived'`,
      campaignId,
    )
    if (!campaign) throw notFound('Social campaign not found')

    const b = body<{
      platform?: string
      status?: string
      post_url?: string
      postUrl?: string
      proof_file_url?: string
      proofFileUrl?: string
      notes?: string
    }>(req)

    const platform = String(b.platform ?? '').trim().toLowerCase()
    if (!PLATFORM_SET.has(platform)) {
      throw bad(`Unsupported platform "${platform}". Must be one of: ${SOCIAL_PLATFORMS.join(', ')}`)
    }

    const rawStatus = String(b.status ?? 'posted').trim().toLowerCase()
    const status = rawStatus === 'pending' ? 'pending' : 'posted'
    const postUrl = sanitizeOptionalExternalUrl(b.post_url ?? b.postUrl, 'Post URL')
    const proofFileUrl = sanitizeOptionalMediaUrl(b.proof_file_url ?? b.proofFileUrl)
    const notes = String(b.notes ?? '').trim().slice(0, 600)
    const now = nowIso()
    const postedAt = status === 'posted' ? now : null

    q.run(
      `INSERT INTO social_staff_posts(
         campaign_id, user_id, user_name, platform, status, post_url, proof_file_url, notes, posted_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(campaign_id, user_id, platform) DO UPDATE SET
         user_name = excluded.user_name,
         status = excluded.status,
         post_url = excluded.post_url,
         proof_file_url = excluded.proof_file_url,
         notes = excluded.notes,
         posted_at = excluded.posted_at,
         updated_at = excluded.updated_at`,
      campaignId,
      user.id,
      user.name,
      platform,
      status,
      postUrl,
      proofFileUrl,
      notes,
      postedAt,
      now,
    )

    const post = q.get<Record<string, any>>(
      `SELECT * FROM social_staff_posts WHERE campaign_id = ? AND user_id = ? AND platform = ?`,
      campaignId,
      user.id,
      platform,
    )!
    logAudit(reqCtx(req), 'social_staff_posts', Number(post.id), status, { campaignId, platform, postUrl }, `${platform}:${status}`)

    return {
      ok: true,
      campaignId,
      post: {
        id: Number(post.id),
        campaignId: Number(post.campaign_id),
        userId: Number(post.user_id),
        userName: String(post.user_name || ''),
        platform: String(post.platform),
        status: String(post.status) as 'pending' | 'posted',
        postUrl: post.post_url ? String(post.post_url) : null,
        proofFileUrl: post.proof_file_url ? String(post.proof_file_url) : null,
        notes: String(post.notes || ''),
        postedAt: post.posted_at ? String(post.posted_at) : null,
        updatedAt: String(post.updated_at || ''),
      },
    }
  })

  app.post('/api/v1/social-media/submissions', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Social Media Hub is restricted to Betterway staff')

    const b = body<{
      title?: string
      content_type?: string
      contentType?: string
      target_platforms?: string[] | string
      targetPlatforms?: string[] | string
      caption_idea?: string
      captionIdea?: string
      media_url?: string
      mediaUrl?: string
      media_name?: string
      mediaName?: string
      media_mime?: string
      mediaMime?: string
      media_size_bytes?: number
      mediaSizeBytes?: number
    }>(req)

    const title = String(b.title ?? '').trim().slice(0, 180)
    if (!title) throw bad('Submission title is required')

    const rawType = String(b.content_type ?? b.contentType ?? 'video').trim().toLowerCase()
    const contentType = CONTENT_TYPES.has(rawType) ? rawType : 'video'
    const targetPlatforms = normalizePlatforms(b.target_platforms ?? b.targetPlatforms, true)
    const captionIdea = String(b.caption_idea ?? b.captionIdea ?? '').trim().slice(0, 4000)
    const mediaUrl = sanitizeOptionalMediaUrl(b.media_url ?? b.mediaUrl)
    const mediaName = String(b.media_name ?? b.mediaName ?? '').trim().slice(0, 200) || null
    const mediaMime = String(b.media_mime ?? b.mediaMime ?? '').trim().slice(0, 120) || null
    const rawBytes = Number(b.media_size_bytes ?? b.mediaSizeBytes ?? 0)
    const mediaSizeBytes = Number.isFinite(rawBytes) && rawBytes > 0 ? Math.min(MAX_SOCIAL_UPLOAD_BYTES, Math.trunc(rawBytes)) : 0
    const now = nowIso()

    const id = q.insert(
      `INSERT INTO social_submissions(
         user_id, user_name, title, content_type, target_platforms_json, caption_idea,
         media_url, media_name, media_mime, media_size_bytes, status, reviewer_notes,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', '', ?, ?)`,
      user.id,
      user.name,
      title,
      contentType,
      JSON.stringify(targetPlatforms),
      captionIdea,
      mediaUrl,
      mediaName,
      mediaMime,
      mediaSizeBytes,
      now,
      now,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM social_submissions WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'social_submissions', id, 'create', { title, contentType, targetPlatforms }, title)
    notifySocialManagers(
      `New Staff Content Submission: ${title}`,
      `${user.name} submitted a ${contentType} for ${targetPlatforms.join(', ')}`,
      `social:submission:${id}`,
    )

    reply.code(201)
    return { ok: true, submission: formatSubmissionRow(row) }
  })

  app.patch('/api/v1/social-media/submissions/:id/review', async req => {
    const user = req.user!
    if (!canManageSocial(user)) {
      throw forbidden('Only Owner, Office Admin, Operations, or Marketing can review submissions')
    }

    const id = Number((req.params as { id?: string }).id)
    if (!Number.isInteger(id) || id <= 0) throw bad('Invalid submission id')
    const existing = q.get<Record<string, any>>(`SELECT * FROM social_submissions WHERE id = ?`, id)
    if (!existing) throw notFound('Submission not found')

    const b = body<{
      status?: string
      reviewer_notes?: string
      reviewerNotes?: string
      promoteToCampaign?: boolean
      promote_to_campaign?: boolean
      campaignTitle?: string
      campaignHashtags?: string
      dueDate?: string
      priority?: string
    }>(req)

    const promote = Boolean(b.promoteToCampaign ?? b.promote_to_campaign)
    const rawStatus = String(b.status ?? (promote ? 'published' : 'approved')).trim().toLowerCase()
    if (!REVIEW_STATUSES.has(rawStatus)) {
      throw bad('status must be approved, revision_requested, or published')
    }
    const finalStatus = promote ? 'published' : rawStatus
    const reviewerNotes = String(b.reviewer_notes ?? b.reviewerNotes ?? '').trim().slice(0, 1500)
    const now = nowIso()

    q.run(
      `UPDATE social_submissions
          SET status = ?, reviewer_notes = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?`,
      finalStatus,
      reviewerNotes,
      user.id,
      now,
      now,
      id,
    )

    let promotedCampaign: ReturnType<typeof formatCampaignRow> | null = null
    if (promote) {
      const subPlatforms = normalizePlatforms(safeJson<string[]>(existing.target_platforms_json, []), true)
      const campTitle = String(b.campaignTitle ?? existing.title ?? '').trim().slice(0, 180) || String(existing.title)
      const campCaption = String(existing.caption_idea || '').trim().slice(0, 4000)
      const campHashtags = String(b.campaignHashtags ?? '#BetterwayMortgages #UAEMortgage #DubaiProperty').trim().slice(0, 500)
      const dueDate = String(b.dueDate ?? '').trim().slice(0, 40) || null
      const rawPriority = String(b.priority ?? 'normal').trim().toLowerCase()
      const priority = PRIORITIES.has(rawPriority) ? rawPriority : 'normal'

      const campId = q.insert(
        `INSERT INTO social_campaigns(
           title, caption, hashtags, platforms_json, media_url, media_name, media_mime,
           due_date, priority, status, created_by, created_by_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
        campTitle,
        campCaption,
        campHashtags,
        JSON.stringify(subPlatforms),
        existing.media_url ?? null,
        existing.media_name ?? null,
        existing.media_mime ?? null,
        dueDate,
        priority,
        user.id,
        user.name,
        now,
        now,
      )
      const campRow = q.get<Record<string, any>>(`SELECT * FROM social_campaigns WHERE id = ?`, campId)!
      promotedCampaign = formatCampaignRow(campRow)
      logAudit(reqCtx(req), 'social_campaigns', campId, 'promote_submission', { submissionId: id }, campTitle)
      notifyAllActiveStaff(
        `Featured Team Campaign: ${campTitle}`,
        `Promoted from ${String(existing.user_name || 'staff')} submission · Post on ${subPlatforms.join(', ')}`,
        `social:campaign:${campId}`,
      )
    }

    const updated = q.get<Record<string, any>>(`SELECT * FROM social_submissions WHERE id = ?`, id)!
    logAudit(reqCtx(req), 'social_submissions', id, 'review', { status: finalStatus, promote }, String(existing.title || ''))

    notify(
      Number(existing.user_id),
      `Content Submission ${finalStatus.replace('_', ' ')}`,
      `${String(existing.title || '')}${reviewerNotes ? ` — ${reviewerNotes}` : ''}`,
      '/social-media',
      'info',
      `social:sub-review:${id}:${finalStatus}:${now}`,
    )

    return {
      ok: true,
      submission: formatSubmissionRow(updated),
      promotedCampaign,
    }
  })

  app.post(
    '/api/v1/social-media/upload',
    { bodyLimit: 72 * 1024 * 1024 },
    async (req, reply) => {
      const user = req.user!
      if (user.party_id) throw forbidden('Social Media Hub is restricted to Betterway staff')

      let buf: Buffer | null = null
      let origName = 'social-asset'
      let rawMime = ''

      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      if (contentType.includes('multipart/form-data')) {
        const part = await req.file({ limits: { fileSize: MAX_SOCIAL_UPLOAD_BYTES } })
        if (!part) throw bad('Missing file in multipart upload')
        origName = part.filename || 'social-asset'
        rawMime = part.mimetype || ''
        buf = await part.toBuffer()
      } else {
        const b = body<{
          name?: string
          filename?: string
          mime?: string
          contentType?: string
          dataBase64?: string
          data?: string
        }>(req)
        origName = String(b.name ?? b.filename ?? 'social-asset').trim() || 'social-asset'
        let rawData = String(b.dataBase64 ?? b.data ?? '').trim()
        rawMime = String(b.mime ?? b.contentType ?? '').trim()
        const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(rawData)
        if (dataUrlMatch) {
          if (!rawMime) rawMime = dataUrlMatch[1]!
          rawData = dataUrlMatch[2]!
        }
        if (!rawData) throw bad('Missing base64 file payload (dataBase64)')
        buf = Buffer.from(rawData, 'base64')
      }

      if (!buf || buf.byteLength === 0) throw bad('Uploaded file is empty')
      if (buf.byteLength > MAX_SOCIAL_UPLOAD_BYTES) {
        throw bad('File exceeds the 50 MB social media upload limit')
      }

      const { ext, mime } = resolveAllowedMediaType(origName, rawMime)
      const safeBase = path
        .basename(origName, path.extname(origName))
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
      const storedName = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${safeBase ? `-${safeBase}` : ''}${ext}`

      await storage.putObject(`social/${storedName}`, buf, mime)
      logAudit(reqCtx(req), 'social_media_upload', 0, 'upload', { storedName, mime, sizeBytes: buf.byteLength }, origName)

      reply.code(201)
      return {
        ok: true,
        url: `/api/v1/social-media/media/${storedName}`,
        storedName,
        name: path.basename(origName).slice(0, 200),
        mime,
        sizeBytes: buf.byteLength,
      }
    },
  )

  app.get('/api/v1/social-media/media/:file', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Social media files are restricted to Betterway staff')

    const rawFile = String((req.params as { file?: string }).file ?? '')
    const base = path.basename(rawFile)
    if (!rawFile || rawFile !== base || rawFile.includes('..') || rawFile.includes('/') || rawFile.includes('\\') || !SAFE_MEDIA_FILENAME_RE.test(base)) {
      throw bad('Invalid media filename')
    }

    const ext = path.extname(base).toLowerCase()
    const mime = ALLOWED_EXT_TO_MIME[ext]
    if (!mime) throw bad('Unsupported media file extension')

    const data = await storage.getObject(`social/${base}`)
    if (!data) throw notFound('Social media asset not found')

    reply.header('content-type', mime)
    reply.header('x-content-type-options', 'nosniff')
    reply.header('cache-control', 'private, max-age=3600')
    reply.header('content-disposition', `inline; filename="${base}"`)
    return reply.send(data)
  })
}
