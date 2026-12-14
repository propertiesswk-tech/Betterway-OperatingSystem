import crypto from 'node:crypto';
import type { SessionUser, StageCode } from '@/lib/domain/types';
import { PIPELINE_STAGES } from '@/lib/domain/workflow';
import { dummyVerifyPassword, hashPassword, verifyPassword } from '@/lib/auth/password';
import { clampString, parseFiniteNumber } from '@/lib/security/guards';
import { listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { listWebsiteFormSubmissions } from '@/lib/cms/website-forms';
import { listPartnerReferralCases } from '@/lib/case-logins/store';

/**
 * Referral partners (real-estate agents and agencies). They apply on the website, staff approve them in the OS,
 * and once approved they sign in to see the clients they referred: first name, case stage and their payout status only.
 */
export type PartnerStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type PayoutStatus = 'pending' | 'approved' | 'paid';

export interface PartnerPayout {
  id: string;
  caseRefId: string;
  clientFirstName: string;
  amountAed: number;
  status: PayoutStatus;
  note?: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  recordedBy: string;
}

export interface PartnerAccount {
  id: string;
  code: string;
  status: PartnerStatus;
  agencyName: string;
  contactName: string;
  email: string;
  phone: string;
  reraOrn: string;
  reraBrn: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  lastLoginAt?: string;
  payouts: PartnerPayout[];
}

/** Partner record without the password hash, for staff screens and the partner's own profile. */
export type PartnerPublic = Omit<PartnerAccount, 'passwordHash'>;

export interface PartnerReferralView {
  ref: string;
  clientFirstName: string;
  stage: string;
  stageOrder: number;
  submittedAt: string;
  updatedAt: string;
}

const PREFIX = 'partner_account:';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+\d][\d\s\-()]{6,26}$/;

export function toPublic(p: PartnerAccount): PartnerPublic {
  const { passwordHash: _passwordHash, ...rest } = p;
  return rest;
}

