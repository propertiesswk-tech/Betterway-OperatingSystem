import crypto from 'node:crypto'
import { q, tx } from '../db'
import { nowIso, safeJson } from '../util'
import { createOwnerApproval } from '../engine'
import {
  EXTRA_PANEL_BANK_RATES,
  getDefaultLiveRatesSnapshot,
  resolveLiveBankMatrix,
  type BankRateOverride,
  type LiveEiborTenors,
  type LiveRatesSnapshot,
  type PendingRateDraft,
  type RatesAutoSyncConfig,
} from '../../shared/mortgage/live-rates'
import {
  LIVE_RATES_AUTOSYNC_KEY,
  LIVE_RATES_DRAFTS_KEY,
  LIVE_RATES_HISTORY_KEY,
  registerLiveRatesPersistenceAdapter,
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

export function buildPublicRatesResponse(snapshot: LiveRatesSnapshot) {
  const banks = resolveLiveBankMatrix(snapshot.bankOverrides, snapshot.eibor)
  return {
    ok: true,
    brand: 'Betterway Mortgage Broker L.L.C',
    snapshotId: snapshot.snapshotId,
    version: snapshot.version,
    effectiveFromIso: snapshot.effectiveFromIso,
    source: snapshot.source,
    eibor: snapshot.eibor,
    fxPerAed: snapshot.fxPerAed,
    banks,
    extraBanks: EXTRA_PANEL_BANK_RATES,
  }
}
