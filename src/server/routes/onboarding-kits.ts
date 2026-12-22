import { resolveOpenEntities } from '../../shared/entity-access'
import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import {
  isOwnerBwUser,
  parseBwRoleString,
  type BwRole,
} from '../../shared/bw-staff-access'
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
  BW_TRADING_NAME,
} from '../../shared/corporate-footer'
import {
  RBAC_PERMISSIONS,
  RBAC_ROLES,
  resolveEffectiveRbac,
  resolvePermittedSidebarFolders,
  type PermittedFolderSummary,
} from '../../shared/rbac-matrix'
import {
  COMPANY_VAULT_CHECKLIST,
  STAFF_VAULT_CHECKLIST,
  UAE_OFFICE_HOURS_DISPLAY,
  UAE_STANDARD_SETTINGS,
} from '../../shared/uae-company-standards'
import {
  getAllUserRbacOverrides,
  getRoleRbacOverrides,
  userHasRbacPermission,
} from '../lib/rbac-enforce'
import {
  listAvailableStaffPortraitSlugs,
  resolveServerStaffPortrait,
  slugifyPortraitKey,
} from '../lib/staff-portraits'
import { loadSettings } from '../settings'
import { forbidden, safeJson } from '../util'

export interface OnboardingKitStaffMember {
  id: number
  empCode: string
  slug: string
  name: string
  nameAr: string
  email: string
  role: BwRole
  roleLabel: string
  tier: string
  scopeSummary: string
  designation: string
  department: string
  phone: string
  linkedin: string
  bio: string
  isOwner: boolean
  effectivePermissionsCount: number
  totalPermissionsCount: number
  grantedPermissionKeys: string[]
  permittedFolders: PermittedFolderSummary[]
  avatarUrl: string | null
  portraitUrl: string | null
  thumbUrl: string | null
}

function defaultDepartmentForRole(role: BwRole): string {
  switch (role) {
    case 'OWNER':
      return 'Management & Ownership'
    case 'OFFICE_ADMIN':
      return 'Office Administration & Governance'
    case 'TEAM_MANAGER':
      return 'Mortgage Advisory Leadership'
    case 'OPERATIONS_MANAGER':
      return 'Bank Logins, Valuations & DLD Operations'
    case 'HR_MANAGER':
      return 'People Operations, MOHRE & Licensing'
    case 'IT_MARKETING':
      return 'Digital Growth, Website CMS & Engineering'
    case 'ADVISOR':
    default:
      return 'Mortgage Advisory & Origination'
  }
}

function readStoredAppRelease(settingKey: string, defaultVersion: string, defaultBuild: number) {
  try {
    const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, settingKey)
    if (!row?.value) return { version: defaultVersion, build: defaultBuild }
    const parsed = safeJson<{ version?: string; build?: number } | null>(row.value, null)
    const version = parsed?.version ? String(parsed.version) : defaultVersion
    const build = Number.isInteger(parsed?.build) && Number(parsed?.build) > 0 ? Number(parsed!.build) : defaultBuild
    return { version, build }
  } catch {
    return { version: defaultVersion, build: defaultBuild }
  }
}

