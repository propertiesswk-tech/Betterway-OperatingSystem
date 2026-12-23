/**
 * Betterway Mortgage Broker L.L.C — Official Staff Governance, Dual-Owner Quorum & RBAC Policy
 *
 * Canonical 9-Seat Roster across 7 Distinct Roles (@betterwaymortgages.ae):
 * - Tier 1 — Dual Co-Owners (OWNER — Full control, 2-of-2 sign-off on deletions & payouts):
 *   1. Co-Owner — Managing Partner (warda@betterwaymortgages.ae, BW-001)
 *   2. Co-Owner — Founder (shabib@betterwaymortgages.ae, BW-002)
 * - Tier 2 — Office & System Administration (OFFICE_ADMIN):
 *   3. Office Administrator (admin@betterwaymortgages.ae, BW-000)
 * - Tier 3 — Management & Specialists:
 *   4. Sales Team Manager (manager@betterwaymortgages.ae, BW-003, TEAM_MANAGER)
 *   5. Operations Manager (operations@betterwaymortgages.ae, BW-004, OPERATIONS_MANAGER)
 *   6. HR & Licensing Manager (hr@betterwaymortgages.ae, BW-005, HR_MANAGER)
 *   7. Marketing & IT Lead (marketing@betterwaymortgages.ae, BW-006, IT_MARKETING)
 * - Tier 4 — Mortgage Advisors (ADVISOR):
 *   8. Senior Mortgage Advisor 1 (advisor1@betterwaymortgages.ae, BW-007)
 *   9. Senior Mortgage Advisor 2 (advisor2@betterwaymortgages.ae, BW-008)
 *
 * Every seat's display name, email, role, title, phone, and password is 100% editable
 * by Owners in the Owner Dashboard.
 */

export const BW_CORPORATE_DOMAIN = 'betterwaymortgages.ae'

export type BwRole =
  | 'OWNER'
  | 'OFFICE_ADMIN'
  | 'TEAM_MANAGER'
  | 'OPERATIONS_MANAGER'
  | 'HR_MANAGER'
  | 'IT_MARKETING'
  | 'ADVISOR'

export const BW_ALL_ROLES: readonly BwRole[] = [
  'OWNER',
  'OFFICE_ADMIN',
  'TEAM_MANAGER',
  'OPERATIONS_MANAGER',
  'HR_MANAGER',
  'IT_MARKETING',
  'ADVISOR',
] as const

export type CaseLoginScope =
  | 'OWNER_ALL_COMPANY'
  | 'OPERATIONS_TEAM_DESK'
  | 'TEAM_MANAGER_DESK'
  | 'CREATOR_ONLY'

export interface BwStaffAccount {
  readonly id: string
  readonly empCode: string
  readonly slug: string
  readonly name: string
  readonly nameAr: string
  readonly email: string
  readonly phone: string
  readonly whatsapp: string
  readonly linkedin?: string
  readonly role: BwRole
  readonly tier: 'Owner' | 'Management' | 'Specialist' | 'Administration'
  readonly designation: string
  readonly department: string
  readonly category: 'Leadership' | 'Advisory' | 'Operations' | 'Growth & People' | 'Administration'
  readonly avatarUrl: string | null
  readonly portraitUrl: string | null
  readonly mainPortraitUrl: string | null
  readonly initials: string
  readonly bio: string
  readonly specialties: readonly string[]
  readonly executiveTitle: string | null
  readonly privacyLaneTitle: string | null
}

