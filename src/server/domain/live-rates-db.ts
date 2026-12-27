import crypto from 'node:crypto'
import type Database from 'better-sqlite3'
import { isDemoWorkspace, q, runInDb, tx } from '../db'
import { nowIso, safeJson } from '../util'
import { createOwnerApproval } from '../engine'
import {
  CBUAE_LIVE_RULES_2026,
  EXTRA_PANEL_BANK_RATES,
  getDefaultLiveRatesSnapshot,
  resolveFull24BankMatrix,
  resolveLiveBankMatrix,
  type BankRateOverride,
  type LiveEiborTenors,
  type LiveRatesSnapshot,
  type PendingRateDraft,
  type RatesAutoSyncConfig,
} from '../../shared/mortgage/live-rates'
import {
  CBUAE_PUBLIC_SOURCE_URL,
  fetchLiveAedFx,
  isCbuaeSyncStale,
  LIVE_RATES_AUTOSYNC_KEY,
  LIVE_RATES_DRAFTS_KEY,
  LIVE_RATES_HISTORY_KEY,
  registerLiveRatesPersistenceAdapter,
  syncLiveCbuaeRates,
} from '../../shared/mortgage/live-eibor-engine'

let adapterRegistered = false

function upsertSettingJson(key: string, value: unknown): void {
  q.run(
    `INSERT INTO settings(key, value, updated_at) VALUES (?,?,?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    JSON.stringify(value),
    nowIso(),
  )
}

function readSettingJson<T>(key: string): T | null {
  const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, key)
  if (!row) return null
  return safeJson<T | null>(row.value, null)
}

export function upsertEiborSnapshotRow(snap: LiveRatesSnapshot): void {
  const e = snap.eibor
  const existing = q.get<{ id: number }>(
    `SELECT id FROM eibor_snapshots WHERE snapshot_id = ?`,
    snap.snapshotId,
  )
  const raw = JSON.stringify({
    version: snap.version,
    effectiveFromIso: snap.effectiveFromIso,
    updatedBy: snap.updatedBy,
    source: snap.source,
    eibor: snap.eibor,
    fxPerAed: snap.fxPerAed,
    bankOverrides: snap.bankOverrides,
    bankOverridesCount: snap.bankOverrides.length,
  })
  if (existing) {
    q.run(
      `UPDATE eibor_snapshots
       SET as_of_date = ?, overnight = ?, one_week = ?, one_month = ?, three_month = ?, six_month = ?, one_year = ?, source = ?, raw_json = ?
       WHERE id = ?`,
      e.asOfDate,
      e.overnight ?? null,
      e.oneWeek ?? null,
      e.oneMonth ?? null,
      e.threeMonth,
      e.sixMonth ?? null,
      e.oneYear ?? null,
      e.source || snap.source,
      raw,
      existing.id,
    )
    return
  }
  q.run(
    `INSERT INTO eibor_snapshots(
       snapshot_id, as_of_date, overnight, one_week, one_month, three_month, six_month, one_year, source, raw_json, created_at
     ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    snap.snapshotId,
    e.asOfDate,
    e.overnight ?? null,
    e.oneWeek ?? null,
    e.oneMonth ?? null,
    e.threeMonth,
    e.sixMonth ?? null,
    e.oneYear ?? null,
    e.source || snap.source,
    raw,
    snap.effectiveFromIso || nowIso(),
  )
}

export function ensureLiveRatesPersistenceRegistered(): void {
  if (adapterRegistered) return
  adapterRegistered = true

  registerLiveRatesPersistenceAdapter({
    async loadHistory() {
      try {
        return readSettingJson<LiveRatesSnapshot[]>(LIVE_RATES_HISTORY_KEY)
      } catch {
        return null
      }
    },
    async saveHistory(history) {
      try {
        tx(() => {
          upsertSettingJson(LIVE_RATES_HISTORY_KEY, history)
          if (history[0]) upsertEiborSnapshotRow(history[0])
        })
        return true
      } catch {
        return false
      }
    },
    async loadAutoSyncConfig() {
      try {
        return readSettingJson<Partial<RatesAutoSyncConfig>>(LIVE_RATES_AUTOSYNC_KEY)
      } catch {
        return null
      }
    },
    async saveAutoSyncConfig(cfg) {
      try {
        upsertSettingJson(LIVE_RATES_AUTOSYNC_KEY, cfg)
      } catch {
        /* non-fatal */
      }
    },
    async loadPendingDrafts() {
      try {
        const stored = readSettingJson<PendingRateDraft[]>(LIVE_RATES_DRAFTS_KEY)
        if (stored && Array.isArray(stored)) return stored
        return []
      } catch {
        return []
      }
    },
    async savePendingDrafts(drafts) {
      try {
        upsertSettingJson(LIVE_RATES_DRAFTS_KEY, drafts)
        return true
      } catch {
        return false
      }
    },
    async mirrorSnapshot(snapshot) {
      try {
        tx(() => {
          upsertSettingJson('eibor_snapshot', snapshot.eibor)
          upsertEiborSnapshotRow(snapshot)
        })
      } catch {
        /* non-fatal */
      }
    },
  })
}

export function createRateDraftRows(params: {
  overrides: BankRateOverride[]
  eiborPatch?: Partial<LiveEiborTenors> | null
  sourceLabel: string
  submittedByUserId: number
}): Array<Record<string, any>> {
  const now = nowIso()
  const created: Array<Record<string, any>> = []
  tx(() => {
    for (const ov of params.overrides) {
      const draftCode = `RDF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      const ratePct = Number(ov.fixedRatePct ?? 0)
      const revertPct = ov.followOnMarginPct ?? null
      const id = q.insert(
        `INSERT INTO rate_drafts(
           draft_code, bank_code, loan_profile, proposed_rate_pct, proposed_revert_margin_pct,
           source, status, submitted_by, payload_json, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        draftCode,
        ov.bankCode,
        ov.profile,
        ratePct,
        revertPct,
        params.sourceLabel.slice(0, 120),
        'Pending Owner Approval',
        params.submittedByUserId,
        JSON.stringify({ override: ov, eiborPatch: params.eiborPatch ?? null }),
        now,
        now,
      )
      const row = q.get<Record<string, any>>(`SELECT * FROM rate_drafts WHERE id = ?`, id)!
      created.push(row)
    }
    if (created.length === 0 && params.eiborPatch && Object.keys(params.eiborPatch).length > 0) {
      const draftCode = `RDF-EIBOR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      const ratePct = Number(params.eiborPatch.threeMonth ?? params.eiborPatch.oneMonth ?? 0)
      const id = q.insert(
        `INSERT INTO rate_drafts(
           draft_code, bank_code, loan_profile, proposed_rate_pct, proposed_revert_margin_pct,
           source, status, submitted_by, payload_json, created_at, updated_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        draftCode,
        'EIBOR',
        'TENORS',
        ratePct,
        null,
        params.sourceLabel.slice(0, 120),
        'Pending Owner Approval',
        params.submittedByUserId,
        JSON.stringify({ override: null, eiborPatch: params.eiborPatch }),
        now,
        now,
      )
      const row = q.get<Record<string, any>>(`SELECT * FROM rate_drafts WHERE id = ?`, id)!
      created.push(row)
    }
    if (created.length > 0) {
      createOwnerApproval({
        approvalKind: 'WEBSITE_PUBLISH',
        referenceTable: 'rate_drafts',
        referenceId: String(created[0].id),
        title: `Bank Rate Sheet Update (${created.length} product${created.length > 1 ? 's' : ''})`,
        summary: `Source: ${params.sourceLabel}. Banks: ${[...new Set(created.map(c => c.bank_code))].join(', ')}`,
        requestedBy: params.submittedByUserId,
      })
    }
  })
  return created
}

export function listRateDraftRows(status?: string) {
  if (status) {
    return q.all<Record<string, any>>(
      `SELECT * FROM rate_drafts WHERE status = ? ORDER BY id DESC LIMIT 100`,
      status,
    )
  }
  return q.all<Record<string, any>>(`SELECT * FROM rate_drafts ORDER BY id DESC LIMIT 100`)
}

export function latestDbEiborSnapshot(fallbackSnap?: LiveRatesSnapshot): LiveRatesSnapshot {
  const base = fallbackSnap ?? getDefaultLiveRatesSnapshot()
  const row = q.get<Record<string, any>>(`SELECT * FROM eibor_snapshots ORDER BY id DESC LIMIT 1`)
  if (!row) return base
  const raw = safeJson<Record<string, any>>(row.raw_json, {})
  return {
    snapshotId: row.snapshot_id || base.snapshotId,
    version: Number(raw.version ?? base.version),
    effectiveFromIso: raw.effectiveFromIso || row.created_at || base.effectiveFromIso,
    updatedBy: raw.updatedBy || base.updatedBy,
    source: raw.source || row.source || base.source,
    eibor: {
      asOfDate: row.as_of_date || base.eibor.asOfDate,
      valueDate: raw.eibor?.valueDate ?? base.eibor.valueDate,
      baseRatePct: Number(raw.eibor?.baseRatePct ?? base.eibor.baseRatePct),
      overnight: row.overnight != null ? Number(row.overnight) : base.eibor.overnight,
      oneWeek: row.one_week != null ? Number(row.one_week) : base.eibor.oneWeek,
      oneMonth: row.one_month != null ? Number(row.one_month) : base.eibor.oneMonth,
      threeMonth: Number(row.three_month ?? base.eibor.threeMonth),
      sixMonth: row.six_month != null ? Number(row.six_month) : base.eibor.sixMonth,
      oneYear: row.one_year != null ? Number(row.one_year) : base.eibor.oneYear,
      source: row.source || base.eibor.source,
      fetchedAtIso: raw.eibor?.fetchedAtIso,
    },
    fxPerAed: raw.fxPerAed || base.fxPerAed,
    bankOverrides: Array.isArray(raw.bankOverrides) ? raw.bankOverrides : base.bankOverrides,
    note: base.note,
  }
}

export type LiveRatesSourceKind = 'CBUAE_LIVE' | 'ADMIN_OVERRIDE' | 'BASELINE_CACHE'

export function classifyRatesSource(snapshot: LiveRatesSnapshot): LiveRatesSourceKind {
  const srcText = String(snapshot.source || '')
  if (
    snapshot.bankOverrides.length > 0 ||
    /override|manual|approved draft|rate card|circular|sheet|csv paste|file upload/i.test(srcText)
  ) {
    return 'ADMIN_OVERRIDE'
  }
  if (
    Boolean(snapshot.eibor.fetchedAtIso) ||
    (/live eibor|cbuae.*mirror|official fixing|central bank/i.test(srcText) &&
      snapshot.snapshotId !== 'SNAP-BASE-2026-12-07')
  ) {
    return 'CBUAE_LIVE'
  }
  return 'BASELINE_CACHE'
}

export function formatLiveEiborPayload(eibor: LiveEiborTenors) {
  return {
    ...eibor,
    effectiveDate: eibor.asOfDate,
    '1w': eibor.oneWeek ?? null,
    '1m': eibor.oneMonth,
    '3m': eibor.threeMonth,
    '6m': eibor.sixMonth,
    '1y': eibor.oneYear,
  }
}

function computeBestFixedPct(banks: ReturnType<typeof resolveFull24BankMatrix>): number {
  let best = Number.POSITIVE_INFINITY
  for (const b of banks) {
    const r = b.profiles?.STL?.fixedRatePct ?? b.fixedRatePct
    if (typeof r === 'number' && Number.isFinite(r) && r > 0 && r < best) best = r
  }
  return Number.isFinite(best) ? Number(best.toFixed(2)) : 3.89
}

export function buildPublicRatesResponse(snapshot: LiveRatesSnapshot) {
  const banks = resolveLiveBankMatrix(snapshot.bankOverrides, snapshot.eibor)
  const panelBanks = resolveFull24BankMatrix(snapshot.bankOverrides, snapshot.eibor)
  const sourceKind = classifyRatesSource(snapshot)
  return {
    ok: true,
    brand: 'Betterway Mortgage Broker L.L.C',
    snapshotId: snapshot.snapshotId,
    version: snapshot.version,
    effectiveFromIso: snapshot.effectiveFromIso,
    source: snapshot.source,
    sourceKind,
    sourceLabel: snapshot.source,
    sourceUrl: CBUAE_PUBLIC_SOURCE_URL,
    fetchedAt: snapshot.eibor.fetchedAtIso || snapshot.effectiveFromIso,
    isLive: sourceKind === 'CBUAE_LIVE',
    cbuaeBaseRate: snapshot.eibor.baseRatePct,
    cbuaeRules: CBUAE_LIVE_RULES_2026,
    eibor: formatLiveEiborPayload(snapshot.eibor),
    fxPerAed: snapshot.fxPerAed,
    bestFixedPct: computeBestFixedPct(panelBanks),
    banks,
    panelBanks,
    extraBanks: EXTRA_PANEL_BANK_RATES,
  }
}

export function buildLiveMarketRatesResponse(snapshot: LiveRatesSnapshot) {
  const coreBanks = resolveLiveBankMatrix(snapshot.bankOverrides, snapshot.eibor)
  const banks = resolveFull24BankMatrix(snapshot.bankOverrides, snapshot.eibor)
  const sourceKind = classifyRatesSource(snapshot)
  return {
    ok: true,
    brand: 'Betterway Mortgage Broker L.L.C',
    snapshotId: snapshot.snapshotId,
    version: snapshot.version,
    effectiveFromIso: snapshot.effectiveFromIso,
    source: sourceKind,
    sourceKind,
    sourceLabel: snapshot.source,
    sourceUrl: CBUAE_PUBLIC_SOURCE_URL,
    fetchedAt: snapshot.eibor.fetchedAtIso || snapshot.effectiveFromIso,
    isLive: sourceKind === 'CBUAE_LIVE',
    cbuaeBaseRate: snapshot.eibor.baseRatePct,
    cbuaeRules: CBUAE_LIVE_RULES_2026,
    eibor: formatLiveEiborPayload(snapshot.eibor),
    fxPerAed: snapshot.fxPerAed,
    bestFixedPct: computeBestFixedPct(banks),
    banks,
    coreBanks,
    extraBanks: EXTRA_PANEL_BANK_RATES,
  }
}

let bgSyncInflight = false
let lastBgSyncAttemptMs = 0

/**
 * Triggers a non-blocking, debounced background CBUAE live sync when the latest snapshot
 * is missing a live fetch timestamp or older than `maxAgeHours` (default 6h).
 * Automatically skipped under `NODE_ENV=test` / `VITEST` so tests remain fast and deterministic.
 */
export function triggerBackgroundCbuaeSync(dbRef: Database.Database, maxAgeHours = 6, actor = 'Auto CBUAE Live Sync'): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return
  // The demo keeps its invented rates, and never uses up the turn of the real system.
  if (isDemoWorkspace()) return
  if (bgSyncInflight) return
  const nowMs = Date.now()
  if (nowMs - lastBgSyncAttemptMs < 60_000) return

  let snap: LiveRatesSnapshot
  try {
    snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())
  } catch {
    return
  }
  if (!isCbuaeSyncStale(snap, maxAgeHours, nowMs)) return

  bgSyncInflight = true
  lastBgSyncAttemptMs = nowMs
  void runInDb(dbRef, async () => {
    try {
      const res = await syncLiveCbuaeRates({ force: true, actor, maxAgeHours })
      let nextSnap = res.snapshot
      try {
        const fxRes = await fetchLiveAedFx()
        if (fxRes.ok && fxRes.fxPerAed) {
          nextSnap = { ...nextSnap, fxPerAed: fxRes.fxPerAed }
        }
      } catch {
        /* keep existing FX */
      }
      if (res.synced) {
        upsertEiborSnapshotRow(nextSnap)
      }
    } catch {
      /* non-fatal background refresh */
    } finally {
      bgSyncInflight = false
    }
  })
}
