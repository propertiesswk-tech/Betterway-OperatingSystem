import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { currentDb, q } from '../db'
import { config } from '../config'
import { can } from '../engine'
import { bad, forbidden, notFound, nowIso, safeJson } from '../util'
import { notifyOwners } from '../notify'
import { assertCookieCsrfIfBrowser } from './helpers'
import { timingSafeStringEqual } from '../lib/website-security'
import {
  diffBankRateOverrides,
  getDefaultLiveRatesSnapshot,
  mergeBankRateOverrides,
  resolveLiveBankMatrix,
  type BankRateOverride,
  type LiveEiborTenors,
  type LiveRatesSnapshot,
} from '../../shared/mortgage/live-rates'
import {
  fetchLiveAedFx,
  getLatestLiveRatesSnapshot,
  isCbuaeSyncStale,
  loadLiveRatesHistory,
  loadPendingRateDrafts,
  loadRatesAutoSyncConfig,
  mergeEiborTenors,
  mirrorRatesToWebsiteAndSettings,
  saveLiveRatesHistory,
  savePendingRateDrafts,
  saveRatesAutoSyncConfig,
  syncLiveEiborIfStale,
} from '../../shared/mortgage/live-eibor-engine'
import {
  fetchAndParseGoogleSheetRates,
  parseBankRatesCsvText,
  parseRmRateCircularText,
} from '../../shared/mortgage/bank-rate-sheet-sync'
import {
  buildMasterBankRatesTemplateWorkbook,
  parseBankRatesExcelBuffer,
} from '../../shared/mortgage/bank-rate-sheet-excel'
import {
  buildLiveMarketRatesResponse,
  buildPublicRatesResponse,
  createRateDraftRows,
  latestDbEiborSnapshot,
  listRateDraftRows,
  triggerBackgroundCbuaeSync,
  upsertEiborSnapshotRow,
} from '../domain/live-rates-db'

const syncSheetJsonSchema = z.object({
  mode: z.enum(['preview', 'draft', 'publish']).default('draft'),
  circularText: z.string().max(100_000).optional(),
  csvText: z.string().max(500_000).optional(),
  googleSheetUrl: z.string().trim().url().max(600).optional(),
  sourceLabel: z.string().trim().max(120).optional(),
  overrides: z.array(z.record(z.string(), z.any())).max(200).optional(),
  eiborPatch: z.record(z.string(), z.any()).optional(),
})

/** Fetches the newest EIBOR and exchange rates, saves them, and tells the Owners when the rate changed. */
async function updateLiveRates(actor: string) {
  const res = await syncLiveEiborIfStale({ force: true, actor })
  let snap = res.snapshot

  try {
    const fxRes = await fetchLiveAedFx()
    if (fxRes.ok && fxRes.fxPerAed) {
      snap = { ...snap, fxPerAed: fxRes.fxPerAed }
    }
  } catch {
    /* retain cached FX rates */
  }

  upsertEiborSnapshotRow(snap)
  if (res.published) {
    notifyOwners(
      `CBUAE EIBOR Fixing Updated (${snap.eibor.asOfDate})`,
      `3M EIBOR is now ${snap.eibor.threeMonth.toFixed(4)}%. Live public & desk matrices updated.`,
      '/rates',
      'info',
      `eibor-cron:${snap.snapshotId}`,
    )
  }
  return { res, snap }
}

/** Hourly job: asks for new rates only when a newer fixing is due or the saved ones are over 6 hours old. */
export async function runRatesUpdateIfDue(): Promise<boolean> {
  if (!isCbuaeSyncStale(latestDbEiborSnapshot(getDefaultLiveRatesSnapshot()))) return false
  const { res, snap } = await updateLiveRates('Hourly rate check')
  console.log(`[rates] checked: latest fixing ${snap.eibor.asOfDate}, new rate ${res.published ? 'saved' : 'not out yet or unchanged'}`)
  return true
}

