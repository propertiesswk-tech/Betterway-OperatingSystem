import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { canAccessCaseLoginRow, canViewEntity, maskRecs, ownRowsClause } from '../engine'
import { loadCaseLoginChildren, sanitizeCaseLoginForStaff } from '../domain/case-logins'
import { bad, forbidden, fromCents } from '../util'
import { ENTITIES } from '../../shared/entities'

/**
 * Money is stored in fils (cents); records here are read straight from their tables, so turn money fields
 * back into dirhams, as every other API does. Without this a property of AED 3,000,000 reached the
 * Eligibility & Bank Offers as 300,000,000.
 */
function inAed<T extends Record<string, any> | null>(table: string, row: T): T {
  const def = ENTITIES[table]
  if (!row || !def) return row
  const out: Record<string, any> = { ...row }
  for (const f of def.fields) if (f.type === 'money' && out[f.name] != null) out[f.name] = fromCents(out[f.name])
  return out as T
}

export interface PermanentRefTimelineEvent {
  at: string
  module: string
  title: string
  status?: string
  detail?: string
}

export const permanentRefRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/permanent-ref/:ref', async req => {
    const actor = req.user!
    if (actor.party_id) throw forbidden('Staff access required')

    const rawRef = String((req.params as { ref?: string }).ref ?? '').trim().toUpperCase()
    if (!rawRef || rawRef.length < 4 || rawRef.length > 40) {
      throw bad('Invalid permanent reference number')
    }

    // A reference is printed on letters and messages, so knowing one opens nothing by itself: each part shows only
    // when this person may open that record on its own screen (department, own clients, masked fields).
    const ctx = { user: actor }
    const mine = (table: string): { sql: string; args: any[] } => {
      const def = ENTITIES[table]
      if (!def) return { sql: '1=0', args: [] }
      const own = ownRowsClause(def, ctx)
      if (!canViewEntity(def, ctx) && !(table === 'agent_commissions' && own)) return { sql: '1=0', args: [] }
      return own ?? { sql: '1=1', args: [] }
    }
    const shown = <T extends Record<string, any> | null>(table: string, row: T): T =>
      row ? (maskRecs(ENTITIES[table]!, [inAed(table, row)!], ctx)[0] as T) : row

    const myCalls = mine('cold_calls')
    const coldCall = shown(
      'cold_calls',
      q.get<Record<string, any>>(
        `SELECT * FROM cold_calls WHERE upper(permanent_ref) = ? AND deleted_at IS NULL AND ${myCalls.sql} ORDER BY id DESC LIMIT 1`,
        rawRef,
        ...myCalls.args,
      ) ?? null,
    )

    const myLeads = mine('leads')
    const lead = shown(
      'leads',
      q.get<Record<string, any>>(
        `SELECT * FROM leads WHERE (upper(lead_no) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL AND ${myLeads.sql} ORDER BY id DESC LIMIT 1`,
        rawRef,
        rawRef,
        ...myLeads.args,
      ) ?? null,
    )

    const caseLoginRow =
      q.get<Record<string, any>>(
        `SELECT * FROM case_logins WHERE (upper(ref_id) = ? OR upper(permanent_ref) = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
        rawRef,
        rawRef,
      ) ?? null

    let caseLogin: ReturnType<typeof sanitizeCaseLoginForStaff> | null = null
    if (caseLoginRow && canAccessCaseLoginRow(caseLoginRow, actor)) {
      const { docs, notes } = loadCaseLoginChildren(caseLoginRow.id)
      caseLogin = sanitizeCaseLoginForStaff(caseLoginRow, docs, notes)
    }

    const myCases = mine('mortgage_cases')
    const mortgageCase = shown(
      'mortgage_cases',
      q.get<Record<string, any>>(
        `SELECT * FROM mortgage_cases
         WHERE (upper(case_no) = ? OR upper(permanent_ref) = ? ${lead ? 'OR lead_id = ?' : ''})
           AND deleted_at IS NULL AND ${myCases.sql}
         ORDER BY id DESC LIMIT 1`,
        ...(lead ? [rawRef, rawRef, lead.id] : [rawRef, rawRef]),
        ...myCases.args,
      ) ?? null,
    )

    const caseId = mortgageCase?.id ? Number(mortgageCase.id) : null
    const leadId = lead?.id ? Number(lead.id) : null

    const myProposals = mine('mortgage_proposals')
    const proposalRows = q.all<Record<string, any>>(
      `SELECT * FROM mortgage_proposals
       WHERE deleted_at IS NULL AND ${myProposals.sql}
         AND (upper(lead_ref) = ? ${leadId ? 'OR lead_id = ?' : ''} ${caseId ? 'OR mortgage_case_id = ?' : ''})
       ORDER BY id DESC LIMIT 25`,
      ...myProposals.args,
      ...[rawRef, ...(leadId ? [leadId] : []), ...(caseId ? [caseId] : [])],
    )
    const proposals = proposalRows.map(r => shown('mortgage_proposals', r))

    const queryByCaseOrRef = (table: string, hasCaseFk = true) => {
      const own = mine(table)
      try {
        return q.all<Record<string, any>>(
          `SELECT * FROM ${table}
           WHERE deleted_at IS NULL AND ${own.sql}
             AND (upper(permanent_ref) = ? ${hasCaseFk && caseId ? 'OR mortgage_case_id = ?' : ''})
           ORDER BY id DESC LIMIT 25`,
          ...own.args,
          ...(hasCaseFk && caseId ? [rawRef, caseId] : [rawRef]),
        ).map(r => shown(table, r))
      } catch {
        return []
      }
    }

    const bankSubmissions = queryByCaseOrRef('bank_submissions')
    const valuations = queryByCaseOrRef('case_valuations')
    const folRecords = queryByCaseOrRef('fol_records')
    const developerNocs = queryByCaseOrRef('developer_nocs')
    const dldFilings = queryByCaseOrRef('dld_mortgage_filings')
    const managerCheques = queryByCaseOrRef('manager_cheques')
    const commissions = queryByCaseOrRef('agent_commissions')
    const invoices = queryByCaseOrRef('invoices')
    const receipts = queryByCaseOrRef('receipts', false)

    const events: PermanentRefTimelineEvent[] = []
    if (coldCall) {
      events.push({
        at: String(coldCall.created_at || ''),
        module: 'cold_calling',
        title: `Cold Call Origin (${coldCall.list_name || 'Outbound'})`,
        status: String(coldCall.status || ''),
        detail: `${coldCall.full_name || coldCall.contact_name || 'Prospect'} · ${coldCall.phone || ''}`,
      })
    }
    if (lead) {
      events.push({
        at: String(lead.created_at || ''),
        module: 'leads',
        title: `Lead Created (${lead.lead_no})`,
        status: String(lead.status || ''),
        detail: `${lead.company || 'Borrower'} · Source: ${lead.source || 'Direct'}`,
      })
    }
    for (const p of proposals) {
      events.push({
        at: String(p.created_at || ''),
        module: 'proposals',
        title: `3-Bank Proposal (${p.proposal_no})`,
        status: String(p.status || ''),
        detail: `${p.client_name || ''} · Loan AED ${Number(p.loan_amount_aed || 0).toLocaleString('en-US')}`,
      })
    }
    if (caseLogin) {
      events.push({
        at: String(caseLogin.createdAt || ''),
        module: 'case_logins',
        title: `Mortgage Application & Client Portal (${caseLogin.refId})`,
        status: String(caseLogin.pipelineStage || ''),
        detail: `${(caseLogin.mainApplicant as any)?.fullName || 'Client'} · ${caseLogin.documents.length} checklist docs`,
      })
    }
    if (mortgageCase) {
      events.push({
        at: String(mortgageCase.created_at || ''),
        module: 'mortgage_cases',
        title: `12-Step Pipeline Deal (${mortgageCase.case_no})`,
        status: String(mortgageCase.stage || ''),
        detail: `${mortgageCase.client_name || ''} · AED ${Number(mortgageCase.loan_amount_aed || 0).toLocaleString('en-US')}`,
      })
    }
    for (const v of valuations) {
      events.push({
        at: String(v.created_at || ''),
        module: 'valuations',
        title: `Property Valuation (${v.valuation_no})`,
        status: String(v.status || ''),
        detail: String(v.valuation_company || ''),
      })
    }
    for (const f of folRecords) {
      events.push({
        at: String(f.created_at || ''),
        module: 'fol',
        title: `Final Offer Letter (${f.fol_no})`,
        status: String(f.status || ''),
      })
    }
    for (const n of developerNocs) {
      events.push({
        at: String(n.created_at || ''),
        module: 'noc',
        title: `Developer e-NOC (${n.noc_no})`,
        status: String(n.status || ''),
      })
    }
    for (const d of dldFilings) {
      events.push({
        at: String(d.created_at || ''),
        module: 'dld',
        title: `DLD Filing (${d.filing_no})`,
        status: String(d.status || ''),
        detail: String(d.filing_type || ''),
      })
    }
    for (const c of commissions) {
      events.push({
        at: String(c.created_at || ''),
        module: 'commissions',
        title: `DSA Commission (${c.commission_no})`,
        status: String(c.status || ''),
      })
    }
    for (const inv of invoices) {
      events.push({
        at: String(inv.created_at || ''),
        module: 'invoices',
        title: `Invoice (${inv.invoice_no})`,
        status: String(inv.status || ''),
      })
    }

    events.sort((a, b) => a.at.localeCompare(b.at))

    const found = Boolean(
      coldCall ||
        lead ||
        caseLogin ||
        mortgageCase ||
        proposals.length ||
        bankSubmissions.length ||
        valuations.length ||
        folRecords.length ||
        developerNocs.length ||
        dldFilings.length ||
        managerCheques.length ||
        commissions.length ||
        invoices.length ||
        receipts.length,
    )

    return {
      ok: true,
      permanentRef: rawRef,
      found,
      coldCall,
      lead,
      proposals,
      caseLogin,
      mortgageCase,
      bankSubmissions,
      valuations,
      folRecords,
      developerNocs,
      dldFilings,
      managerCheques,
      commissions,
      invoices,
      receipts,
      events,
    }
  })
}
