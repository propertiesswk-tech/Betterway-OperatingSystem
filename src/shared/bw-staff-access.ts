/**
 * Betterway Mortgage Broker L.L.C — Official Staff Governance, Dual-Owner Quorum & RBAC Policy
 *
 * Canonical 9-Staff Roster across 7 Distinct Roles:
 * - Tier 1 — Dual Supreme Owners (OWNER — Full control, 2-of-2 sign-off on deletions & payouts):
 *   1. Warda Kapadia (warda@betterwaymortgages.com, BW-001, Founder & Managing Director — "Warda's Place")
 *   2. Shabib Siraj (shabib@betterwaymortgages.com, BW-002, Executive Director — "Shabib's Corner")
 * - Tier 2 — Office & System Administration (OFFICE_ADMIN):
 *   3. Office Admin (admin@betterwaymortgages.com, BW-000 — under Owner oversight, Master Log proposals, Vault)
 * - Tier 3 — Management & Specialists:
 *   4. Daniel Xavier (daniel@betterwaymortgages.com, BW-003, TEAM_MANAGER — Advisory desk & online applications)
 *   5. Elton Frank (elton@betterwaymortgages.com, BW-004, OPERATIONS_MANAGER — Coordination & bank login desk)
 *   6. Rahaba Azeez (rahaba@betterwaymortgages.com, BW-005, HR_MANAGER — HR, visas, attendance & WPS payroll)
 *   7. Muhammad Nusrik (nusrik@betterwaymortgages.com, BW-006, IT_MARKETING — Website Studio & growth)
 * - Tier 4 — Mortgage Advisors (ADVISOR):
 *   8. Asif Khan (asif@betterwaymortgages.com, BW-007, ADVISOR — Creator-scoped Case Logins)
 *   9. Reshma Rajan (reshma@betterwaymortgages.com, BW-008, ADVISOR — Creator-scoped Case Logins)
 */

export type BwRole =
  | 'OWNER'
  | 'OFFICE_ADMIN'
  | 'TEAM_MANAGER'
  | 'OPERATIONS_MANAGER'
  | 'HR_MANAGER'
  | 'IT_MARKETING'
  | 'ADVISOR'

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
  readonly monthlyTargetAed: number
  readonly basicSalaryAed: number
  readonly executiveTitle: string | null
  readonly privacyLaneTitle: string | null
}