export const onboardingKitsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/public/staff-portraits', async () => {
    return {
      ok: true,
      slugs: listAvailableStaffPortraitSlugs(),
    }
  })

  app.get('/api/v1/onboarding-kits', async req => {
    if (!req.user || req.user.party_id) {
      throw forbidden('Staff workspace access required')
    }

    const canViewOwnerPlaybook = isOwnerBwUser(req.user)
    const canViewFullRoster =
      canViewOwnerPlaybook ||
      userHasRbacPermission(req.user, ['governance.hr_360_dossiers', 'governance.admin_console'])

    const rows = q.all<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.phone, u.photo_stored, u.active, r.name AS role_name
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL
       ORDER BY u.id ASC`,
    )

    let cards: Array<Record<string, any>> = []
    try {
      cards = q.all<Record<string, any>>(
        `SELECT user_id, slug, email, name_ar, department, linkedin_url, bio
         FROM digital_cards
         WHERE deleted_at IS NULL AND active = 1`,
      )
    } catch {
      cards = []
    }

    const cardByUserId = new Map<number, Record<string, any>>()
    const cardByEmail = new Map<string, Record<string, any>>()
    for (const c of cards) {
      if (c.user_id) cardByUserId.set(Number(c.user_id), c)
      if (c.email) cardByEmail.set(String(c.email).trim().toLowerCase(), c)
    }

    const roleOverrides = getRoleRbacOverrides()
    const allUserOverrides = getAllUserRbacOverrides()
    const totalPermissionsCount = RBAC_PERMISSIONS.length

    const buildMember = (u: Record<string, any>): OnboardingKitStaffMember => {
      const uid = Number(u.id)
      const email = String(u.email || '').trim()
      const emailLower = email.toLowerCase()
      const role = (parseBwRoleString(u.role_name) || 'ADVISOR') as BwRole
      const roleMeta = RBAC_ROLES.find(rm => rm.role === role) || RBAC_ROLES[RBAC_ROLES.length - 1]!
      const isMemberOwner =
        role === 'OWNER' &&
        isOwnerBwUser({
          id: uid,
          email,
          role,
          bw_role: role,
          role_name: role,
          active: 1,
          dbVerified: true,
        })

      const userOv = allUserOverrides[String(uid)] ?? {}
      const effective = isMemberOwner
        ? resolveEffectiveRbac('OWNER')
        : resolveEffectiveRbac(role, roleOverrides, userOv)
      const grantedPermissionKeys = RBAC_PERMISSIONS.filter(p => effective[p.key] === true).map(p => p.key)
      const permittedFolders = resolvePermittedSidebarFolders(effective, isMemberOwner, resolveOpenEntities(role, roleOverrides, userOv))

      const card = cardByUserId.get(uid) || cardByEmail.get(emailLower)
      const empCode = String(u.emp_code || `BW-${String(uid).padStart(3, '0')}`)
      const name = String(u.name || roleMeta.label)
      const designation = String(u.designation || roleMeta.label)
      const phone = String(u.phone || BW_COMPANY_PHONE)
      const portrait = resolveServerStaffPortrait({
        explicitPhoto: u.photo_stored ?? null,
        name,
        email,
      })

      const fallbackSlug =
        slugifyPortraitKey(card?.slug) ||
        portrait?.slug ||
        slugifyPortraitKey(name) ||
        slugifyPortraitKey(empCode) ||
        `staff-${uid}`

      return {
        id: uid,
        empCode,
        slug: fallbackSlug,
        name,
        nameAr: card?.name_ar ? String(card.name_ar) : '',
        email,
        role,
        roleLabel: roleMeta.label,
        tier: roleMeta.tier,
        scopeSummary: roleMeta.scopeSummary,
        designation,
        department: card?.department ? String(card.department) : defaultDepartmentForRole(role),
        phone,
        linkedin: card?.linkedin_url ? String(card.linkedin_url) : '',
        bio: card?.bio ? String(card.bio) : roleMeta.scopeSummary,
        isOwner: isMemberOwner,
        effectivePermissionsCount: grantedPermissionKeys.length,
        totalPermissionsCount,
        grantedPermissionKeys,
        permittedFolders,
        avatarUrl: portrait?.avatarUrl ?? null,
        portraitUrl: portrait?.portraitUrl ?? null,
        thumbUrl: portrait?.thumbUrl ?? null,
      }
    }

    const allMembers = rows.map(buildMember)
    const meId = Number(req.user.id)
    let me = allMembers.find(m => m.id === meId)
    if (!me) {
      me = buildMember({
        id: meId,
        emp_code: (req.user as any).emp_code || '',
        name: req.user.name,
        email: req.user.email,
        designation: (req.user as any).designation || req.user.role_name || 'Mortgage Advisor',
        phone: BW_COMPANY_PHONE,
        photo_stored: null,
        active: 1,
        role_name: req.user.bw_role || req.user.role_name || 'ADVISOR',
      })
    }

    const roster = canViewFullRoster ? allMembers : [me]

    const rawSettings = loadSettings()
    const monFriStart = String(rawSettings.duty_mon_fri_start || UAE_STANDARD_SETTINGS.duty_mon_fri_start)
    const monFriEnd = String(rawSettings.duty_mon_fri_end || UAE_STANDARD_SETTINGS.duty_mon_fri_end)
    const satStart = String(rawSettings.duty_sat_start || UAE_STANDARD_SETTINGS.duty_sat_start)
    const satEnd = String(rawSettings.duty_sat_end || UAE_STANDARD_SETTINGS.duty_sat_end)
    const sunOff = String(rawSettings.duty_sun_off ?? UAE_STANDARD_SETTINGS.duty_sun_off) !== 'false'
    const graceMinutes = Number(rawSettings.duty_grace_minutes ?? UAE_STANDARD_SETTINGS.duty_grace_minutes) || 15

    const dutySummary = `Mon–Fri ${monFriStart}–${monFriEnd} · Sat ${satStart}–${satEnd} GST · ${sunOff ? 'Sun Closed' : 'Sun Open'}`

    const osRel = readStoredAppRelease('release:mobile_latest', '4.8.0', 60)
    const insideRel = readStoredAppRelease('release:inside_latest', '1.3.5', 14)

    return {
      ok: true,
      canViewFullRoster,
      canViewOwnerPlaybook,
      me,
      roster,
      availablePortraitSlugs: listAvailableStaffPortraitSlugs(),
      companyStandards: {
        companyName: BW_COMPANY_NAME,
        tradingName: BW_TRADING_NAME,
        detLicence: BW_DET_LICENCE,
        dulNumber: BW_DUL_NUMBER,
        domain: BW_COMPANY_PRIMARY_WEBSITE,
        osUrl: 'https://os.betterwaymortgages.ae',
        insideUrl: 'https://os.betterwaymortgages.ae/inside',
        address: BW_COMPANY_ADDRESS,
        phone: BW_COMPANY_PHONE,
        email: BW_COMPANY_EMAIL,
        feePolicy: BW_FEE_POLICY,
        dutySchedule: {
          summary: dutySummary,
          display12h: UAE_OFFICE_HOURS_DISPLAY,
          monFri: `${monFriStart}–${monFriEnd} GST`,
          saturday: `${satStart}–${satEnd} GST`,
          sunday: sunOff ? 'Closed (Weekly Off)' : 'Open',
          graceMinutes,
          timezone: 'Asia/Dubai (GST, UTC+4)',
        },
        hrVaultChecklist: STAFF_VAULT_CHECKLIST,
        companyVaultChecklistCount: COMPANY_VAULT_CHECKLIST.length,
        mobileApps: {
          betterwayOs: {
            appName: 'Betterway Mortgages OS',
            packageId: 'com.betterwaymortgages.os',
            version: osRel.version,
            build: osRel.build,
            iconUrl: '/brand/betterway-os-ios-icon-3d.png',
            apkDownloadPath: '/api/public/app/apk',
            publicInstallPath: '/get-app',
            pwaUrl: 'https://os.betterwaymortgages.ae',
          },
          betterwayInside: {
            appName: 'Betterway Inside',
            packageId: 'com.betterwaymortgages.inside',
            version: insideRel.version,
            build: insideRel.build,
            iconUrl: '/brand/betterway-inside-ios-icon-3d.png',
            apkDownloadPath: '/api/public/inside/apk',
            publicInstallPath: '/get-inside',
            pwaUrl: 'https://os.betterwaymortgages.ae/inside',
          },
        },
      },
    }
  })
}