function newCode(existing: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 50; i++) {
    const bytes = crypto.randomBytes(5);
    const code = `BWP-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;
    if (!existing.has(code)) return code;
  }
  return `BWP-${Date.now().toString(36).toUpperCase()}`;
}

export async function listPartners(): Promise<PartnerAccount[]> {
  const map = await listSettings<PartnerAccount>(PREFIX);
  return Object.values(map)
    .filter((p): p is PartnerAccount => Boolean(p && p.id && p.code))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getPartner(id: string): Promise<PartnerAccount | null> {
  const safe = String(id || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!safe) return null;
  return readSetting<PartnerAccount | null>(`${PREFIX}${safe}`, null);
}

async function savePartner(p: PartnerAccount, by: string): Promise<void> {
  await writeSetting(`${PREFIX}${p.id}`, p, by);
}

async function registerPartnerUnlocked(input: Record<string, unknown>): Promise<PartnerAccount> {
  const contactName = clampString(input.contactName, 120);
  const agencyName = clampString(input.agencyName, 140);
  const email = clampString(input.email, 160).toLowerCase();
  const phone = clampString(input.phone, 40);
  const reraOrn = clampString(input.reraOrn, 40).replace(/[^\w-]/g, '');
  const reraBrn = clampString(input.reraBrn, 40).replace(/[^\w-]/g, '');
  const password = typeof input.password === 'string' ? input.password : '';
  if (contactName.length < 2) throw new Error('BAD_REQUEST: Your full name is required.');
  if (agencyName.length < 2) throw new Error('BAD_REQUEST: Your agency name is required.');
  if (!EMAIL_RE.test(email)) throw new Error('BAD_REQUEST: A valid email address is required.');
  if (!PHONE_RE.test(phone)) throw new Error('BAD_REQUEST: A valid phone number is required.');
  if (!reraBrn) throw new Error('BAD_REQUEST: Your RERA BRN is required.');
  if (password.length < 8 || password.length > 128) throw new Error('BAD_REQUEST: Choose a password of at least 8 characters.');
  if (input.agreement !== true) throw new Error('BAD_REQUEST: Please accept the introducer terms.');

  return withSharedLock('partner_register', async () => {
    const all = await listPartners();
    if (all.some((p) => p.email === email)) {
      throw new Error('CONFLICT: An account with this email already exists. Sign in, or contact us if it is awaiting approval.');
    }
    const now = new Date().toISOString();
    const partner: PartnerAccount = {
      id: `ptn-${crypto.randomUUID().slice(0, 12)}`,
      code: newCode(new Set(all.map((p) => p.code))),
      status: 'pending',
      agencyName,
      contactName,
      email,
      phone,
      reraOrn,
      reraBrn,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
      payouts: [],
    };
    await savePartner(partner, 'partner-register');
    return partner;
  });
}

export async function signInPartner(emailRaw: unknown, passwordRaw: unknown): Promise<PartnerAccount> {
  const email = clampString(emailRaw, 160).toLowerCase();
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';
  if (!email || !password) throw new Error('BAD_REQUEST: Email and password are required.');
  const partner = (await listPartners()).find((p) => p.email === email);
  if (!partner) {
    dummyVerifyPassword(password);
    throw new Error('UNAUTHORIZED: Wrong email or password.');
  }
  if (!verifyPassword(password, partner.passwordHash)) throw new Error('UNAUTHORIZED: Wrong email or password.');
  if (partner.status === 'pending') throw new Error('PENDING_APPROVAL: Your account is waiting for approval. We will email you once it is active.');
  if (partner.status !== 'approved') throw new Error('FORBIDDEN: This partner account is not active. Please contact us.');
  return withSharedLock('partners', async () => {
    const fresh = await getPartner(partner.id);
    if (!fresh) throw new Error('UNAUTHORIZED: Wrong email or password.');
    if (fresh.status === 'pending') {
      throw new Error('PENDING_APPROVAL: Your account is waiting for approval. We will email you once it is active.');
    }
    if (fresh.status !== 'approved') {
      throw new Error('FORBIDDEN: This partner account is not active. Please contact us.');
    }
    const updated = { ...fresh, lastLoginAt: new Date().toISOString() };
    await savePartner(updated, `partner:${fresh.code}`);
    return updated;
  });
}

export function canManagePartners(user: SessionUser): boolean {
  return user.role === 'OWNER' || user.role === 'TEAM_MANAGER' || user.role === 'OPERATIONS_MANAGER' || user.role === 'OFFICE_ADMIN';
}

export function canManagePayouts(user: SessionUser): boolean {
  return user.role === 'OWNER' || user.role === 'OFFICE_ADMIN';
}

async function decidePartnerUnlocked(
  actor: SessionUser,
  id: string,
  action: 'approve' | 'reject' | 'suspend' | 'reactivate',
  note?: string,
): Promise<PartnerAccount> {
  if (!canManagePartners(actor)) throw new Error('FORBIDDEN: You cannot approve partners.');
  return withSharedLock(`partner_${id.replace(/[^\w-]/g, '').slice(0, 48)}`, async () => {
    const p = await getPartner(id);
    if (!p) throw new Error('NOT_FOUND: Partner not found.');
    const status: PartnerStatus =
      action === 'approve' || action === 'reactivate' ? 'approved' : action === 'reject' ? 'rejected' : 'suspended';
    const now = new Date().toISOString();
    const updated: PartnerAccount = {
      ...p,
      status,
      updatedAt: now,
      decidedBy: actor.name,
      decidedAt: now,
      decisionNote: clampString(note ?? '', 400) || undefined,
    };
    await savePartner(updated, actor.id);
    return updated;
  });
}

async function recordPartnerPayoutUnlocked(
  actor: SessionUser,
  partnerId: string,
  input: { payoutId?: string; caseRefId?: string; amountAed?: unknown; status?: PayoutStatus; note?: string },
): Promise<PartnerAccount> {
  if (!canManagePayouts(actor)) throw new Error('FORBIDDEN: Only owners and the office admin can record payouts.');
  const requestedStatus: PayoutStatus = input.status === 'approved' || input.status === 'paid' ? input.status : 'pending';
  if ((requestedStatus === 'approved' || requestedStatus === 'paid') && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: Only Owners can approve or mark partner payouts as paid.');
  }
  return withSharedLock(`partner_${partnerId.replace(/[^\w-]/g, '').slice(0, 48)}`, async () => {
    const p = await getPartner(partnerId);
    if (!p) throw new Error('NOT_FOUND: Partner not found.');
    const now = new Date().toISOString();
    let status: PayoutStatus = requestedStatus;
    let payouts = [...(p.payouts ?? [])];
    if (input.payoutId) {
      const idx = payouts.findIndex((x) => x.id === input.payoutId);
      if (idx < 0) throw new Error('NOT_FOUND: Payout not found.');
      // A note-only edit (no status sent) must keep the current status instead of resetting it to Pending.
      if (!input.status) status = payouts[idx].status;
      payouts[idx] = {
        ...payouts[idx],
        status,
        note: input.note !== undefined ? clampString(input.note, 300) || undefined : payouts[idx].note,
        updatedAt: now,
        paidAt: status === 'paid' ? payouts[idx].paidAt ?? now : undefined,
        recordedBy: actor.name,
      };
    } else {
      const caseRefId = clampString(input.caseRefId, 40).toUpperCase();
      const cases = await listPartnerReferralCases(p.code);
      const match = cases.find((c) => c.refId.toUpperCase() === caseRefId);
      if (!match) throw new Error('BAD_REQUEST: That case reference is not one of this partner’s referrals.');
      const amountAed = parseFiniteNumber(input.amountAed, { fallback: 0, min: 0, max: 10_000_000 });
      if (!amountAed) throw new Error('BAD_REQUEST: Enter the payout amount.');
      payouts = [
        {
          id: `pay-${crypto.randomUUID().slice(0, 10)}`,
          caseRefId: match.refId,
          clientFirstName: match.clientFirstName,
          amountAed,
          status,
          note: clampString(input.note ?? '', 300) || undefined,
          createdAt: now,
          updatedAt: now,
          paidAt: status === 'paid' ? now : undefined,
          recordedBy: actor.name,
        },
        ...payouts,
      ];
    }
    const updated = { ...p, payouts, updatedAt: now };
    await savePartner(updated, actor.id);
    return updated;
  });
}

const STAGE_BY_CODE = new Map(PIPELINE_STAGES.map((s) => [s.code, s]));

/** Client-facing stage names for partners: plain words, no internal desk details. */
export function partnerStageLabel(code: StageCode): string {
  return STAGE_BY_CODE.get(code)?.label ?? 'In progress';
}

/** Everything a signed-in partner sees: their referrals (first name, stage, dates) and their own payouts. */
export async function partnerDashboard(partner: PartnerAccount): Promise<{
  partner: PartnerPublic;
  referrals: PartnerReferralView[];
}> {
  const cases = await listPartnerReferralCases(partner.code);
  const caseLeadIds = new Set(cases.map((c) => c.sourceLeadId).filter(Boolean));
  const caseRefs = new Set(cases.map((c) => c.refId));
  const forms = await listWebsiteFormSubmissions(1000).catch(() => []);
  const enquiries = forms
    .filter((f) => (f.partnerRef || '').toUpperCase() === partner.code)
    .filter((f) => !(f.leadId && caseLeadIds.has(f.leadId)) && !caseRefs.has(f.referenceCode));

  const referrals: PartnerReferralView[] = [
    ...cases.map((c) => ({
      ref: c.refId,
      clientFirstName: c.clientFirstName,
      stage: partnerStageLabel(c.pipelineStage),
      stageOrder: STAGE_BY_CODE.get(c.pipelineStage)?.order ?? 1,
      submittedAt: c.createdAt,
      updatedAt: c.updatedAt,
    })),
    ...enquiries.map((f) => ({
      ref: f.referenceCode,
      clientFirstName: String(f.contactName || '').trim().split(/\s+/)[0] || 'Client',
      stage: 'Enquiry received',
      stageOrder: 1,
      submittedAt: f.receivedAt,
      updatedAt: f.syncedAt,
    })),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { partner: toPublic(partner), referrals };
}

/** Serialised across server instances: see withSharedLock. */
export function registerPartner(...args: Parameters<typeof registerPartnerUnlocked>): ReturnType<typeof registerPartnerUnlocked> {
  return withSharedLock('partners', () => registerPartnerUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function decidePartner(...args: Parameters<typeof decidePartnerUnlocked>): ReturnType<typeof decidePartnerUnlocked> {
  return withSharedLock('partners', () => decidePartnerUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function recordPartnerPayout(...args: Parameters<typeof recordPartnerPayoutUnlocked>): ReturnType<typeof recordPartnerPayoutUnlocked> {
  return withSharedLock('partners', () => recordPartnerPayoutUnlocked(...args));
}