export const BW_STAFF_ACCOUNTS: readonly BwStaffAccount[] = [
  {
    id: 'USR-01',
    empCode: 'BW-001',
    slug: 'managing-partner',
    name: 'Co-Owner — Managing Partner',
    nameAr: 'الشريك الإداري',
    email: 'warda@betterwaymortgages.ae',
    phone: '+971585857900',
    whatsapp: '971585857900',
    role: 'OWNER',
    tier: 'Owner',
    designation: 'Co-Owner — Managing Partner',
    department: 'Management & Ownership',
    category: 'Leadership',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'MP',
    bio: 'Managing Partner at Betterway Mortgage Broker L.L.C in Dubai, championing transparent, CBUAE-aligned borrower disclosures, multi-lender neutrality across 24 UAE banks, and disciplined one-on-one client advocacy.',
    specialties: ['Executive Strategy & Governance', 'CBUAE Compliance & Standards', 'Institutional Bank Partnerships'],
    executiveTitle: 'Executive Suite — Managing Partner',
    privacyLaneTitle: 'Managing Partner — Privacy Fast Track',
  },
  {
    id: 'USR-02',
    empCode: 'BW-002',
    slug: 'founder',
    name: 'Co-Owner — Founder',
    nameAr: 'المؤسس الشريك',
    email: 'shabib@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'OWNER',
    tier: 'Owner',
    designation: 'Co-Owner — Founder',
    department: 'Management & Ownership',
    category: 'Leadership',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'CF',
    bio: 'Co-Owner & Founder with deep UAE institutional banking and private-client real estate structuring experience across residential, commercial, and portfolio acquisitions.',
    specialties: ['Institutional Banking & Credit', 'HNWI UAE Real Estate Advisory', 'Private Client & Portfolio Structuring'],
    executiveTitle: 'Executive Suite — Founder',
    privacyLaneTitle: 'Founder — Privacy Fast Track',
  },
  {
    id: 'USR-00',
    empCode: 'BW-000',
    slug: 'office-admin',
    name: 'Office Administrator',
    nameAr: 'إدارة المكتب',
    email: 'admin@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'OFFICE_ADMIN',
    tier: 'Administration',
    designation: 'Office Administrator',
    department: 'Operations',
    category: 'Administration',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'OA',
    bio: 'Manages daily office coordination, reception QR attendance, standard accounting entries, and Master Log proposals subject to Owner approval.',
    specialties: ['Master Log Proposals', 'Office Operations', 'Standard Accounting & Reception'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-03',
    empCode: 'BW-003',
    slug: 'sales-team-manager',
    name: 'Sales Team Manager',
    nameAr: 'مدير فريق المبيعات',
    email: 'manager@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'TEAM_MANAGER',
    tier: 'Management',
    designation: 'Sales Team Manager',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'TM',
    bio: 'Leads the Dubai mortgage advisory desk, guiding UAE residents, investors, and business owners through lender policy comparison, stressed DBR planning, and structured pre-approval preparation.',
    specialties: ['Residential & Villa Structuring', 'Multi-Bank Offer Comparison', 'Self-Employed & Non-Resident Cases'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-04',
    empCode: 'BW-004',
    slug: 'operations-manager',
    name: 'Operations Manager',
    nameAr: 'مدير العمليات',
    email: 'operations@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'OPERATIONS_MANAGER',
    tier: 'Management',
    designation: 'Operations Manager',
    department: 'Operations',
    category: 'Operations',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'OM',
    bio: 'Oversees end-to-end mortgage operations across bank valuation panels, developer NOC portals, Final Offer Letter verification, and Dubai Land Department Trustee transfer milestones.',
    specialties: ['Operations & SLA Governance', 'Bank Valuation & FOL Coordination', 'DLD Trustee Transfer Execution'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-05',
    empCode: 'BW-005',
    slug: 'hr-manager',
    name: 'HR & Licensing Manager',
    nameAr: 'مدير الموارد البشرية والترخيص',
    email: 'hr@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'HR_MANAGER',
    tier: 'Specialist',
    designation: 'HR & Licensing Manager',
    department: 'HR',
    category: 'Growth & People',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'HR',
    bio: 'Leads human resources, advisor onboarding, UAE MOHRE compliance, and team excellence standards across Betterway Mortgage Broker L.L.C in Dubai.',
    specialties: ['People Operations & Onboarding', 'UAE MOHRE & WPS Governance', 'Team Standards & Training'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-06',
    empCode: 'BW-006',
    slug: 'marketing-it-lead',
    name: 'Marketing & IT Lead',
    nameAr: 'قائد التسويق وتقنية المعلومات',
    email: 'marketing@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'IT_MARKETING',
    tier: 'Specialist',
    designation: 'Marketing & IT Lead',
    department: 'Digital Marketing',
    category: 'Growth & People',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'IT',
    bio: "Leads Betterway's IT architecture, Betterway OS digital ecosystem, multilingual web growth, and data-driven marketing connecting UAE property buyers to our advisors.",
    specialties: ['IT & Platform Engineering', 'Digital Growth & SEO/AEO', 'Campaign & Portal Architecture'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-07',
    empCode: 'BW-007',
    slug: 'senior-advisor-1',
    name: 'Senior Mortgage Advisor 1',
    nameAr: 'مستشار رهن عقاري أول 1',
    email: 'advisor1@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'ADVISOR',
    tier: 'Specialist',
    designation: 'Senior Mortgage Advisor',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'A1',
    bio: 'Advises homebuyers and existing UAE borrowers 1-on-1 on fixed-to-revert rate structures, buyout refinancing break-even analysis, and upfront Dubai Land Department closing budgets.',
    specialties: ['First-Home Resident Mortgages', 'Buyout & Refinance Modelling', 'Islamic & Conventional Comparison'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-08',
    empCode: 'BW-008',
    slug: 'senior-advisor-2',
    name: 'Senior Mortgage Advisor 2',
    nameAr: 'مستشار رهن عقاري أول 2',
    email: 'advisor2@betterwaymortgages.ae',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'ADVISOR',
    tier: 'Specialist',
    designation: 'Senior Mortgage Advisor',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'A2',
    bio: 'Guides prospective buyers 1-on-1 through initial eligibility discovery, CBUAE DBR checks, and tailored lender checklists so every client moves smoothly toward written approval.',
    specialties: ['Initial DBR & LTV Discovery', 'Document Readiness Checklists', '1-on-1 Buyer Education'],
    executiveTitle: null,
    privacyLaneTitle: null,
  },
] as const

export const BW_OWNERS: readonly BwStaffAccount[] = BW_STAFF_ACCOUNTS.filter(a => a.role === 'OWNER')

export const BW_OWNER_EMAILS: ReadonlySet<string> = new Set(
  BW_OWNERS.map(o => o.email.toLowerCase()),
)

export const OWNER_EMAILS: ReadonlySet<string> = BW_OWNER_EMAILS

/**
 * Backwards-compatible mapping from legacy `.com` emails to canonical `@betterwaymortgages.ae` seats
 * so existing Cloud SQL / SQLite deployments migrate cleanly with zero lockout.
 */
export const LEGACY_BW_EMAIL_MAP: Readonly<Record<string, string>> = {
  'warda@betterwaymortgages.com': 'warda@betterwaymortgages.ae',
  'shabib@betterwaymortgages.com': 'shabib@betterwaymortgages.ae',
  'admin@betterwaymortgages.com': 'admin@betterwaymortgages.ae',
  'manager@betterwaymortgages.com': 'manager@betterwaymortgages.ae',
  'operations@betterwaymortgages.com': 'operations@betterwaymortgages.ae',
  'hr@betterwaymortgages.com': 'hr@betterwaymortgages.ae',
  'marketing@betterwaymortgages.com': 'marketing@betterwaymortgages.ae',
  'advisor1@betterwaymortgages.com': 'advisor1@betterwaymortgages.ae',
  'advisor2@betterwaymortgages.com': 'advisor2@betterwaymortgages.ae',
}

/**
 * Normalizes a Betterway email address (trim + lowercase) and maps known legacy
 * `.com` corporate seats to their canonical `@betterwaymortgages.ae` address.
 */
export function normalizeBwEmail(email: string | null | undefined): string {
  const clean = String(email || '').trim().toLowerCase()
  if (!clean) return ''
  return LEGACY_BW_EMAIL_MAP[clean] ?? clean
}

export const DOCUMENT_TEMPLATE_ROLES: ReadonlySet<string> = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'])
export const EMPLOYEE_RECORD_ROLES: ReadonlySet<string> = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'])

export interface BwAccessUser {
  id?: string | number | null
  empCode?: string | null
  emp_code?: string | null
  emp_no?: string | null
  email?: string | null
  name?: string | null
  role?: string | null
  bw_role?: string | null
  role_name?: string | null
  isOwner?: boolean | null
  active?: boolean | number | null
  dbVerified?: boolean | null
  party_id?: number | null
  permissions?: '*' | Record<string, string[]> | null
}

export function hardcodedBwAccountFor(email: string | null | undefined): BwStaffAccount | undefined {
  const clean = normalizeBwEmail(email)
  if (!clean) return undefined
  return BW_STAFF_ACCOUNTS.find(a => a.email.toLowerCase() === clean)
}

export function parseBwRoleString(raw: string | null | undefined): BwRole | null {
  const s = String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (!s) return null
  if (s === 'OWNER') return 'OWNER'
  if (s === 'OFFICE_ADMIN' || s === 'ADMIN') return 'OFFICE_ADMIN'
  if (s === 'TEAM_MANAGER') return 'TEAM_MANAGER'
  if (s === 'OPERATIONS_MANAGER' || s === 'MANAGER') return 'OPERATIONS_MANAGER'
  if (s === 'HR_MANAGER' || s === 'HR') return 'HR_MANAGER'
  if (s === 'IT_MARKETING') return 'IT_MARKETING'
  if (s === 'ADVISOR' || s === 'STAFF') return 'ADVISOR'
  return null
}

/**
 * Resolves the authoritative role for a user.
 * - Always fails closed when user is missing, is a client portal user, or has an empty/missing email.
 * - When `dbVerified === true` (loaded from an active DB `users JOIN roles` row with a non-empty email),
 *   respects the live DB user's assigned role so Owner Dashboard edits take effect immediately.
 * - For unverified/stateless objects, seeded seats are locked to their canonical role and arbitrary
 *   unverified OWNER claims fail closed (`null`).
 */
export function resolveBwRole(user: BwAccessUser | null | undefined): BwRole | null {
  if (!user || user.party_id) return null
  const email = normalizeBwEmail(user.email)
  if (!email) return null

  const parsed = parseBwRoleString(user.bw_role || user.role_name || user.role)

  if (user.dbVerified === true && user.active !== false && user.active !== 0) {
    if (parsed) return parsed
  }

  const fixed = hardcodedBwAccountFor(email)
  if (fixed) return fixed.role

  if (parsed === 'OWNER') return null
  return parsed
}

/**
 * True strictly for verified active Co-Owners.
 * Always fails closed when email is empty/missing or user is a client portal account.
 */
/** Who may read how the system is built and set up: the Owners and the IT role. */
export function seesSystemDetails(user: BwAccessUser | null | undefined): boolean {
  return Boolean(user) && !user!.party_id && (isOwnerBwUser(user) || resolveBwRole(user) === 'IT_MARKETING')
}

export function isOwnerBwUser(user: BwAccessUser | null | undefined): boolean {
  if (!user || user.party_id) return false
  const email = normalizeBwEmail(user.email)
  if (!email) return false
  if (user.dbVerified === true && user.active !== false && user.active !== 0) {
    return resolveBwRole(user) === 'OWNER'
  }
  return BW_OWNER_EMAILS.has(email) && resolveBwRole(user) === 'OWNER'
}

/** Administration & Governance (Owner Home oversight, Settings, Roles, Standard Accounts, Delete Requests). */
export function canAccessAdminLogic(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Advisor's Day: every department calls numbers and takes leads forward, so every staff member has one. */
export function canUseAdvisorDesk(user: BwAccessUser | null | undefined): boolean {
  return resolveBwRole(user) !== null
}

/**
 * Leads and calling numbers: advisors and the marketing and IT team see what they added or were given. The Owners, the
 * office admin and HR give them out and the managers follow them, so they see all.
 */
export function ownLeadsOnly(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'ADVISOR' || role === 'IT_MARKETING'
}

/** Mortgage cases, proposals and bank work: HR too sees only the cases they opened or were given. */
export function ownCasesOnly(user: BwAccessUser | null | undefined): boolean {
  return ownLeadsOnly(user) || resolveBwRole(user) === 'HR_MANAGER'
}

/** Confidential Client / Lead Vault privileged access (unmasked PII & sharing control). */
export function canAccessClientVault(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Office Reception QR terminal / rotating check-in QR screen operation. */
export function canPrintReceptionQr(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN' || role === 'HR_MANAGER'
}

/** Leadership Field Visits Live GPS Map across all staff. */
export function canAccessFieldLiveMap(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return (
    role === 'OWNER' ||
    role === 'OFFICE_ADMIN' ||
    role === 'TEAM_MANAGER' ||
    role === 'OPERATIONS_MANAGER'
  )
}

/** Master Log (22 CORE registries — Owners write directly, Office Admin submits proposals). */
export function canAccessMasterLog(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Letters, Templates & corporate letterhead documents. */
export function canAccessDocumentTemplates(user: BwAccessUser | null | undefined): boolean {
  return DOCUMENT_TEMPLATE_ROLES.has(resolveBwRole(user) ?? '')
}

/** Direct application of Corporate Seal & Owner Signature without prior approval. */
export function canUseCompanySealDirectly(user: BwAccessUser | null | undefined): boolean {
  return isOwnerBwUser(user)
}

/** Roles eligible to request Owner sign-off for Corporate Seal attachment. */
export function canRequestCompanySeal(user: BwAccessUser | null | undefined): boolean {
  return canAccessDocumentTemplates(user)
}

/** Sensitive HR employee dossier & payroll visibility. */
export function canViewEmployeeRecords(user: BwAccessUser | null | undefined): boolean {
  return EMPLOYEE_RECORD_ROLES.has(resolveBwRole(user) ?? '')
}

/** Custody & Access/Usage controls for employee records. */
export function canOpenEmployeeRecords(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Locked non-overridable row visibility scope for Mortgage Applications. */
export function getCaseLoginScope(user: BwAccessUser | null | undefined): CaseLoginScope {
  const role = resolveBwRole(user)
  if (role === 'OWNER') return 'OWNER_ALL_COMPANY'
  // Office Admin sees every case like the operations desk; Owner-only scope stays with Owners.
  if (role === 'OPERATIONS_MANAGER' || role === 'OFFICE_ADMIN') return 'OPERATIONS_TEAM_DESK'
  if (role === 'TEAM_MANAGER') return 'TEAM_MANAGER_DESK'
  return 'CREATOR_ONLY'
}

/** Name of the Owners' page. Empty for everyone else, who cannot open it. */
export function getOwnerSuiteTitle(user: BwAccessUser | null | undefined): string {
  return isOwnerBwUser(user) ? 'Company Overview' : ''
}

/**
 * Job seniority for giving out work, higher is more senior. Follows the tiers at the top of this file:
 * Co-Owners, then Office Administration, then the managers and the Marketing & IT lead, then advisors.
 */
export const BW_ROLE_SENIORITY: Readonly<Record<BwRole, number>> = {
  OWNER: 4,
  OFFICE_ADMIN: 3,
  TEAM_MANAGER: 2,
  OPERATIONS_MANAGER: 2,
  HR_MANAGER: 2,
  IT_MARKETING: 2,
  ADVISOR: 1,
}

/**
 * Whether a person in role `from` may give a task to a person in role `to`.
 * Nobody gives a task to a Co-Owner, and nobody gives a task to a more senior role;
 * colleagues at the same level and juniors are fine. A task for yourself is always fine (the caller checks that).
 * Unknown roles fail closed.
 */
export function canAssignTaskByRole(from: BwRole | null | undefined, to: BwRole | null | undefined): boolean {
  if (!from || !to) return false
  if (to === 'OWNER') return false
  return BW_ROLE_SENIORITY[from] >= BW_ROLE_SENIORITY[to]
}

export function isExemptFromOperationalTracking(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

const ALL_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export']

export const BW_ROLE_PERMISSIONS: Record<BwRole, '*' | Record<string, string[]>> = {
  OWNER: '*',
  // Office Admin runs the whole office: every module except Owner-only governance (guarded by isOwnerBwUser / ownerLocked).
  OFFICE_ADMIN: {
    dashboard: ALL_ACTIONS,
    crm: ALL_ACTIONS,
    mortgage: ALL_ACTIONS,
    proposals: ALL_ACTIONS,
    cases: ALL_ACTIONS,
    disbursal: ALL_ACTIONS,
    documents: ALL_ACTIONS,
    finance: ALL_ACTIONS,
    hr: ALL_ACTIONS,
    reports: ALL_ACTIONS,
    website: ALL_ACTIONS,
    campaigns: ALL_ACTIONS,
    masters: ALL_ACTIONS,
    compliance: ALL_ACTIONS,
    ai: ALL_ACTIONS,
    admin: ALL_ACTIONS,
  },
  TEAM_MANAGER: {
    dashboard: ['view', 'export'],
    crm: ['view', 'create', 'edit', 'export'],
    mortgage: ALL_ACTIONS,
    proposals: ALL_ACTIONS,
    cases: ['view', 'create', 'edit', 'export'],
    reports: ['view', 'export'],
    masters: ['view'],
    ai: ['view', 'create'],
  },
  OPERATIONS_MANAGER: {
    dashboard: ['view', 'export'],
    crm: ['view', 'create', 'edit'],
    mortgage: ALL_ACTIONS,
    proposals: ['view', 'create', 'edit', 'export'],
    cases: ALL_ACTIONS,
    disbursal: ALL_ACTIONS,
    hr: ['view'],
    reports: ['view', 'export'],
    masters: ['view'],
    ai: ['view', 'create'],
  },
  HR_MANAGER: {
    dashboard: ['view'],
    crm: ['view', 'create', 'edit'],
    mortgage: ['view', 'create', 'edit'],
    proposals: ['view', 'create', 'edit', 'export'],
    cases: ['view', 'create', 'edit'],
    hr: ALL_ACTIONS,
    documents: ['view', 'create', 'edit', 'export'],
    masters: ['view'],
    reports: ['view', 'export'],
    ai: ['view', 'create'],
  },
  IT_MARKETING: {
    dashboard: ['view'],
    crm: ['view', 'create', 'edit'],
    mortgage: ['view', 'create', 'edit'],
    proposals: ['view', 'create', 'edit', 'export'],
    cases: ['view', 'create', 'edit'],
    website: ALL_ACTIONS,
    campaigns: ALL_ACTIONS,
    masters: ['view'],
    ai: ['view', 'create'],
  },
  ADVISOR: {
    dashboard: ['view'],
    crm: ['view', 'create', 'edit'],
    mortgage: ['view', 'create', 'edit'],
    proposals: ['view', 'create', 'edit', 'export'],
    cases: ['view', 'create', 'edit'],
    hr: ['view', 'create'],
    masters: ['view'],
    ai: ['view', 'create'],
  },
}