function hasCronOrStaffAuth(req: any): { ok: true } | { ok: false; status: number; error: string } {
  const configured = String(process.env.CRON_SECRET ?? config.cronSecret ?? '').trim()
  const hdrSecret = String(req.headers['x-cron-secret'] ?? '').trim()
  const authHdr = String(req.headers.authorization ?? '').trim()
  const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : ''
  const supplied = hdrSecret || (bearer && !bearer.startsWith('bw_') ? bearer : '')

  if (supplied) {
    if (!configured || !timingSafeStringEqual(supplied, configured)) {
      return { ok: false, status: 401, error: 'Invalid CRON_SECRET credential' }
    }
    return { ok: true }
  }

  const role = req.user?.bw_role ?? req.user?.role_name
  if (req.user && (req.user.isOwner || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER')) {
    assertCookieCsrfIfBrowser(req)
    return { ok: true }
  }

  return { ok: false, status: 401, error: 'CRON_SECRET or authorized staff session required' }
}

function assertCanStageRates(user: any) {
  const role = user?.bw_role ?? user?.role_name
  const allowed =
    user?.isOwner ||
    role === 'OPERATIONS_MANAGER' ||
    role === 'TEAM_MANAGER' ||
    role === 'OFFICE_ADMIN' ||
    role === 'IT_MARKETING' ||
    can(user, 'bank_products', 'edit')
  if (!allowed) {
    throw forbidden('Only Management, Operations, Office Admin, or Owners can manage bank rate sheets')
  }
}

export const ratesRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/rates/live', async req => {
    const qObj = (req.query ?? {}) as Record<string, unknown>
    const force = qObj.refresh === '1' || qObj.force === '1'
    let snap = latestDbEiborSnapshot(await getLatestLiveRatesSnapshot())
    if (force) {
      assertCanStageRates(req.user)
      const res = await syncLiveEiborIfStale({ force: true, actor: req.user?.name || 'Manual Refresh' })
      snap = res.snapshot
      if (res.synced) upsertEiborSnapshotRow(snap)
    } else {
      // Non-blocking debounced background CBUAE refresh if snapshot is missing live fetch or >6h old
      triggerBackgroundCbuaeSync(currentDb(), 6)
    }
    const history = await loadLiveRatesHistory()
    const autoSyncConfig = await loadRatesAutoSyncConfig()
    const drafts = listRateDraftRows()
    return {
      ...buildLiveMarketRatesResponse(snap),
      autoSyncConfig,
      drafts,
      historyCount: history.length,
      history: history.slice(0, 15).map(h => ({
        snapshotId: h.snapshotId,
        version: h.version,
        effectiveFromIso: h.effectiveFromIso,
        updatedBy: h.updatedBy,
        source: h.source,
        eiborAsOf: h.eibor.asOfDate,
        threeMonth: h.eibor.threeMonth,
        overridesCount: h.bankOverrides.length,
      })),
    }
  })

  app.post('/api/v1/rates/sync', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const actor = req.user?.name || 'Staff Live CBUAE Sync'
    const syncRes = await syncLiveEiborIfStale({ force: true, actor })
    let snap = syncRes.snapshot
    try {
      const fxRes = await fetchLiveAedFx()
      if (fxRes.ok && fxRes.fxPerAed) {
        snap = { ...snap, fxPerAed: fxRes.fxPerAed }
      }
    } catch {
      /* retain cached FX */
    }
    if (syncRes.synced) {
      upsertEiborSnapshotRow(snap)
    }
    const history = await loadLiveRatesHistory()
    const autoSyncConfig = await loadRatesAutoSyncConfig()
    const drafts = listRateDraftRows()
    return {
      ...buildLiveMarketRatesResponse(snap),
      synced: syncRes.synced,
      published: syncRes.published,
      liveResult: syncRes.liveResult ?? null,
      autoSyncConfig,
      drafts,
      historyCount: history.length,
    }
  })

  app.post('/api/v1/rates/live', async req => {
    assertCanStageRates(req.user)
    const body = (req.body ?? {}) as Record<string, any>
    const action = String(body.action || 'refresh').trim().toLowerCase()

    if (action === 'update_config') {
      const nextCfg = await saveRatesAutoSyncConfig({
        googleSheetCsvUrl: body.googleSheetCsvUrl !== undefined ? String(body.googleSheetCsvUrl).trim() : undefined,
        dailyCronDubaiGst: body.dailyCronDubaiGst !== undefined ? String(body.dailyCronDubaiGst).trim() : undefined,
      })
      return { ok: true, autoSyncConfig: nextCfg }
    }

    const syncRes = await syncLiveEiborIfStale({ force: true, actor: req.user?.name || 'Staff Refresh' })
    upsertEiborSnapshotRow(syncRes.snapshot)
    return {
      ...buildLiveMarketRatesResponse(syncRes.snapshot),
      synced: syncRes.synced,
      published: syncRes.published,
      liveResult: syncRes.liveResult ?? null,
    }
  })

  const handleCronSync = async (req: any, reply: any) => {
    const auth = hasCronOrStaffAuth(req)
    if (!auth.ok) {
      return reply.code(auth.status).send({ error: auth.error })
    }

    const { res, snap } = await updateLiveRates(req.user?.name || 'CBUAE Cron Sync')
    return {
      ok: true,
      synced: res.synced,
      published: res.published,
      snapshotId: snap.snapshotId,
      eibor: snap.eibor,
      fxPerAed: snap.fxPerAed,
      source: snap.source,
      liveResult: res.liveResult ?? null,
    }
  }

  app.get('/api/v1/rates/cron-sync', handleCronSync)
  app.post('/api/v1/rates/cron-sync', handleCronSync)

  app.post('/api/v1/rates/sync-sheet', async req => {
    assertCanStageRates(req.user)
    const actor = req.user!

    let mode: 'preview' | 'draft' | 'publish' = 'draft'
    let sourceLabel = 'Manual Sheet / Circular Sync'
    let overrides: BankRateOverride[] = []
    let eiborPatch: Partial<LiveEiborTenors> | undefined
    let warnings: string[] = []
    let rowsProcessed = 0

    if (req.isMultipart()) {
      let fileBuf: Buffer | null = null
      let fileName = ''
      for await (const part of req.parts()) {
        if (part.type === 'field') {
          if (part.fieldname === 'mode') {
            const m = String(part.value ?? 'draft').trim()
            if (m === 'preview' || m === 'draft' || m === 'publish') mode = m
          } else if (part.fieldname === 'sourceLabel') {
            sourceLabel = String(part.value ?? sourceLabel).trim().slice(0, 120)
          }
        } else if (part.type === 'file' && !fileBuf) {
          fileName = part.filename || 'rates.xlsx'
          const chunks: Buffer[] = []
          let size = 0
          for await (const c of part.file) {
            size += c.length
            if (size > 15 * 1024 * 1024) throw bad('Rate sheet file exceeds 15 MB limit')
            chunks.push(c)
          }
          fileBuf = Buffer.concat(chunks)
        }
      }
      if (!fileBuf) throw bad('Upload an .xlsx or .csv rate sheet file')
      sourceLabel = `File Upload (${fileName.slice(0, 80)})`
      if (fileName.toLowerCase().endsWith('.csv')) {
        const parsed = parseBankRatesCsvText(fileBuf.toString('utf8'))
        overrides = parsed.overrides
        eiborPatch = parsed.eiborPatch
        warnings = parsed.warnings
        rowsProcessed = parsed.rowsProcessed
      } else {
        const parsed = await parseBankRatesExcelBuffer(fileBuf)
        overrides = parsed.overrides
        eiborPatch = parsed.eiborPatch
        warnings = parsed.warnings
        rowsProcessed = parsed.rowsProcessed
      }
    } else {
      const parsedBody = syncSheetJsonSchema.parse(req.body ?? {})
      mode = parsedBody.mode
      if (parsedBody.sourceLabel) sourceLabel = parsedBody.sourceLabel

      if (parsedBody.googleSheetUrl) {
        sourceLabel = 'Google Sheet CSV Sync'
        const gs = await fetchAndParseGoogleSheetRates(parsedBody.googleSheetUrl)
        overrides = gs.overrides
        eiborPatch = gs.eiborPatch
        warnings = gs.warnings
        rowsProcessed = gs.rowsProcessed
      } else if (parsedBody.csvText) {
        sourceLabel = parsedBody.sourceLabel || 'CSV Paste Sync'
        const csv = parseBankRatesCsvText(parsedBody.csvText)
        overrides = csv.overrides
        eiborPatch = csv.eiborPatch
        warnings = csv.warnings
        rowsProcessed = csv.rowsProcessed
      } else if (parsedBody.circularText) {
        sourceLabel = parsedBody.sourceLabel || 'Bank RM Rate Circular'
        const circ = parseRmRateCircularText(parsedBody.circularText)
        overrides = circ.overrides
        eiborPatch = circ.eiborPatch
        warnings = circ.warnings
        rowsProcessed = circ.rowsProcessed
      } else if (Array.isArray(parsedBody.overrides)) {
        overrides = parsedBody.overrides as BankRateOverride[]
        rowsProcessed = overrides.length
      }

      if (parsedBody.eiborPatch) {
        eiborPatch = { ...(eiborPatch ?? {}), ...(parsedBody.eiborPatch as Partial<LiveEiborTenors>) }
      }
    }

    const curSnap = latestDbEiborSnapshot(await getLatestLiveRatesSnapshot())
    const curBanks = resolveLiveBankMatrix(curSnap.bankOverrides, curSnap.eibor)
    const diffs = diffBankRateOverrides(curBanks, overrides)

    if (mode === 'preview') {
      return {
        ok: true,
        mode: 'preview',
        rowsProcessed,
        overrides,
        eiborPatch: eiborPatch ?? null,
        diffs,
        warnings,
      }
    }

    if (mode === 'draft') {
      if (overrides.length === 0 && !eiborPatch) {
        throw bad(warnings[0] || 'No valid bank rate updates detected to stage')
      }
      const created = createRateDraftRows({
        overrides,
        eiborPatch: eiborPatch ?? null,
        sourceLabel,
        submittedByUserId: actor.id,
      })
      const existingDrafts = await loadPendingRateDrafts()
      await savePendingRateDrafts([
        {
          id: `draft-${Date.now()}`,
          createdAtIso: nowIso(),
          submittedBy: actor.name,
          sourceLabel,
          changes: overrides,
          eiborPatch,
          status: 'PENDING',
        },
        ...existingDrafts,
      ])
      notifyOwners(
        `Rate Sheet Draft Ready for Approval (${created.length})`,
        `${actor.name} staged ${created.length} product update(s) from ${sourceLabel}.`,
        '/rates',
        'approval',
        `rate-draft:${created[0]?.id ?? Date.now()}`,
      )
      return {
        ok: true,
        mode: 'draft',
        draftsCreated: created.length,
        drafts: created,
        diffs,
        warnings,
      }
    }

    // mode === 'publish' -> strict Owner governance check
    if (!actor.isOwner) {
      throw forbidden('Only Co-Owners may publish live rate snapshots directly; stage with mode: "draft" for approval.')
    }

    const history = await loadLiveRatesHistory()
    const now = nowIso()
    const nextEibor = eiborPatch ? mergeEiborTenors(curSnap.eibor, eiborPatch) : curSnap.eibor
    const nextOverrides = mergeBankRateOverrides(curSnap.bankOverrides, overrides)
    const nextSnap: LiveRatesSnapshot = {
      snapshotId: `SNAP-V${curSnap.version + 1}-${Date.now().toString().slice(-5)}`,
      version: curSnap.version + 1,
      effectiveFromIso: now,
      updatedBy: actor.name,
      source: sourceLabel,
      eibor: nextEibor,
      fxPerAed: curSnap.fxPerAed,
      bankOverrides: nextOverrides,
      note: `Published ${overrides.length} bank rate override(s) via ${sourceLabel}`,
    }

    await saveLiveRatesHistory([nextSnap, ...history])
    await mirrorRatesToWebsiteAndSettings(nextSnap)
    upsertEiborSnapshotRow(nextSnap)

    return {
      ok: true,
      mode: 'publish',
      snapshot: buildPublicRatesResponse(nextSnap),
      diffs,
      warnings,
    }
  })

  app.post('/api/v1/rates/drafts/:id/decide', async req => {
    const actor = req.user!
    if (!actor.isOwner) {
      throw forbidden('Only Co-Owners may approve or reject bank rate drafts')
    }
    const rawId = String((req.params as any).id ?? '').trim()
    const draftId = Number(rawId)
    if (!Number.isInteger(draftId) || draftId <= 0) throw bad('Invalid draft ID')
    const draft = q.get<Record<string, any>>(`SELECT * FROM rate_drafts WHERE id = ?`, draftId)
    if (!draft) throw notFound('Rate draft not found')

    const body = (req.body ?? {}) as { decision?: string; note?: string }
    const decision = String(body.decision || '').trim().toUpperCase()
    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      throw bad('decision must be APPROVED or REJECTED')
    }

    const now = nowIso()
    const nextStatus = decision === 'APPROVED' ? 'Approved' : 'Rejected'
    let publishedSnapshot: ReturnType<typeof buildPublicRatesResponse> | null = null

    if (decision === 'APPROVED') {
      const payload = safeJson<{ override?: BankRateOverride | null; eiborPatch?: Partial<LiveEiborTenors> | null }>(
        draft.payload_json,
        {},
      )
      const curSnap = latestDbEiborSnapshot(await getLatestLiveRatesSnapshot())
      const history = await loadLiveRatesHistory()
      const nextEibor = payload.eiborPatch ? mergeEiborTenors(curSnap.eibor, payload.eiborPatch) : curSnap.eibor
      const nextOverrides = payload.override
        ? mergeBankRateOverrides(curSnap.bankOverrides, [payload.override])
        : curSnap.bankOverrides
      const nextSnap: LiveRatesSnapshot = {
        snapshotId: `SNAP-V${curSnap.version + 1}-${Date.now().toString().slice(-5)}`,
        version: curSnap.version + 1,
        effectiveFromIso: now,
        updatedBy: actor.name,
        source: `Approved Draft ${draft.draft_code} (${draft.source})`,
        eibor: nextEibor,
        fxPerAed: curSnap.fxPerAed,
        bankOverrides: nextOverrides,
        note: body.note || `Approved by ${actor.name}`,
      }
      await saveLiveRatesHistory([nextSnap, ...history])
      await mirrorRatesToWebsiteAndSettings(nextSnap)
      upsertEiborSnapshotRow(nextSnap)
      publishedSnapshot = buildPublicRatesResponse(nextSnap)
    }

    q.run(
      `UPDATE rate_drafts SET status = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?`,
      nextStatus,
      actor.id,
      now,
      now,
      draftId,
    )

    try {
      q.run(
        `UPDATE owner_approvals SET status = ?, updated_at = ? WHERE reference_table = 'rate_drafts' AND reference_id = ? AND status IN ('PENDING','OWNER_1_APPROVED')`,
        decision,
        now,
        String(draftId),
      )
    } catch {
      /* non-fatal */
    }

    const updatedDraft = q.get<Record<string, any>>(`SELECT * FROM rate_drafts WHERE id = ?`, draftId)
    return {
      ok: true,
      draft: updatedDraft,
      snapshot: publishedSnapshot,
    }
  })

  app.get('/api/v1/rates/template', async (_req, reply) => {
    const snap = latestDbEiborSnapshot(await getLatestLiveRatesSnapshot())
    const banks = resolveLiveBankMatrix(snap.bankOverrides, snap.eibor)
    const xlsxBuf = await buildMasterBankRatesTemplateWorkbook(banks, snap.eibor)

    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    reply.header('Content-Disposition', 'attachment; filename="betterway-bank-rates-template.xlsx"')
    reply.header('Cache-Control', 'private, no-store')
    return reply.send(xlsxBuf)
  })
}