export const BW_STAFF_ACCOUNTS: readonly BwStaffAccount[] = [
  {
    id: 'USR-01',
    empCode: 'BW-001',
    slug: 'warda-kapadia',
    name: 'Warda Kapadia',
    nameAr: 'وردة كاباديا',
    email: 'warda@betterwaymortgages.com',
    phone: '+971585857900',
    whatsapp: '971585857900',
    linkedin: 'https://ae.linkedin.com/in/warda-kapadia-b6b328132',
    role: 'OWNER',
    tier: 'Owner',
    designation: 'Founder & Managing Director',
    department: 'Management & Ownership',
    category: 'Leadership',
    avatarUrl: '/staff/warda-kapadia.jpg',
    portraitUrl: '/staff/warda-kapadia-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/warda-kapadia-sm.webp',
    initials: 'WK',
    bio: 'Founder & Managing Director of Betterway Mortgage Broker L.L.C in Dubai, championing transparent, CBUAE-aligned borrower disclosures, multi-lender neutrality across 24 UAE banks, and disciplined one-on-one client advocacy.',
    specialties: ['Founder Vision & Strategy', 'CBUAE Governance & Standards', 'Institutional Bank Partnerships'],
    monthlyTargetAed: 25_000_000,
    basicSalaryAed: 0,
    executiveTitle: "Warda's Place",
    privacyLaneTitle: "Warda's Client — Privacy Fast Track",
  },
  {
    id: 'USR-02',
    empCode: 'BW-002',
    slug: 'shabib-siraj',
    name: 'Shabib Siraj',
    nameAr: 'شبيب سراج',
    email: 'shabib@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    linkedin: 'https://ae.linkedin.com/in/shabib-siraj-bbaa2b301',
    role: 'OWNER',
    tier: 'Owner',
    designation: 'Executive Director',
    department: 'Management & Ownership',
    category: 'Leadership',
    avatarUrl: '/staff/shabib-siraj.jpg',
    portraitUrl: '/staff/shabib-siraj-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/shabib-siraj-sm.webp',
    initials: 'SS',
    bio: 'Brings 15+ years of in-house banking experience across world-class financial institutions alongside 8+ years as a Personal Investment Advisor handling High-Net-Worth Individuals (HNWI) in UAE Real Estate, structuring complex residential, commercial, and portfolio acquisitions.',
    specialties: ['15+ Years In-House Banking Experience', '8+ Years HNWI UAE Real Estate Advisory', 'Private Client & Portfolio Structuring'],
    monthlyTargetAed: 25_000_000,
    basicSalaryAed: 0,
    executiveTitle: "Shabib's Corner",
    privacyLaneTitle: "Shabib's Client — Privacy Fast Track",
  },
  {
    id: 'USR-00',
    empCode: 'BW-000',
    slug: 'office-admin',
    name: 'Office Admin',
    nameAr: 'إدارة المكتب',
    email: 'admin@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'OFFICE_ADMIN',
    tier: 'Administration',
    designation: 'Office & System Administrator',
    department: 'Operations',
    category: 'Administration',
    avatarUrl: null,
    portraitUrl: null,
    mainPortraitUrl: null,
    initials: 'OA',
    bio: 'Manages daily office coordination, reception QR attendance, standard accounting entries, and Master Log proposals subject to Owner approval.',
    specialties: ['Master Log Proposals', 'Office Operations', 'Standard Accounting & Reception'],
    monthlyTargetAed: 0,
    basicSalaryAed: 9_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-03',
    empCode: 'BW-003',
    slug: 'daniel-xavier',
    name: 'Daniel Xavier',
    nameAr: 'دانيال خافيير',
    email: 'daniel@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'TEAM_MANAGER',
    tier: 'Management',
    designation: 'Team Manager',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: '/staff/daniel-xavier.jpg',
    portraitUrl: '/staff/daniel-xavier-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/daniel-xavier-sm.webp',
    initials: 'DX',
    bio: 'Leads the Dubai mortgage advisory desk, guiding UAE residents, investors, and business owners through lender policy comparison, stressed DBR planning, and structured pre-approval preparation.',
    specialties: ['Residential & Villa Structuring', 'Multi-Bank Offer Comparison', 'Self-Employed & Non-Resident Cases'],
    monthlyTargetAed: 18_000_000,
    basicSalaryAed: 18_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-04',
    empCode: 'BW-004',
    slug: 'elton-frank',
    name: 'Elton Frank',
    nameAr: 'إلتون فرانك',
    email: 'elton@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'OPERATIONS_MANAGER',
    tier: 'Management',
    designation: 'Operations Manager',
    department: 'Operations',
    category: 'Operations',
    avatarUrl: '/staff/elton-frank.jpg',
    portraitUrl: '/staff/elton-frank-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/elton-frank-sm.webp',
    initials: 'EF',
    bio: 'Oversees end-to-end mortgage operations across bank valuation panels, developer NOC portals, Final Offer Letter verification, and Dubai Land Department Trustee transfer milestones.',
    specialties: ['Operations & SLA Governance', 'Bank Valuation & FOL Coordination', 'DLD Trustee Transfer Execution'],
    monthlyTargetAed: 0,
    basicSalaryAed: 14_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-05',
    empCode: 'BW-005',
    slug: 'rahaba-azeez',
    name: 'Rahaba Azeez',
    nameAr: 'رحبة عزيز',
    email: 'rahaba@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'HR_MANAGER',
    tier: 'Specialist',
    designation: 'HR',
    department: 'HR',
    category: 'Growth & People',
    avatarUrl: '/staff/rahaba-azeez.jpg',
    portraitUrl: '/staff/rahaba-azeez-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/rahaba-azeez-sm.webp',
    initials: 'RA',
    bio: 'Leads human resources, advisor onboarding, UAE MOHRE compliance, and team excellence standards across Betterway Mortgage Broker L.L.C in Dubai.',
    specialties: ['People Operations & Onboarding', 'UAE MOHRE & WPS Governance', 'Team Standards & Training'],
    monthlyTargetAed: 0,
    basicSalaryAed: 12_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-06',
    empCode: 'BW-006',
    slug: 'mohammad-nusrik',
    name: 'Muhammad Nusrik',
    nameAr: 'محمد نصريك',
    email: 'nusrik@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'IT_MARKETING',
    tier: 'Specialist',
    designation: 'IT & Marketing',
    department: 'Digital Marketing',
    category: 'Growth & People',
    avatarUrl: '/staff/mohammad-nusrik.jpg',
    portraitUrl: '/staff/mohammad-nusrik-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/mohammad-nusrik-sm.webp',
    initials: 'MN',
    bio: "Leads Betterway's IT architecture, BetterHub & BetterCore digital ecosystem, multilingual web growth, and data-driven marketing connecting UAE property buyers to our advisors.",
    specialties: ['IT & Platform Engineering', 'Digital Growth & SEO/AEO', 'BetterHub & Campaign Architecture'],
    monthlyTargetAed: 0,
    basicSalaryAed: 12_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-07',
    empCode: 'BW-007',
    slug: 'asif-khan',
    name: 'Asif Khan',
    nameAr: 'آصف خان',
    email: 'asif@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'ADVISOR',
    tier: 'Specialist',
    designation: 'Advisor',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: '/staff/asif-khan.jpg',
    portraitUrl: '/staff/asif-khan-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/asif-khan-sm.webp',
    initials: 'AK',
    bio: 'Advises homebuyers and existing UAE borrowers 1-on-1 on fixed-to-revert rate structures, buyout refinancing break-even analysis, and upfront Dubai Land Department closing budgets.',
    specialties: ['First-Home Resident Mortgages', 'Buyout & Refinance Modelling', 'Islamic & Conventional Comparison'],
    monthlyTargetAed: 14_000_000,
    basicSalaryAed: 12_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
  {
    id: 'USR-08',
    empCode: 'BW-008',
    slug: 'reshma-rajan',
    name: 'Reshma Rajan',
    nameAr: 'ريشما راجان',
    email: 'reshma@betterwaymortgages.com',
    phone: '+971551554680',
    whatsapp: '971551554680',
    role: 'ADVISOR',
    tier: 'Specialist',
    designation: 'Advisor',
    department: 'Sales & Business Development',
    category: 'Advisory',
    avatarUrl: '/staff/reshma-rajan.jpg',
    portraitUrl: '/staff/reshma-rajan-portrait-1080.webp',
    mainPortraitUrl: '/staff/main/reshma-rajan-sm.webp',
    initials: 'RR',
    bio: 'Guides prospective buyers 1-on-1 through initial eligibility discovery, CBUAE DBR checks, and tailored lender checklists so every client moves smoothly toward written approval.',
    specialties: ['Initial DBR & LTV Discovery', 'Document Readiness Checklists', '1-on-1 Buyer Education'],
    monthlyTargetAed: 12_000_000,
    basicSalaryAed: 10_000,
    executiveTitle: null,
    privacyLaneTitle: null,
  },
] as const

export const BW_OWNERS: readonly BwStaffAccount[] = BW_STAFF_ACCOUNTS.filter(a => a.role === 'OWNER')

export const BW_OWNER_EMAILS: ReadonlySet<string> = new Set(
  BW_OWNERS.map(o => o.email.toLowerCase()),
)

export interface BwAccessUser {
  id?: string | null
  empCode?: string | null
  emp_code?: string | null
  emp_no?: string | null
  email?: string | null
  name?: string | null
  role?: string | null
  role_name?: string | null
  isOwner?: boolean | null
  party_id?: number | null
  permissions?: '*' | Record<string, string[]> | null
}

export function hardcodedBwAccountFor(email: string | null | undefined): BwStaffAccount | undefined {
  const clean = String(email || '').trim().toLowerCase()
  if (!clean) return undefined
  return BW_STAFF_ACCOUNTS.find(a => a.email.toLowerCase() === clean)
}

function parseRoleString(raw: string | null | undefined): BwRole | null {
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
 * Seeded staff emails are locked to their canonical role in code so no DB edit or token claim can elevate an account.
 */
export function resolveBwRole(user: BwAccessUser | null | undefined): BwRole | null {
  if (!user || user.party_id) return null
  const fixed = hardcodedBwAccountFor(user.email)
  if (fixed) return fixed.role
  return parseRoleString(user.role_name || user.role)
}

/** True strictly for the two Co-Owners (Warda Kapadia & Shabib Siraj). */
export function isOwnerBwUser(user: BwAccessUser | null | undefined): boolean {
  if (!user || user.party_id) return false
  const fixed = hardcodedBwAccountFor(user.email)
  if (fixed) return fixed.role === 'OWNER'
  if (user.email) return BW_OWNER_EMAILS.has(user.email.trim().toLowerCase())
  return parseRoleString(user.role_name || user.role) === 'OWNER'
}

/** Administration & Governance (Owner Home oversight, Settings, Roles, Standard Accounts, Delete Requests). */
export function canAccessAdminLogic(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Mortgage Advisor Desk & Case Pipeline workspace access. */
export function canUseAdvisorDesk(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return (
    role === 'OWNER' ||
    role === 'OFFICE_ADMIN' ||
    role === 'TEAM_MANAGER' ||
    role === 'OPERATIONS_MANAGER' ||
    role === 'ADVISOR'
  )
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

/** Document Studio templates & corporate letterhead documents. */
export function canAccessDocumentTemplates(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN' || role === 'HR_MANAGER'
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
  const role = resolveBwRole(user)
  return (
    role === 'OWNER' ||
    role === 'OFFICE_ADMIN' ||
    role === 'HR_MANAGER' ||
    role === 'OPERATIONS_MANAGER'
  )
}

/** Custody & Access/Usage controls for employee records. */
export function canOpenEmployeeRecords(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

/** Locked non-overridable row visibility scope for Case Logins. */
export function getCaseLoginScope(user: BwAccessUser | null | undefined): CaseLoginScope {
  const role = resolveBwRole(user)
  if (role === 'OWNER') return 'OWNER_ALL_COMPANY'
  if (role === 'OPERATIONS_MANAGER') return 'OPERATIONS_TEAM_DESK'
  if (role === 'TEAM_MANAGER') return 'TEAM_MANAGER_DESK'
  return 'CREATOR_ONLY'
}

/** Personalized Executive Suite title for the two Co-Owners ("Warda's Place" / "Shabib's Corner"). */
export function getOwnerSuiteTitle(user: BwAccessUser | null | undefined): string {
  if (!isOwnerBwUser(user)) return ''
  const email = String(user?.email || '').trim().toLowerCase()
  const empCode = String(user?.empCode || user?.emp_code || '').trim().toUpperCase()
  const name = String(user?.name || '').trim().toLowerCase()
  if (email.includes('warda') || empCode === 'BW-001' || user?.id === 'USR-01' || name.includes('warda')) {
    return "Warda's Place"
  }
  if (email.includes('shabib') || empCode === 'BW-002' || user?.id === 'USR-02' || name.includes('shabib')) {
    return "Shabib's Corner"
  }
  return ''
}

export function isExemptFromOperationalTracking(user: BwAccessUser | null | undefined): boolean {
  const role = resolveBwRole(user)
  return role === 'OWNER' || role === 'OFFICE_ADMIN'
}

const ALL_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export']

export const BW_ROLE_PERMISSIONS: Record<BwRole, '*' | Record<string, string[]>> = {
  OWNER: '*',
  OFFICE_ADMIN: {
    dashboard: ['view'],
    crm: ['view', 'create', 'edit'],
    documents: ['view', 'create', 'edit', 'export'],
    finance: ['view', 'create', 'edit', 'export'],
    hr: ['view', 'create', 'edit'],
    masters: ['view', 'create'],
    compliance: ['view', 'create'],
    ai: ['view', 'create'],
    admin: ['view'],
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
    cases: ALL_ACTIONS,
    disbursal: ALL_ACTIONS,
    hr: ['view'],
    reports: ['view', 'export'],
    masters: ['view'],
    ai: ['view', 'create'],
  },
  HR_MANAGER: {
    dashboard: ['view'],
    hr: ALL_ACTIONS,
    documents: ['view', 'create', 'edit', 'export'],
    masters: ['view'],
    reports: ['view', 'export'],
    ai: ['view', 'create'],
  },
  IT_MARKETING: {
    dashboard: ['view'],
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
