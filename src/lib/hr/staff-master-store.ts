import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SessionUser, UserRole } from '@/lib/domain/types';
import { OFFICIAL_ROSTER, type StaffProfileSeed } from '@/lib/domain/staff';
import { calculateUaeEosbGratuity } from '@/lib/compliance/statutory';
import { clampString, parseFiniteNumber } from '@/lib/security/guards';
import { usesSharedDatabase } from '@/lib/supabase/configured';
import { deleteSetting, listSettings, readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import {
  ALL_ROLES,
  evaluateStaffComplianceAlerts,
  makeDefaultRolePermissions,
  PERMISSION_CATALOG,
  resolveEffectivePermissions,
  ROLE_META,
  STANDARD_HR_DOC_TEMPLATE,
  type AccessAuditEntry,
  type HrDocumentStatus,
  type PermissionKey,
  type RoleAccessStoreState,
  type StaffAppraisalEntry,
  type StaffCompanyAsset,
  type StaffHrDocumentItem,
  type StaffHrLogEntry,
  type StaffHrMasterRecord,
} from './staff-master-types';

const STAFF_SETTING_KEY = 'bw_hr_staff_master_v1';
const STAFF_PREFIX = 'bw_hr_staff:';
const ROLE_ACCESS_SETTING_KEY = 'bw_hr_role_access_checklist_v1';

const LOCAL_STAFF_PATH = path.join(os.tmpdir(), 'betterway-os-hr-staff-master-v1.json');
const LOCAL_ACCESS_PATH = path.join(os.tmpdir(), 'betterway-os-hr-role-access-v1.json');

let staffMemCache: StaffHrMasterRecord[] | null = null;
let accessMemCache: RoleAccessStoreState | null = null;

const isSupabaseConfigured = usesSharedDatabase;

export function canManageStaffHr(user: SessionUser): boolean {
  return user.role === 'OWNER' || user.role === 'HR_MANAGER' || user.role === 'OFFICE_ADMIN';
}

export function canViewSensitiveCompensation(user: SessionUser, targetStaffId: string): boolean {
  return user.role === 'OWNER' || user.role === 'HR_MANAGER' || user.id === targetStaffId;
}

export function canManageRoleAccess(user: SessionUser): boolean {
  return user.role === 'OWNER' || user.role === 'OFFICE_ADMIN';
}

const SEED_ENRICHMENTS: Record<
  string,
  {
    sip: string;
    nationality: string;
    gender: StaffHrMasterRecord['gender'];
    marital: StaffHrMasterRecord['maritalStatus'];
    dob: string;
    blood: string;
    joinDate: string;
    reportingTo: string;
    visaSponsor: string;
    passportNo: string;
    passportExp: string;
    eidNo: string;
    eidExp: string;
    visaNo: string;
    visaExp: string;
    mohreCard: string;
    labourExp: string;
    medicalExp: string;
    iloeExp: string;
    housing: number;
    transport: number;
    phoneAllow: number;
    airfare: number;
    commissionPct: number;
    bankName: string;
    iban: string;
    routing: string;
    annualTaken: number;
    emergencyName: string;
    emergencyRel: string;
    emergencyPhone: string;
    laptop: string;
  }
> = {
  'USR-01': {
    sip: '101',
    nationality: 'UAE Resident (Partner)',
    gender: 'Female',
    marital: 'Married',
    dob: '1986-04-14',
    blood: 'O+',
    joinDate: '2021-01-10',
    reportingTo: 'Board / Co-Owners',
    visaSponsor: 'Betterway Mortgages LLC (Partner Visa)',
    passportNo: 'P8841021',
    passportExp: '2030-06-15',
    eidNo: '784-1986-1000001-1',
    eidExp: '2028-02-20',
    visaNo: '201/2025/1000001',
    visaExp: '2028-02-20',
    mohreCard: 'PARTNER-MOA-001',
    labourExp: 'Permanent',
    medicalExp: '2027-03-31',
    iloeExp: 'N/A',
    housing: 0,
    transport: 0,
    phoneAllow: 0,
    airfare: 0,
    commissionPct: 100,
    bankName: 'Emirates NBD',
    iban: 'AE070260001015000000001',
    routing: '302620122',
    annualTaken: 6,
    emergencyName: 'Kapadia Family Contact',
    emergencyRel: 'Family',
    emergencyPhone: '+971 50 111 0001',
    laptop: 'MacBook Pro 16" M4 · BW-IT-001',
  },
  'USR-02': {
    sip: '102',
    nationality: 'UAE Resident (Partner)',
    gender: 'Male',
    marital: 'Married',
    dob: '1983-09-22',
    blood: 'B+',
    joinDate: '2021-01-10',
    reportingTo: 'Board / Co-Owners',
    visaSponsor: 'Betterway Mortgages LLC (Partner Visa)',
    passportNo: 'P8841022',
    passportExp: '2030-08-19',
    eidNo: '784-1983-1000002-2',
    eidExp: '2028-02-20',
    visaNo: '201/2025/1000002',
    visaExp: '2028-02-20',
    mohreCard: 'PARTNER-MOA-002',
    labourExp: 'Permanent',
    medicalExp: '2027-03-31',
    iloeExp: 'N/A',
    housing: 0,
    transport: 0,
    phoneAllow: 0,
    airfare: 0,
    commissionPct: 100,
    bankName: 'Emirates NBD',
    iban: 'AE070260001015000000002',
    routing: '302620122',
    annualTaken: 4,
    emergencyName: 'Siraj Family Contact',
    emergencyRel: 'Family',
    emergencyPhone: '+971 50 111 0002',
    laptop: 'MacBook Pro 16" M4 · BW-IT-002',
  },
  'USR-03': {
    sip: '103',
    nationality: 'Indian',
    gender: 'Male',
    marital: 'Married',
    dob: '1989-07-11',
    blood: 'A+',
    joinDate: '2023-03-01',
    reportingTo: 'Warda Kapadia & Shabib Siraj',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'Z4419803',
    passportExp: '2029-11-30',
    eidNo: '784-1989-4401003-3',
    eidExp: '2027-03-15',
    visaNo: '201/2025/4401003',
    visaExp: '2027-03-15',
    mohreCard: '100998803',
    labourExp: '2027-03-15',
    medicalExp: '2027-01-15',
    iloeExp: '2027-03-01',
    housing: 5_000,
    transport: 2_000,
    phoneAllow: 500,
    airfare: 2_500,
    commissionPct: 45,
    bankName: 'ADIB',
    iban: 'AE190500000000012345003',
    routing: '305020111',
    annualTaken: 10,
    emergencyName: 'Maria Xavier',
    emergencyRel: 'Spouse',
    emergencyPhone: '+971 50 223 0103',
    laptop: 'ThinkPad X1 Carbon · BW-IT-003',
  },
  'USR-04': {
    sip: '104',
    nationality: 'Indian',
    gender: 'Male',
    marital: 'Single',
    dob: '1991-02-18',
    blood: 'O+',
    joinDate: '2023-06-15',
    reportingTo: 'Warda Kapadia & Shabib Siraj',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'Z5512904',
    passportExp: '2028-10-12',
    eidNo: '784-1991-4401004-4',
    eidExp: '2027-06-20',
    visaNo: '201/2025/4401004',
    visaExp: '2027-06-20',
    mohreCard: '100998804',
    labourExp: '2027-06-20',
    medicalExp: '2027-01-15',
    iloeExp: '2027-06-01',
    housing: 4_000,
    transport: 1_500,
    phoneAllow: 500,
    airfare: 2_000,
    commissionPct: 10,
    bankName: 'Emirates NBD',
    iban: 'AE070260001015000000004',
    routing: '302620122',
    annualTaken: 8,
    emergencyName: 'George Frank',
    emergencyRel: 'Father',
    emergencyPhone: '+91 98450 11004',
    laptop: 'Dell XPS 15 · BW-IT-004',
  },
  'USR-05': {
    sip: '105',
    nationality: 'Indian',
    gender: 'Female',
    marital: 'Married',
    dob: '1992-08-25',
    blood: 'A+',
    joinDate: '2024-01-15',
    reportingTo: 'Warda Kapadia',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'Z6623005',
    passportExp: '2031-04-10',
    eidNo: '784-1992-4401005-5',
    eidExp: '2027-01-14',
    visaNo: '201/2025/4401005',
    visaExp: '2027-01-14',
    mohreCard: '100998805',
    labourExp: '2027-01-14',
    medicalExp: '2027-01-15',
    iloeExp: '2027-01-10',
    housing: 3_500,
    transport: 1_200,
    phoneAllow: 300,
    airfare: 2_000,
    commissionPct: 0,
    bankName: 'ADCB',
    iban: 'AE460030010123456789005',
    routing: '300320101',
    annualTaken: 5,
    emergencyName: 'Azeez Family Contact',
    emergencyRel: 'Spouse',
    emergencyPhone: '+971 55 312 0105',
    laptop: 'MacBook Air M3 · BW-IT-005',
  },
  'USR-06': {
    sip: '106',
    nationality: 'Sri Lankan',
    gender: 'Male',
    marital: 'Single',
    dob: '1995-05-09',
    blood: 'B+',
    joinDate: '2024-04-01',
    reportingTo: 'Shabib Siraj',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'N7781206',
    passportExp: '2030-03-22',
    eidNo: '784-1995-4401006-6',
    eidExp: '2027-04-10',
    visaNo: '201/2025/4401006',
    visaExp: '2027-04-10',
    mohreCard: '100998806',
    labourExp: '2027-04-10',
    medicalExp: '2027-01-15',
    iloeExp: '2027-04-01',
    housing: 3_500,
    transport: 1_200,
    phoneAllow: 400,
    airfare: 2_000,
    commissionPct: 0,
    bankName: 'Mashreq Bank',
    iban: 'AE210330000019100000006',
    routing: '303320101',
    annualTaken: 7,
    emergencyName: 'Nusrik Family Contact',
    emergencyRel: 'Brother',
    emergencyPhone: '+971 52 411 0106',
    laptop: 'MacBook Pro 14" M4 · BW-IT-006',
  },
  'USR-07': {
    sip: '107',
    nationality: 'Pakistani',
    gender: 'Male',
    marital: 'Married',
    dob: '1990-11-03',
    blood: 'O-',
    joinDate: '2024-06-01',
    reportingTo: 'Daniel Xavier',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'PK991007',
    passportExp: '2029-09-14',
    eidNo: '784-1990-4401007-7',
    eidExp: '2027-06-05',
    visaNo: '201/2025/4401007',
    visaExp: '2027-06-05',
    mohreCard: '100998807',
    labourExp: '2027-06-05',
    medicalExp: '2027-01-15',
    iloeExp: '2027-06-01',
    housing: 3_000,
    transport: 1_500,
    phoneAllow: 400,
    airfare: 2_000,
    commissionPct: 40,
    bankName: 'DIB',
    iban: 'AE310240001520000000007',
    routing: '302420101',
    annualTaken: 6,
    emergencyName: 'Amina Khan',
    emergencyRel: 'Spouse',
    emergencyPhone: '+971 56 812 0107',
    laptop: 'HP EliteBook 840 · BW-IT-007',
  },
  'USR-08': {
    sip: '108',
    nationality: 'Indian',
    gender: 'Female',
    marital: 'Single',
    dob: '1994-03-27',
    blood: 'AB+',
    joinDate: '2025-02-01',
    reportingTo: 'Daniel Xavier',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'Z8892008',
    passportExp: '2032-01-18',
    eidNo: '784-1994-4401008-8',
    eidExp: '2027-02-10',
    visaNo: '201/2025/4401008',
    visaExp: '2027-02-10',
    mohreCard: '100998808',
    labourExp: '2027-02-10',
    medicalExp: '2027-01-15',
    iloeExp: '2027-02-01',
    housing: 2_500,
    transport: 1_200,
    phoneAllow: 300,
    airfare: 1_800,
    commissionPct: 40,
    bankName: 'CBD',
    iban: 'AE640230000001000000008',
    routing: '302320101',
    annualTaken: 3,
    emergencyName: 'Rajan Nair',
    emergencyRel: 'Father',
    emergencyPhone: '+91 98470 11008',
    laptop: 'HP EliteBook 840 · BW-IT-008',
  },
  'USR-00': {
    sip: '100',
    nationality: 'UAE Resident',
    gender: 'Prefer not to say',
    marital: 'Single',
    dob: '1993-01-15',
    blood: 'O+',
    joinDate: '2023-09-01',
    reportingTo: 'Elton Frank & Owners',
    visaSponsor: 'Betterway Mortgages LLC',
    passportNo: 'P7700100',
    passportExp: '2029-05-01',
    eidNo: '784-1993-4401000-0',
    eidExp: '2027-09-01',
    visaNo: '201/2025/4401000',
    visaExp: '2027-09-01',
    mohreCard: '100998800',
    labourExp: '2027-09-01',
    medicalExp: '2027-01-15',
    iloeExp: '2027-09-01',
    housing: 2_500,
    transport: 1_000,
    phoneAllow: 300,
    airfare: 1_800,
    commissionPct: 0,
    bankName: 'Emirates NBD',
    iban: 'AE070260001015000000000',
    routing: '302620122',
    annualTaken: 4,
    emergencyName: 'Betterway Admin Emergency Desk',
    emergencyRel: 'Office Emergency',
    emergencyPhone: '+971 4 333 0100',
    laptop: 'Reception iMac + Dell Latitude · BW-IT-000',
  },
};

function computeDerivedFields(rec: StaffHrMasterRecord): StaffHrMasterRecord {
  const basic = Number(rec.basicSalaryAed ?? 0);
  const housing = Number(rec.housingAllowanceAed ?? 0);
  const transport = Number(rec.transportAllowanceAed ?? 0);
  const phone = Number(rec.phoneAllowanceAed ?? 0);
  const other = Number(rec.otherAllowanceAed ?? 0);
  const ded = Number(rec.fixedDeductionsAed ?? 0);
  const gross = Math.max(0, basic + housing + transport + phone + other);
  const net = Math.max(0, gross - ded);

  const joinMs = rec.joinDate ? Date.parse(rec.joinDate) : NaN;
  const years = Number.isFinite(joinMs) ? Math.max(0, (Date.now() - joinMs) / (365.25 * 86_400_000)) : 0;
  const eosb = basic > 0 && years >= 1 ? calculateUaeEosbGratuity(basic, years) : 0;

  const quota = Math.max(0, Number(rec.annualLeaveQuotaDays ?? 30));
  const taken = Math.max(0, Number(rec.annualLeaveTakenDays ?? 0));

  return {
    ...rec,
    grossSalaryAed: gross,
    netSalaryAed: net,
    eosbGratuityAed: eosb,
    annualLeaveRemainingDays: Math.max(0, quota - taken),
  };
}

function buildSeedDocsForStaff(staffId: string, seed: StaffProfileSeed, joinDate: string): StaffHrDocumentItem[] {
  const isOwner = seed.role === 'OWNER';
  return STANDARD_HR_DOC_TEMPLATE.map((tpl, idx) => {
    const naForOwner = isOwner && ['mohre_contract', 'prev_noc_cancel', 'iloe_certificate', 'commission_policy'].includes(tpl.key);
    const pendingExample = seed.id === 'USR-08' && tpl.key === 'degree_attested';
    const status: HrDocumentStatus = naForOwner ? 'Not Applicable' : pendingExample ? 'Pending' : 'Verified';
    return {
      id: `${staffId}-hrdoc-${String(idx + 1).padStart(2, '0')}`,
      key: tpl.key,
      category: tpl.category,
      name: tpl.name,
      mandatory: tpl.mandatory,
      status,
      fileName: status === 'Verified' ? `${seed.empCode.toLowerCase()}_${tpl.key}.pdf` : undefined,
      verifiedBy: status === 'Verified' ? 'Rahaba Azeez (HR)' : undefined,
      verifiedAt: status === 'Verified' ? `${joinDate}T09:00:00.000Z` : undefined,
      notes: pendingExample ? 'MOFA attestation copy awaited from employee' : undefined,
    };
  });
}

function buildSeedStaffRecords(): StaffHrMasterRecord[] {
  const nowIso = new Date().toISOString();
  return OFFICIAL_ROSTER.map((s) => {
    const e = SEED_ENRICHMENTS[s.id] ?? SEED_ENRICHMENTS['USR-00'];
    const isOwner = s.role === 'OWNER';
    const joinMs = Date.parse(e.joinDate);
    const probationEnd = new Date(joinMs + 180 * 86_400_000).toISOString().slice(0, 10);
    const contractEnd = isOwner ? 'Permanent' : e.visaExp;

    const base: StaffHrMasterRecord = {
      id: s.id,
      empCode: s.empCode,
      slug: s.slug,
      fullName: s.name,
      nameAr: s.nameAr,
      email: s.email,
      personalEmail: `${s.slug.replace(/-/g, '.')}@personal-mail.ae`,
      phone: s.phone,
      whatsapp: s.phone,
      sipExtension: e.sip,
      dateOfBirth: e.dob,
      gender: e.gender,
      maritalStatus: e.marital,
      nationality: e.nationality,
      bloodGroup: e.blood,
      uaeAddress: 'Dubai, United Arab Emirates',
      homeCountryAddress: 'On File with HR',
      avatarUrl: s.avatarUrl,
      portraitUrl: s.portraitUrl,
      initials: s.initials,
      specialties: [...s.specialties],

      role: s.role,
      tier: s.tier,
      designation: s.designation,
      department: s.department,
      reportingManager: e.reportingTo,
      workBranch: 'Al Nasr Plaza, Oud Metha, Dubai',
      employmentType: isOwner ? 'Partner / Owner' : 'Full-Time (MOHRE)',
      employmentStatus: 'Active',
      joinDate: e.joinDate,
      probationEndDate: probationEnd,
      confirmationDate: probationEnd,
      contractType: isOwner ? 'Partner / Investor MOA' : 'MOHRE Limited 2-Year',
      contractStartDate: e.joinDate,
      contractExpiryDate: contractEnd,
      noticePeriodDays: isOwner ? 0 : 30,
      workShift: 'Mon–Sat · 09:25–18:30 GST',
      weeklyOff: 'Sunday',
      fieldVisitEligible: s.role !== 'HR_MANAGER' && s.role !== 'IT_MARKETING',
      monthlyTargetAed: s.monthlyTargetAed,
      commissionSplitPct: e.commissionPct,

      passportNo: e.passportNo,
      passportCountry: e.nationality,
      passportIssueDate: '2021-01-15',
      passportExpiryDate: e.passportExp,
      emiratesIdNo: e.eidNo,
      emiratesIdIssueDate: '2025-01-15',
      emiratesIdExpiryDate: e.eidExp,
      visaUidNo: `UID-${s.empCode.replace('BW-', '90')}`,
      visaNumber: e.visaNo,
      visaSponsor: e.visaSponsor,
      visaIssueDate: '2025-01-15',
      visaExpiryDate: e.visaExp,
      mohreLabourCardNo: e.mohreCard,
      mohreContractNo: isOwner ? 'MOA-DED-DUBAI' : `MOL-${s.empCode}-2025`,
      labourCardExpiryDate: e.labourExp,
      medicalInsuranceProvider: 'Daman / Sukoon Corporate UAE',
      medicalPolicyNo: `MED-BW-${s.empCode}`,
      medicalTier: isOwner ? 'Executive Network A+' : 'Enhanced Dubai Network',
      medicalExpiryDate: e.medicalExp,
      iloeCertNo: isOwner ? 'Exempt (Investor/Owner)' : `ILOE-${s.empCode}-2025`,
      iloeExpiryDate: e.iloeExp,
      reraBrokerCardNo: s.role === 'ADVISOR' || s.role === 'TEAM_MANAGER' ? `BRN-${s.empCode.replace('BW-', '64')}` : '',
      reraCardExpiryDate: s.role === 'ADVISOR' || s.role === 'TEAM_MANAGER' ? '2027-06-30' : '',

      basicSalaryAed: s.basicSalaryAed,
      housingAllowanceAed: e.housing,
      transportAllowanceAed: e.transport,
      phoneAllowanceAed: e.phoneAllow,
      otherAllowanceAed: 0,
      fixedDeductionsAed: 0,
      annualAirfareAed: e.airfare,
      airfareCycle: isOwner ? 'Not Applicable' : 'Annual',
      leaveSalaryEligible: !isOwner,
      bankName: e.bankName,
      accountHolderName: s.name,
      iban: e.iban,
      wpsRoutingCode: e.routing,
      paymentMode: isOwner ? 'Owner Draw / Corporate Transfer' : 'MOHRE WPS',

      annualLeaveQuotaDays: 30,
      annualLeaveTakenDays: e.annualTaken,
      annualLeaveRemainingDays: 30 - e.annualTaken,
      sickLeaveTakenDays: 0,
      emergencyLeaveTakenDays: 0,
      unpaidLeaveTakenDays: 0,
      lastLeaveSummary: `${e.annualTaken} annual days utilized in current cycle`,

      hrDocuments: buildSeedDocsForStaff(s.id, s, e.joinDate),
      emergencyContact: {
        name: e.emergencyName,
        relationship: e.emergencyRel,
        phone: e.emergencyPhone,
        alternatePhone: '',
        homeCountryContact: 'Recorded in HR File',
      },
      assetsIssued: [
        {
          id: `${s.id}-asset-1`,
          item: e.laptop,
          category: 'Laptop / IT',
          serialOrTag: `BW-TAG-${s.empCode}`,
          issuedDate: e.joinDate,
          condition: 'Good',
        },
        {
          id: `${s.id}-asset-2`,
          item: `Oud Metha Office Access Card + SIP Ext ${e.sip}`,
          category: 'Access Card',
          serialOrTag: `ACC-${e.sip}`,
          issuedDate: e.joinDate,
          condition: 'Good',
        },
      ],
      appraisals: isOwner
        ? []
        : [
            {
              id: `${s.id}-appr-1`,
              date: '2026-01-15',
              period: 'FY 2025 Annual Review',
              reviewer: 'Warda Kapadia & Shabib Siraj',
              rating: 'Exceeds Expectations',
              summary: 'Strong adherence to Betterway CBUAE advisory & operations standards.',
              incrementAed: 1_000,
            },
          ],
      hrNotesLog: [
        {
          id: `${s.id}-hrlog-1`,
          date: e.joinDate,
          kind: 'General',
          issuedBy: 'Rahaba Azeez (HR)',
          note: `Onboarded at Al Nasr Plaza, Oud Metha, Dubai under ${s.designation} (${s.department}).`,
        },
      ],
      permissionOverrides: {},
      updatedAt: nowIso,
      updatedBy: 'system:seed',
    };

    return computeDerivedFields(base);
  });
}

function buildDefaultRoleAccessState(): RoleAccessStoreState {
  return {
    rolePermissions: makeDefaultRolePermissions(),
    auditLog: [
      {
        id: 'audit-init-1',
        at: new Date().toISOString(),
        actorId: 'USR-01',
        actorName: 'Warda Kapadia',
        targetType: 'ROLE',
        targetId: 'ALL_ROLES',
        targetLabel: 'Corporate Role Baseline (7 Roles · 40 Permissions)',
        summary: 'Initialized corporate role checklist aligning Team Manager, Operations Manager (Elton), HR, IT, Advisors & Office Admin.',
      },
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: 'USR-01',
  };
}

// ======================================================================================
// PERSISTENCE (SUPABASE APP_SETTINGS + LOCAL FALLBACK FOR DEV/TESTS)
// ======================================================================================

function readLocalStaff(): StaffHrMasterRecord[] {
  if (staffMemCache) return staffMemCache.map((r) => ({ ...r }));
  try {
    if (fs.existsSync(LOCAL_STAFF_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_STAFF_PATH, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        staffMemCache = (parsed as StaffHrMasterRecord[]).map(computeDerivedFields);
        return staffMemCache.map((r) => ({ ...r }));
      }
    }
  } catch {
    /* seed below */
  }
  staffMemCache = buildSeedStaffRecords();
  persistLocalStaff(staffMemCache);
  return staffMemCache.map((r) => ({ ...r }));
}

function persistLocalStaff(records: StaffHrMasterRecord[]): void {
  staffMemCache = records;
  try {
    fs.writeFileSync(LOCAL_STAFF_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
}

function readLocalAccess(): RoleAccessStoreState {
  if (accessMemCache) return accessMemCache;
  try {
    if (fs.existsSync(LOCAL_ACCESS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_ACCESS_PATH, 'utf8')) as RoleAccessStoreState;
      if (parsed && parsed.rolePermissions) {
        accessMemCache = hydrateRoleAccessState(parsed);
        return accessMemCache;
      }
    }
  } catch {
    /* seed below */
  }
  accessMemCache = buildDefaultRoleAccessState();
  persistLocalAccess(accessMemCache);
  return accessMemCache;
}

function persistLocalAccess(state: RoleAccessStoreState): void {
  accessMemCache = state;
  try {
    fs.writeFileSync(LOCAL_ACCESS_PATH, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    /* ignore */
  }
}

function hydrateRoleAccessState(raw: RoleAccessStoreState): RoleAccessStoreState {
  const defaults = makeDefaultRolePermissions();
  const merged = {} as Record<UserRole, Record<PermissionKey, boolean>>;
  for (const r of ALL_ROLES) {
    merged[r] = { ...defaults[r], ...(raw.rolePermissions?.[r] ?? {}) };
  }
  // Hard safety lock: OWNER always retains Owner Executive + Governance + Role Access control
  merged.OWNER['owner.executive_workspace'] = true;
  merged.OWNER['owner.approve_governance_queues'] = true;
  merged.OWNER['hr.manage_role_access'] = true;
  return {
    rolePermissions: merged,
    auditLog: Array.isArray(raw.auditLog) ? raw.auditLog : [],
    updatedAt: raw.updatedAt || new Date().toISOString(),
    updatedBy: raw.updatedBy || 'system',
  };
}

export function resetHrMasterLocalStoreForTest(): void {
  staffMemCache = buildSeedStaffRecords();
  accessMemCache = buildDefaultRoleAccessState();
  try {
    if (fs.existsSync(LOCAL_STAFF_PATH)) fs.unlinkSync(LOCAL_STAFF_PATH);
    if (fs.existsSync(LOCAL_ACCESS_PATH)) fs.unlinkSync(LOCAL_ACCESS_PATH);
  } catch {
    /* ignore */
  }
}

async function migrateLegacyStaffIfNeeded(actorId = 'system:migrate'): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const legacy = await readSetting<StaffHrMasterRecord[] | null>(STAFF_SETTING_KEY, null);
    if (!Array.isArray(legacy) || legacy.length === 0) return;
    const perRecord = await listSettings<StaffHrMasterRecord>(STAFF_PREFIX);
    for (const r of legacy) {
      if (r?.id && !perRecord[r.id]) {
        await writeSetting(`${STAFF_PREFIX}${r.id}`, computeDerivedFields(r), actorId);
      }
    }
    await deleteSetting(STAFF_SETTING_KEY);
  } catch {
    /* ignore migration error */
  }
}

async function loadAllStaffRaw(): Promise<StaffHrMasterRecord[]> {
  if (isSupabaseConfigured()) {
    try {
      const [legacy, rowsMap] = await Promise.all([
        readSetting<StaffHrMasterRecord[] | null>(STAFF_SETTING_KEY, null),
        listSettings<StaffHrMasterRecord>(STAFF_PREFIX),
      ]);
      const byId = new Map<string, StaffHrMasterRecord>();
      if (Array.isArray(legacy)) {
        for (const r of legacy) if (r?.id) byId.set(r.id, r);
      }
      for (const r of Object.values(rowsMap)) {
        if (r?.id) byId.set(r.id, r);
      }
      if (byId.size > 0) {
        return [...byId.values()].map(computeDerivedFields);
      }
      if (process.env.NODE_ENV === 'production') {
        return [];
      }
      const seeded = buildSeedStaffRecords();
      for (const r of seeded) {
        await writeSetting(`${STAFF_PREFIX}${r.id}`, r, 'system:seed').catch(() => null);
      }
      return seeded;
    } catch (err) {
      // Never show or save over local stand-in data on the live server: report the database error instead.
      if (process.env.NODE_ENV === 'production') throw err;
      return readLocalStaff().map(computeDerivedFields);
    }
  }
  return [...readLocalStaff()];
}

async function writeSingleStaffRecord(record: StaffHrMasterRecord, updatedBy: string): Promise<void> {
  const computed = computeDerivedFields(record);
  if (isSupabaseConfigured()) {
    await migrateLegacyStaffIfNeeded(updatedBy);
    await writeSetting(`${STAFF_PREFIX}${computed.id}`, computed, updatedBy);
    return;
  }
  const local = readLocalStaff();
  const nextLocal = local.some((r) => r.id === computed.id)
    ? local.map((r) => (r.id === computed.id ? computed : r))
    : [computed, ...local];
  persistLocalStaff(nextLocal);
}

async function saveAllStaffRaw(records: StaffHrMasterRecord[], updatedBy: string): Promise<void> {
  const computed = records.map(computeDerivedFields);
  if (isSupabaseConfigured()) {
    await migrateLegacyStaffIfNeeded(updatedBy);
    for (const r of computed) {
      await writeSetting(`${STAFF_PREFIX}${r.id}`, r, updatedBy);
    }
    return;
  }
  persistLocalStaff(computed);
}

async function loadRoleAccessRaw(): Promise<RoleAccessStoreState> {
  if (isSupabaseConfigured()) {
    try {
      const stored = await readSetting<RoleAccessStoreState | null>(ROLE_ACCESS_SETTING_KEY, null);
      if (stored && stored.rolePermissions) return hydrateRoleAccessState(stored);
      const seeded = buildDefaultRoleAccessState();
      await writeSetting(ROLE_ACCESS_SETTING_KEY, seeded, 'system:seed').catch(() => null);
      return seeded;
    } catch (err) {
      // Never show or save over local stand-in data on the live server: report the database error instead.
      if (process.env.NODE_ENV === 'production') throw err;
      return readLocalAccess();
    }
  }
  return readLocalAccess();
}

async function saveRoleAccessRaw(state: RoleAccessStoreState, updatedBy: string): Promise<void> {
  const hydrated = hydrateRoleAccessState(state);
  if (isSupabaseConfigured()) {
    await writeSetting(ROLE_ACCESS_SETTING_KEY, hydrated, updatedBy);
    return;
  }
  persistLocalAccess(hydrated);
}

// ======================================================================================
// SANITIZATION & VIEW HELPERS
// ======================================================================================

export function sanitizeStaffForViewer(record: StaffHrMasterRecord, viewer: SessionUser): StaffHrMasterRecord {
  const canSeeComp = canViewSensitiveCompensation(viewer, record.id);
  const canSeeFullHr = canManageStaffHr(viewer) || viewer.id === record.id;

  if (canSeeComp && canSeeFullHr) {
    return { ...record, compensationRedacted: false };
  }

  return {
    ...record,
    // Redact confidential personal IDs, documents, demographics, leaves, targets & compensation from non-HR peers
    dateOfBirth: canSeeFullHr ? record.dateOfBirth : '',
    bloodGroup: canSeeFullHr ? record.bloodGroup : '',
    maritalStatus: canSeeFullHr ? record.maritalStatus : 'Other',
    personalEmail: canSeeFullHr ? record.personalEmail : '',
    passportNo: canSeeFullHr ? record.passportNo : 'Restricted (HR/Owner)',
    passportExpiryDate: canSeeFullHr ? record.passportExpiryDate : '',
    emiratesIdNo: canSeeFullHr ? record.emiratesIdNo : 'Restricted (HR/Owner)',
    emiratesIdExpiryDate: canSeeFullHr ? record.emiratesIdExpiryDate : '',
    visaUidNo: canSeeFullHr ? record.visaUidNo : 'Restricted',
    visaNumber: canSeeFullHr ? record.visaNumber : 'Restricted',
    visaExpiryDate: canSeeFullHr ? record.visaExpiryDate : '',
    mohreLabourCardNo: canSeeFullHr ? record.mohreLabourCardNo : 'Restricted',
    mohreContractNo: canSeeFullHr ? record.mohreContractNo : 'Restricted',
    labourCardExpiryDate: canSeeFullHr ? record.labourCardExpiryDate : '',
    medicalPolicyNo: canSeeFullHr ? record.medicalPolicyNo : 'Restricted',
    medicalExpiryDate: canSeeFullHr ? record.medicalExpiryDate : '',
    iloeCertNo: canSeeFullHr ? record.iloeCertNo : 'Restricted',
    iloeExpiryDate: canSeeFullHr ? record.iloeExpiryDate : '',
    uaeAddress: canSeeFullHr ? record.uaeAddress : 'Dubai, UAE',
    homeCountryAddress: canSeeFullHr ? record.homeCountryAddress : 'Restricted',
    emergencyContact: canSeeFullHr
      ? record.emergencyContact
      : { name: 'HR File Only', relationship: '—', phone: 'Restricted', alternatePhone: '', homeCountryContact: '' },
    monthlyTargetAed: canSeeFullHr ? record.monthlyTargetAed : 0,
    commissionSplitPct: canSeeFullHr ? record.commissionSplitPct : 0,
    sickLeaveTakenDays: canSeeFullHr ? record.sickLeaveTakenDays : 0,
    emergencyLeaveTakenDays: canSeeFullHr ? record.emergencyLeaveTakenDays : 0,
    unpaidLeaveTakenDays: canSeeFullHr ? record.unpaidLeaveTakenDays : 0,
    lastLeaveSummary: canSeeFullHr ? record.lastLeaveSummary : '',
    basicSalaryAed: undefined,
    housingAllowanceAed: undefined,
    transportAllowanceAed: undefined,
    phoneAllowanceAed: undefined,
    otherAllowanceAed: undefined,
    fixedDeductionsAed: undefined,
    grossSalaryAed: undefined,
    netSalaryAed: undefined,
    annualAirfareAed: undefined,
    bankName: undefined,
    accountHolderName: undefined,
    iban: undefined,
    wpsRoutingCode: undefined,
    eosbGratuityAed: undefined,
    compensationRedacted: true,
    hrDocuments: canSeeFullHr ? record.hrDocuments : [],
    assetsIssued: canSeeFullHr ? record.assetsIssued : [],
    hrNotesLog: canSeeFullHr ? record.hrNotesLog : [],
    appraisals: canSeeFullHr ? record.appraisals : [],
    permissionOverrides: canSeeFullHr ? record.permissionOverrides : {},
  };
}

export async function listStaffHrRecords(viewer: SessionUser) {
  const [all, access] = await Promise.all([loadAllStaffRaw(), loadRoleAccessRaw()]);
  const sanitized = all.map((r) => {
    const canSeeFullHr = canManageStaffHr(viewer) || viewer.id === r.id;
    const safe = sanitizeStaffForViewer(r, viewer);
    const effective = resolveEffectivePermissions(r.role, access.rolePermissions, r.permissionOverrides);
    const grantedCount = PERMISSION_CATALOG.filter((p) => effective[p.key]).length;
    const expiryAlerts = evaluateStaffComplianceAlerts(r);
    const docsApplicable = r.hrDocuments.filter((d) => d.status !== 'Not Applicable');
    const docsVerified = docsApplicable.filter((d) => d.status === 'Verified').length;
    return {
      ...safe,
      effectivePermissions: canSeeFullHr ? effective : ({} as Record<PermissionKey, boolean>),
      grantedPermissionsCount: canSeeFullHr ? grantedCount : 0,
      totalPermissionsCount: PERMISSION_CATALOG.length,
      overrideCount: canSeeFullHr ? Object.keys(r.permissionOverrides ?? {}).length : 0,
      expiryAlerts: canSeeFullHr ? expiryAlerts : [],
      hasUrgentExpiry: canSeeFullHr
        ? expiryAlerts.some((a) => a.severity === 'EXPIRED' || a.severity === 'EXPIRING_30D' || a.severity === 'EXPIRING_60D')
        : false,
      hrDocVerifiedCount: canSeeFullHr ? docsVerified : 0,
      hrDocApplicableCount: canSeeFullHr ? docsApplicable.length : 0,
      hrDocCompletionPct: canSeeFullHr && docsApplicable.length > 0 ? Math.round((docsVerified / docsApplicable.length) * 100) : canSeeFullHr ? 100 : 0,
    };
  });

  const canSeeTotals = viewer.role === 'OWNER' || viewer.role === 'HR_MANAGER';
  const activeStaffRecords = all.filter(
    (s) => s.employmentStatus !== 'Resigned' && s.employmentStatus !== 'Terminated',
  );
  const activeSanitized = sanitized.filter(
    (s) => s.employmentStatus !== 'Resigned' && s.employmentStatus !== 'Terminated',
  );
  return {
    staff: sanitized,
    canManageHr: canManageStaffHr(viewer),
    canManageRoleAccess: canManageRoleAccess(viewer),
    canViewSalaries: canSeeTotals,
    summary: {
      totalStaff: all.length,
      activeStaff: all.filter((s) => s.employmentStatus === 'Active').length,
      expiringDocsCount: activeSanitized.filter((s) => s.hasUrgentExpiry).length,
      avgHrDocCompletionPct:
        activeSanitized.length > 0
          ? Math.round(activeSanitized.reduce((sum, s) => sum + s.hrDocCompletionPct, 0) / activeSanitized.length)
          : 100,
      monthlyGrossPayrollAed: canSeeTotals
        ? activeStaffRecords.reduce((sum, s) => sum + Number(s.grossSalaryAed ?? 0), 0)
        : null,
      totalEosbLiabilityAed: canSeeTotals
        ? activeStaffRecords.reduce((sum, s) => sum + Number(s.eosbGratuityAed ?? 0), 0)
        : null,
    },
  };
}

export async function getStaffHrRecord(viewer: SessionUser, staffId: string): Promise<StaffHrMasterRecord | null> {
  const all = await loadAllStaffRaw();
  const hit = all.find((r) => r.id === staffId) ?? null;
  return hit ? sanitizeStaffForViewer(hit, viewer) : null;
}

export interface CreateStaffHrInput {
  fullName: string;
  nameAr?: string;
  email: string;
  phone: string;
  role: UserRole;
  designation: string;
  department: string;
  reportingManager?: string;
  nationality?: string;
  joinDate?: string;
  basicSalaryAed?: number;
  housingAllowanceAed?: number;
  transportAllowanceAed?: number;
  monthlyTargetAed?: number;
  commissionSplitPct?: number;
  visaSponsor?: string;
  passportNo?: string;
  emiratesIdNo?: string;
  iban?: string;
}

async function createStaffHrRecordUnlocked(actor: SessionUser, input: CreateStaffHrInput): Promise<StaffHrMasterRecord> {
  if (!canManageStaffHr(actor)) {
    throw new Error('FORBIDDEN: Only Owners, HR Manager, or Office Admin can onboard new staff records.');
  }
  const fullName = clampString(input.fullName, 120);
  const email = clampString(input.email, 160).toLowerCase();
  const phone = clampString(input.phone, 40);
  if (fullName.length < 2) throw new Error('BAD_REQUEST: Staff full legal name is required.');
  if (!email.includes('@')) throw new Error('BAD_REQUEST: Valid official Betterway email is required.');
  if (phone.length < 6) throw new Error('BAD_REQUEST: Mobile phone number is required.');
  if (!ALL_ROLES.includes(input.role)) throw new Error('BAD_REQUEST: Invalid corporate role selected.');
  if (input.role === 'OWNER' && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: Only an existing Owner can create an Owner role account.');
  }

  const all = await loadAllStaffRaw();
  if (all.some((s) => s.email.toLowerCase() === email)) {
    throw new Error('CONFLICT: A staff record with this email address already exists.');
  }

  const maxEmpNum = all.reduce((mx, r) => {
    const match = /^BW-(\d+)$/i.exec(String(r.empCode || ''));
    return match ? Math.max(mx, Number(match[1])) : mx;
  }, 10);
  const nextNum = all.length + 1;
  const id = `USR-${String(nextNum).padStart(2, '0')}-${crypto.randomUUID().slice(0, 4)}`;
  const empCode = `BW-${String(maxEmpNum + 1).padStart(3, '0')}`;
  const slug = fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || empCode.toLowerCase();
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'BW';
  const joinDate =
    clampString(input.joinDate, 20) ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
  const joinMs = Date.parse(joinDate);
  const probationEnd = Number.isFinite(joinMs)
    ? new Date(joinMs + 180 * 86_400_000).toISOString().slice(0, 10)
    : joinDate;
  const twoYrExp = Number.isFinite(joinMs)
    ? new Date(joinMs + 730 * 86_400_000).toISOString().slice(0, 10)
    : '';
  const nowIso = new Date().toISOString();

  const tier: StaffHrMasterRecord['tier'] =
    input.role === 'OWNER'
      ? 'Owner'
      : input.role === 'TEAM_MANAGER' || input.role === 'OPERATIONS_MANAGER'
        ? 'Management'
        : input.role === 'OFFICE_ADMIN'
          ? 'Administration'
          : 'Specialist';

  const canSetComp = actor.role === 'OWNER' || actor.role === 'HR_MANAGER';
  const record = computeDerivedFields({
    id,
    empCode,
    slug,
    fullName,
    nameAr: clampString(input.nameAr, 120) || fullName,
    email,
    personalEmail: '',
    phone,
    whatsapp: phone,
    sipExtension: String(110 + nextNum),
    dateOfBirth: '',
    gender: 'Prefer not to say',
    maritalStatus: 'Single',
    nationality: clampString(input.nationality, 80) || 'UAE Resident',
    bloodGroup: '',
    uaeAddress: 'Dubai, United Arab Emirates',
    homeCountryAddress: '',
    avatarUrl: null,
    portraitUrl: null,
    initials,
    specialties: [],

    role: input.role,
    tier,
    designation: clampString(input.designation, 100) || ROLE_META[input.role].label,
    department: clampString(input.department, 80) || 'Operations',
    reportingManager: clampString(input.reportingManager, 100) || 'Warda Kapadia & Shabib Siraj',
    workBranch: 'Al Nasr Plaza, Oud Metha, Dubai',
    employmentType: input.role === 'OWNER' ? 'Partner / Owner' : 'Full-Time (MOHRE)',
    employmentStatus: 'Probation',
    joinDate,
    probationEndDate: probationEnd,
    confirmationDate: '',
    contractType: input.role === 'OWNER' ? 'Partner / Investor MOA' : 'MOHRE Limited 2-Year',
    contractStartDate: joinDate,
    contractExpiryDate: twoYrExp,
    noticePeriodDays: 30,
    workShift: 'Mon–Sat · 09:25–18:30 GST',
    weeklyOff: 'Sunday',
    fieldVisitEligible: input.role !== 'HR_MANAGER' && input.role !== 'IT_MARKETING',
    monthlyTargetAed: parseFiniteNumber(input.monthlyTargetAed, { fallback: 0, min: 0, max: 500_000_000 }),
    commissionSplitPct: parseFiniteNumber(input.commissionSplitPct, { fallback: 0, min: 0, max: 100 }),

    passportNo: clampString(input.passportNo, 40),
    passportCountry: clampString(input.nationality, 80) || 'UAE Resident',
    passportIssueDate: '',
    passportExpiryDate: '',
    emiratesIdNo: clampString(input.emiratesIdNo, 40),
    emiratesIdIssueDate: '',
    emiratesIdExpiryDate: '',
    visaUidNo: '',
    visaNumber: '',
    visaSponsor: clampString(input.visaSponsor, 100) || 'Betterway Mortgages LLC',
    visaIssueDate: '',
    visaExpiryDate: twoYrExp,
    mohreLabourCardNo: '',
    mohreContractNo: '',
    labourCardExpiryDate: twoYrExp,
    medicalInsuranceProvider: 'Daman / Sukoon Corporate UAE',
    medicalPolicyNo: '',
    medicalTier: 'Enhanced Dubai Network',
    medicalExpiryDate: '',
    iloeCertNo: '',
    iloeExpiryDate: '',
    reraBrokerCardNo: '',
    reraCardExpiryDate: '',

    basicSalaryAed: canSetComp ? parseFiniteNumber(input.basicSalaryAed, { fallback: 0, min: 0, max: 1_000_000 }) : 0,
    housingAllowanceAed: canSetComp ? parseFiniteNumber(input.housingAllowanceAed, { fallback: 0, min: 0, max: 500_000 }) : 0,
    transportAllowanceAed: canSetComp ? parseFiniteNumber(input.transportAllowanceAed, { fallback: 0, min: 0, max: 200_000 }) : 0,
    phoneAllowanceAed: 0,
    otherAllowanceAed: 0,
    fixedDeductionsAed: 0,
    annualAirfareAed: 2_000,
    airfareCycle: 'Annual',
    leaveSalaryEligible: true,
    bankName: '',
    accountHolderName: fullName,
    iban: canSetComp ? clampString(input.iban, 40) : '',
    wpsRoutingCode: '',
    paymentMode: 'MOHRE WPS',

    annualLeaveQuotaDays: 30,
    annualLeaveTakenDays: 0,
    annualLeaveRemainingDays: 30,
    sickLeaveTakenDays: 0,
    emergencyLeaveTakenDays: 0,
    unpaidLeaveTakenDays: 0,
    lastLeaveSummary: 'New joiner — 0 days taken',

    hrDocuments: STANDARD_HR_DOC_TEMPLATE.map((tpl, idx) => ({
      id: `${id}-hrdoc-${String(idx + 1).padStart(2, '0')}`,
      key: tpl.key,
      category: tpl.category,
      name: tpl.name,
      mandatory: tpl.mandatory,
      status: 'Pending',
    })),
    emergencyContact: {
      name: '',
      relationship: '',
      phone: '',
      alternatePhone: '',
      homeCountryContact: '',
    },
    assetsIssued: [],
    appraisals: [],
    hrNotesLog: [
      {
        id: `${id}-hrlog-init`,
        date: joinDate,
        kind: 'General',
        issuedBy: actor.name,
        note: `Staff master HR file opened by ${actor.name} under ${input.role}.`,
      },
    ],
    permissionOverrides: {},
    updatedAt: nowIso,
    updatedBy: actor.id,
  });

  await writeSingleStaffRecord(record, actor.id);
  return sanitizeStaffForViewer(record, actor);
}

async function syncApprovedLeaveToStaffMasterUnlocked(
  userId: string,
  leaveType: string,
  days: number,
  actorId: string,
): Promise<void> {
  const safeDays = Math.max(0, Math.round(Number(days) || 0));
  if (!userId || safeDays <= 0) return;
  const all = await loadAllStaffRaw();
  const current = all.find((r) => r.id === userId);
  if (!current) return;
  const lt = String(leaveType || '').toLowerCase();
  const thisYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric' }).format(new Date()));
  const next: StaffHrMasterRecord = { ...current, updatedAt: new Date().toISOString(), updatedBy: actorId, leaveYear: thisYear };
  // Yearly reset: counters from a previous year do not eat into this year's allowance.
  if (current.leaveYear !== undefined && current.leaveYear !== thisYear) { // older records have no year yet: stamp only, never wipe
    next.sickLeaveTakenDays = 0;
    next.emergencyLeaveTakenDays = 0;
    next.unpaidLeaveTakenDays = 0;
    next.annualLeaveTakenDays = 0;
  }
  if (lt.includes('sick') || lt.includes('medical')) {
    next.sickLeaveTakenDays = Number(next.sickLeaveTakenDays || 0) + safeDays;
  } else if (lt.includes('emergency')) {
    next.emergencyLeaveTakenDays = Number(next.emergencyLeaveTakenDays || 0) + safeDays;
  } else if (lt.includes('unpaid')) {
    next.unpaidLeaveTakenDays = Number(next.unpaidLeaveTakenDays || 0) + safeDays;
  } else if (lt.includes('annual')) {
    next.annualLeaveTakenDays = Number(next.annualLeaveTakenDays || 0) + safeDays;
  }
  next.lastLeaveSummary = `Approved ${safeDays}d ${leaveType} (${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date())})`;
  await writeSingleStaffRecord(computeDerivedFields(next), actorId);
}

export interface UpdateStaffHrPatch {
  profile?: Partial<
    Pick<
      StaffHrMasterRecord,
      | 'fullName'
      | 'nameAr'
      | 'email'
      | 'personalEmail'
      | 'phone'
      | 'whatsapp'
      | 'sipExtension'
      | 'dateOfBirth'
      | 'gender'
      | 'maritalStatus'
      | 'nationality'
      | 'bloodGroup'
      | 'uaeAddress'
      | 'homeCountryAddress'
      | 'role'
      | 'designation'
      | 'department'
      | 'reportingManager'
      | 'workBranch'
      | 'employmentType'
      | 'employmentStatus'
      | 'joinDate'
      | 'probationEndDate'
      | 'confirmationDate'
      | 'contractType'
      | 'contractStartDate'
      | 'contractExpiryDate'
      | 'noticePeriodDays'
      | 'workShift'
      | 'weeklyOff'
      | 'fieldVisitEligible'
      | 'monthlyTargetAed'
      | 'commissionSplitPct'
    >
  >;
  immigration?: Partial<
    Pick<
      StaffHrMasterRecord,
      | 'passportNo'
      | 'passportCountry'
      | 'passportIssueDate'
      | 'passportExpiryDate'
      | 'emiratesIdNo'
      | 'emiratesIdIssueDate'
      | 'emiratesIdExpiryDate'
      | 'visaUidNo'
      | 'visaNumber'
      | 'visaSponsor'
      | 'visaIssueDate'
      | 'visaExpiryDate'
      | 'mohreLabourCardNo'
      | 'mohreContractNo'
      | 'labourCardExpiryDate'
      | 'medicalInsuranceProvider'
      | 'medicalPolicyNo'
      | 'medicalTier'
      | 'medicalExpiryDate'
      | 'iloeCertNo'
      | 'iloeExpiryDate'
      | 'reraBrokerCardNo'
      | 'reraCardExpiryDate'
    >
  >;
  compensation?: Partial<
    Pick<
      StaffHrMasterRecord,
      | 'basicSalaryAed'
      | 'housingAllowanceAed'
      | 'transportAllowanceAed'
      | 'phoneAllowanceAed'
      | 'otherAllowanceAed'
      | 'fixedDeductionsAed'
      | 'annualAirfareAed'
      | 'airfareCycle'
      | 'leaveSalaryEligible'
      | 'bankName'
      | 'accountHolderName'
      | 'iban'
      | 'wpsRoutingCode'
      | 'paymentMode'
    >
  >;
  leaves?: Partial<
    Pick<
      StaffHrMasterRecord,
      | 'annualLeaveQuotaDays'
      | 'annualLeaveTakenDays'
      | 'sickLeaveTakenDays'
      | 'emergencyLeaveTakenDays'
      | 'unpaidLeaveTakenDays'
      | 'lastLeaveSummary'
    >
  >;
  emergencyContact?: Partial<StaffHrMasterRecord['emergencyContact']>;
  hrDocumentUpdate?: {
    docId: string;
    status: HrDocumentStatus;
    fileName?: string;
    refNumber?: string;
    expiryDate?: string;
    notes?: string;
  };
  addAsset?: Omit<StaffCompanyAsset, 'id'>;
  removeAssetId?: string;
  addAppraisal?: Omit<StaffAppraisalEntry, 'id'>;
  addHrNote?: Omit<StaffHrLogEntry, 'id'>;
}

const PROFILE_KEYS = [
  'fullName',
  'nameAr',
  'email',
  'personalEmail',
  'phone',
  'whatsapp',
  'sipExtension',
  'dateOfBirth',
  'gender',
  'maritalStatus',
  'nationality',
  'bloodGroup',
  'uaeAddress',
  'homeCountryAddress',
  'role',
  'designation',
  'department',
  'reportingManager',
  'workBranch',
  'employmentType',
  'employmentStatus',
  'joinDate',
  'probationEndDate',
  'confirmationDate',
  'contractType',
  'contractStartDate',
  'contractExpiryDate',
  'noticePeriodDays',
  'workShift',
  'weeklyOff',
  'fieldVisitEligible',
  'monthlyTargetAed',
  'commissionSplitPct',
] as const;

const IMMIGRATION_KEYS = [
  'passportNo',
  'passportCountry',
  'passportIssueDate',
  'passportExpiryDate',
  'emiratesIdNo',
  'emiratesIdIssueDate',
  'emiratesIdExpiryDate',
  'visaUidNo',
  'visaNumber',
  'visaSponsor',
  'visaIssueDate',
  'visaExpiryDate',
  'mohreLabourCardNo',
  'mohreContractNo',
  'labourCardExpiryDate',
  'medicalInsuranceProvider',
  'medicalPolicyNo',
  'medicalTier',
  'medicalExpiryDate',
  'iloeCertNo',
  'iloeExpiryDate',
  'reraBrokerCardNo',
  'reraCardExpiryDate',
] as const;

const COMPENSATION_KEYS = [
  'basicSalaryAed',
  'housingAllowanceAed',
  'transportAllowanceAed',
  'phoneAllowanceAed',
  'otherAllowanceAed',
  'fixedDeductionsAed',
  'annualAirfareAed',
  'airfareCycle',
  'leaveSalaryEligible',
  'bankName',
  'accountHolderName',
  'iban',
  'wpsRoutingCode',
  'paymentMode',
] as const;

const LEAVE_KEYS = [
  'annualLeaveQuotaDays',
  'annualLeaveTakenDays',
  'sickLeaveTakenDays',
  'emergencyLeaveTakenDays',
  'unpaidLeaveTakenDays',
  'lastLeaveSummary',
] as const;

const EMERGENCY_CONTACT_KEYS = ['name', 'relationship', 'phone', 'alternatePhone', 'homeCountryContact'] as const;

function pickAllowedFields<T extends object, K extends keyof T>(
  raw: unknown,
  allowedKeys: readonly K[],
): Partial<Pick<T, K>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Partial<Pick<T, K>> = {};
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(src, key as string) && src[key as string] !== undefined) {
      const val = src[key as string];
      if (typeof val === 'number' && (!Number.isFinite(val) || val < 0)) continue;
      out[key] = val as T[K];
    }
  }
  return out;
}

async function updateStaffHrRecordUnlocked(
  actor: SessionUser,
  staffId: string,
  patch: UpdateStaffHrPatch,
): Promise<StaffHrMasterRecord> {
  if (!canManageStaffHr(actor)) {
    throw new Error('FORBIDDEN: Only Owners, HR Manager, or Office Admin can update Staff HR Master records.');
  }
  const all = await loadAllStaffRaw();
  const idx = all.findIndex((r) => r.id === staffId);
  if (idx < 0) throw new Error('NOT_FOUND: Staff HR record not found.');

  const current = all[idx];
  if (patch.compensation !== undefined && actor.role !== 'OWNER' && actor.role !== 'HR_MANAGER') {
    throw new Error('FORBIDDEN: Only Owners or HR Manager can edit compensation, allowances, and WPS bank details.');
  }

  const safeProfile = pickAllowedFields<StaffHrMasterRecord, (typeof PROFILE_KEYS)[number]>(patch.profile, PROFILE_KEYS);
  const safeImmigration = pickAllowedFields<StaffHrMasterRecord, (typeof IMMIGRATION_KEYS)[number]>(
    patch.immigration,
    IMMIGRATION_KEYS,
  );
  const safeCompensation =
    actor.role === 'OWNER' || actor.role === 'HR_MANAGER'
      ? pickAllowedFields<StaffHrMasterRecord, (typeof COMPENSATION_KEYS)[number]>(patch.compensation, COMPENSATION_KEYS)
      : {};
  const safeLeaves = pickAllowedFields<StaffHrMasterRecord, (typeof LEAVE_KEYS)[number]>(patch.leaves, LEAVE_KEYS);
  const safeEmergency = pickAllowedFields<StaffHrMasterRecord['emergencyContact'], (typeof EMERGENCY_CONTACT_KEYS)[number]>(
    patch.emergencyContact,
    EMERGENCY_CONTACT_KEYS,
  );

  if (safeProfile.role !== undefined) {
    if (!ALL_ROLES.includes(safeProfile.role)) {
      throw new Error('BAD_REQUEST: Invalid corporate role selected.');
    }
    if (safeProfile.role !== current.role) {
      if (!canManageRoleAccess(actor)) {
        throw new Error('FORBIDDEN: Only Owners or Office Admin can change a staff member role.');
      }
      if ((current.role === 'OWNER' || safeProfile.role === 'OWNER') && actor.role !== 'OWNER') {
        throw new Error('FORBIDDEN: Only Owners can assign or modify the Owner role.');
      }
    }
  }

  if (safeProfile.email !== undefined) {
    const normalizedEmail = clampString(safeProfile.email, 160).toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new Error('BAD_REQUEST: Valid official Betterway email is required.');
    }
    if (all.some((r) => r.id !== staffId && r.email.toLowerCase() === normalizedEmail)) {
      throw new Error('CONFLICT: Another staff record already uses this email address.');
    }
    safeProfile.email = normalizedEmail;
  }

  const nowIso = new Date().toISOString();
  const next: StaffHrMasterRecord = {
    ...current,
    ...safeProfile,
    ...safeImmigration,
    ...safeCompensation,
    ...safeLeaves,
    emergencyContact: patch.emergencyContact
      ? { ...current.emergencyContact, ...safeEmergency }
      : { ...current.emergencyContact },
    hrDocuments: current.hrDocuments.map((d) => ({ ...d })),
    assetsIssued: [...current.assetsIssued],
    appraisals: [...current.appraisals],
    hrNotesLog: [...current.hrNotesLog],
    updatedAt: nowIso,
    updatedBy: actor.id,
  };

  if (patch.hrDocumentUpdate?.docId) {
    const doc = next.hrDocuments.find((d) => d.id === patch.hrDocumentUpdate!.docId);
    if (!doc) throw new Error('NOT_FOUND: HR document item not found.');
    doc.status = patch.hrDocumentUpdate.status;
    if (patch.hrDocumentUpdate.fileName !== undefined) {
      doc.fileName = clampString(patch.hrDocumentUpdate.fileName, 180) || undefined;
    }
    if (patch.hrDocumentUpdate.refNumber !== undefined) {
      doc.refNumber = clampString(patch.hrDocumentUpdate.refNumber, 80) || undefined;
    }
    if (patch.hrDocumentUpdate.expiryDate !== undefined) {
      doc.expiryDate = clampString(patch.hrDocumentUpdate.expiryDate, 20) || undefined;
    }
    if (patch.hrDocumentUpdate.notes !== undefined) {
      doc.notes = clampString(patch.hrDocumentUpdate.notes, 400) || undefined;
    }
    if (doc.status === 'Verified') {
      doc.verifiedBy = actor.name;
      doc.verifiedAt = nowIso;
    }
  }

  if (patch.addAsset && patch.addAsset.item?.trim()) {
    next.assetsIssued.unshift({
      id: `asset-${crypto.randomUUID().slice(0, 8)}`,
      item: clampString(patch.addAsset.item, 140),
      category: patch.addAsset.category || 'Laptop / IT',
      serialOrTag: clampString(patch.addAsset.serialOrTag, 80) || 'N/A',
      issuedDate: clampString(patch.addAsset.issuedDate, 20) || nowIso.slice(0, 10),
      condition: patch.addAsset.condition || 'Good',
      notes: clampString(patch.addAsset.notes, 300) || undefined,
    });
  }

  if (patch.removeAssetId) {
    next.assetsIssued = next.assetsIssued.filter((a) => a.id !== patch.removeAssetId);
  }

  if (patch.addAppraisal && patch.addAppraisal.summary?.trim()) {
    next.appraisals.unshift({
      id: `appr-${crypto.randomUUID().slice(0, 8)}`,
      date: clampString(patch.addAppraisal.date, 20) || nowIso.slice(0, 10),
      period: clampString(patch.addAppraisal.period, 80) || 'Annual Review',
      reviewer: clampString(patch.addAppraisal.reviewer, 100) || actor.name,
      rating: patch.addAppraisal.rating || 'Meets Expectations',
      summary: clampString(patch.addAppraisal.summary, 600),
      incrementAed: parseFiniteNumber(patch.addAppraisal.incrementAed, { fallback: 0, min: 0, max: 500_000 }),
    });
  }

  if (patch.addHrNote && patch.addHrNote.note?.trim()) {
    next.hrNotesLog.unshift({
      id: `hrlog-${crypto.randomUUID().slice(0, 8)}`,
      date: clampString(patch.addHrNote.date, 20) || nowIso.slice(0, 10),
      kind: patch.addHrNote.kind || 'General',
      issuedBy: clampString(patch.addHrNote.issuedBy, 100) || actor.name,
      note: clampString(patch.addHrNote.note, 800),
    });
  }

  const computed = computeDerivedFields(next);
  await writeSingleStaffRecord(computed, actor.id);
  return computed;
}

// ======================================================================================
// DEDICATED ROLE & ACCESS CHECKLIST OPERATIONS
// ======================================================================================

export async function getRoleAccessChecklistState(viewer: SessionUser) {
  const [state, staff] = await Promise.all([loadRoleAccessRaw(), loadAllStaffRaw()]);
  const canManage = canManageRoleAccess(viewer);
  const visibleStaff = canManage ? staff : staff.filter((s) => s.id === viewer.id);
  const staffSummaries = visibleStaff.map((s) => {
    const effective = resolveEffectivePermissions(s.role, state.rolePermissions, s.permissionOverrides);
    const grantedCount = PERMISSION_CATALOG.filter((p) => effective[p.key]).length;
    return {
      id: s.id,
      empCode: s.empCode,
      fullName: s.fullName,
      designation: s.designation,
      department: s.department,
      role: s.role,
      employmentStatus: s.employmentStatus,
      overrides: s.permissionOverrides ?? {},
      effectivePermissions: effective,
      grantedCount,
      totalCount: PERMISSION_CATALOG.length,
    };
  });

  return {
    roles: ALL_ROLES.map((r) => ({
      role: r,
      ...ROLE_META[r],
      permissions: state.rolePermissions[r],
      grantedCount: PERMISSION_CATALOG.filter((p) => state.rolePermissions[r][p.key]).length,
      totalCount: PERMISSION_CATALOG.length,
    })),
    rolePermissions: state.rolePermissions,
    staffAccess: staffSummaries,
    auditLog: canManage ? state.auditLog.slice(0, 60) : [],
    canEditRoles: canManage,
    canEditOwnerRole: viewer.role === 'OWNER',
    updatedAt: state.updatedAt,
  };
}

async function updateRolePermissionsChecklistUnlocked(
  actor: SessionUser,
  role: UserRole,
  permissions: Partial<Record<PermissionKey, boolean>>,
): Promise<RoleAccessStoreState> {
  if (!canManageRoleAccess(actor)) {
    throw new Error('FORBIDDEN: Only Owners or Office Admin can update the Role & Access Checklist.');
  }
  if (!ALL_ROLES.includes(role)) throw new Error('BAD_REQUEST: Invalid role.');
  if (role === 'OWNER' && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: Only Owners can modify the Owner role checklist.');
  }
  if (role === actor.role && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: Only Owners can modify the Office Admin role checklist.');
  }

  const state = await loadRoleAccessRaw();
  const prevRoleMap = state.rolePermissions[role];
  const nextRoleMap = { ...prevRoleMap };
  const changedLabels: string[] = [];

  for (const def of PERMISSION_CATALOG) {
    if (typeof permissions[def.key] === 'boolean' && permissions[def.key] !== prevRoleMap[def.key]) {
      if (def.sensitivity === 'OWNER_CRITICAL' && actor.role !== 'OWNER') {
        throw new Error(`FORBIDDEN: Only Owners can modify Owner-Critical permission "${def.label}".`);
      }
      nextRoleMap[def.key] = permissions[def.key]!;
      changedLabels.push(`${permissions[def.key] ? '+' : '-'} ${def.label}`);
    }
  }

  const nowIso = new Date().toISOString();
  const auditEntry: AccessAuditEntry = {
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    at: nowIso,
    actorId: actor.id,
    actorName: actor.name,
    targetType: 'ROLE',
    targetId: role,
    targetLabel: ROLE_META[role].label,
    summary:
      changedLabels.length > 0
        ? `Updated ${changedLabels.length} permission(s): ${changedLabels.slice(0, 4).join('; ')}${changedLabels.length > 4 ? ` (+${changedLabels.length - 4} more)` : ''}`
        : 'Reviewed & confirmed Role Access Checklist.',
  };

  const nextState = hydrateRoleAccessState({
    rolePermissions: {
      ...state.rolePermissions,
      [role]: nextRoleMap,
    },
    auditLog: [auditEntry, ...state.auditLog].slice(0, 100),
    updatedAt: nowIso,
    updatedBy: actor.id,
  });

  await saveRoleAccessRaw(nextState, actor.id);
  return nextState;
}

async function updateStaffAccessOverridesUnlocked(
  actor: SessionUser,
  staffId: string,
  payload: {
    role?: UserRole;
    overrides?: Partial<Record<PermissionKey, boolean>>;
    resetToRoleDefault?: boolean;
  },
): Promise<{ staff: StaffHrMasterRecord; effectivePermissions: Record<PermissionKey, boolean> }> {
  if (!canManageRoleAccess(actor)) {
    throw new Error('FORBIDDEN: Only Owners or Office Admin can modify individual staff access checklists.');
  }
  if (staffId === actor.id && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: You cannot modify your own role or permission overrides.');
  }
  const [all, access] = await Promise.all([loadAllStaffRaw(), loadRoleAccessRaw()]);
  const idx = all.findIndex((s) => s.id === staffId);
  if (idx < 0) throw new Error('NOT_FOUND: Staff member not found.');
  const target = all[idx];

  const nextRole = payload.role && ALL_ROLES.includes(payload.role) ? payload.role : target.role;
  if ((target.role === 'OWNER' || nextRole === 'OWNER') && actor.role !== 'OWNER') {
    throw new Error('FORBIDDEN: Only Owners can modify access overrides for Owner accounts.');
  }

  const baseRolePerms = access.rolePermissions[nextRole];
  const nextOverrides: Partial<Record<PermissionKey, boolean>> = {};

  if (!payload.resetToRoleDefault) {
    const incoming = payload.overrides ?? {};
    for (const def of PERMISSION_CATALOG) {
      if (typeof incoming[def.key] === 'boolean' && incoming[def.key] !== baseRolePerms[def.key]) {
        if (def.sensitivity === 'OWNER_CRITICAL' && actor.role !== 'OWNER') {
          throw new Error(`FORBIDDEN: Only Owners can grant or revoke Owner-Critical permission "${def.label}".`);
        }
        // Store only actual deltas from the role baseline so role updates cascade cleanly
        nextOverrides[def.key] = incoming[def.key]!;
      }
    }
  }

  const nowIso = new Date().toISOString();
  const updatedStaff = computeDerivedFields({
    ...target,
    role: nextRole,
    permissionOverrides: nextOverrides,
    updatedAt: nowIso,
    updatedBy: actor.id,
  });

  await writeSingleStaffRecord(updatedStaff, actor.id);

  const overrideKeys = Object.keys(nextOverrides) as PermissionKey[];
  const auditEntry: AccessAuditEntry = {
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    at: nowIso,
    actorId: actor.id,
    actorName: actor.name,
    targetType: 'STAFF',
    targetId: updatedStaff.id,
    targetLabel: `${updatedStaff.fullName} (${updatedStaff.empCode})`,
    summary: payload.resetToRoleDefault
      ? `Reset access checklist to ${ROLE_META[nextRole].label} role defaults.`
      : `Saved individual access checklist (Role: ${nextRole}, ${overrideKeys.length} custom override(s)).`,
  };
  await saveRoleAccessRaw(
    {
      ...access,
      auditLog: [auditEntry, ...access.auditLog].slice(0, 100),
      updatedAt: nowIso,
      updatedBy: actor.id,
    },
    actor.id,
  );

  return {
    staff: updatedStaff,
    effectivePermissions: resolveEffectivePermissions(nextRole, access.rolePermissions, nextOverrides),
  };
}

export async function exportStaffHrMasterCsv(viewer: SessionUser): Promise<string> {
  if (viewer.role !== 'OWNER' && viewer.role !== 'HR_MANAGER') {
    throw new Error('FORBIDDEN: Complete HR Master CSV export is restricted to Owners and HR Manager.');
  }
  const all = await loadAllStaffRaw();
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const headers = [
    'Emp Code',
    'Full Name',
    'Arabic Name',
    'Role',
    'Designation',
    'Department',
    'Employment Status',
    'Join Date',
    'Contract Expiry',
    'Email',
    'Phone',
    'SIP Ext',
    'Nationality',
    'Passport No',
    'Passport Expiry',
    'Emirates ID',
    'EID Expiry',
    'Visa No',
    'Visa Sponsor',
    'Visa Expiry',
    'MOHRE Labour Card',
    'Labour Card Expiry',
    'Medical Insurance Expiry',
    'ILOE Expiry',
    'Basic AED',
    'Housing AED',
    'Transport AED',
    'Phone/Other AED',
    'Deductions AED',
    'Gross AED',
    'Net AED',
    'EOSB Gratuity AED',
    'Annual Airfare AED',
    'Bank Name',
    'IBAN',
    'WPS Routing',
    'Annual Leave Remaining',
    'HR Docs Verified',
    'Emergency Contact',
  ];

  const lines = [headers.map(esc).join(',')];
  for (const s of all) {
    const applicable = s.hrDocuments.filter((d) => d.status !== 'Not Applicable');
    const verified = applicable.filter((d) => d.status === 'Verified').length;
    lines.push(
      [
        s.empCode,
        s.fullName,
        s.nameAr,
        s.role,
        s.designation,
        s.department,
        s.employmentStatus,
        s.joinDate,
        s.contractExpiryDate,
        s.email,
        s.phone,
        s.sipExtension,
        s.nationality,
        s.passportNo,
        s.passportExpiryDate,
        s.emiratesIdNo,
        s.emiratesIdExpiryDate,
        s.visaNumber,
        s.visaSponsor,
        s.visaExpiryDate,
        s.mohreLabourCardNo,
        s.labourCardExpiryDate,
        s.medicalExpiryDate,
        s.iloeExpiryDate,
        s.basicSalaryAed ?? 0,
        s.housingAllowanceAed ?? 0,
        s.transportAllowanceAed ?? 0,
        (s.phoneAllowanceAed ?? 0) + (s.otherAllowanceAed ?? 0),
        s.fixedDeductionsAed ?? 0,
        s.grossSalaryAed ?? 0,
        s.netSalaryAed ?? 0,
        s.eosbGratuityAed ?? 0,
        s.annualAirfareAed ?? 0,
        s.bankName ?? '',
        s.iban ?? '',
        s.wpsRoutingCode ?? '',
        s.annualLeaveRemainingDays,
        `${verified}/${applicable.length}`,
        `${s.emergencyContact.name} (${s.emergencyContact.relationship}) ${s.emergencyContact.phone}`.trim(),
      ]
        .map(esc)
        .join(','),
    );
  }
  return lines.join('\n');
}

export function hrMasterErrorStatus(msg: string): number {
  if (msg.startsWith('FORBIDDEN')) return 403;
  if (msg.startsWith('NOT_FOUND')) return 404;
  if (msg.startsWith('CONFLICT')) return 409;
  if (msg.startsWith('BAD_REQUEST')) return 400;
  return 500;
}

/** Serialised across server instances: see withSharedLock. */
export function createStaffHrRecord(...args: Parameters<typeof createStaffHrRecordUnlocked>): ReturnType<typeof createStaffHrRecordUnlocked> {
  return withSharedLock('staff_master', () => createStaffHrRecordUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function updateStaffHrRecord(...args: Parameters<typeof updateStaffHrRecordUnlocked>): ReturnType<typeof updateStaffHrRecordUnlocked> {
  return withSharedLock('staff_master', () => updateStaffHrRecordUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function syncApprovedLeaveToStaffMaster(...args: Parameters<typeof syncApprovedLeaveToStaffMasterUnlocked>): ReturnType<typeof syncApprovedLeaveToStaffMasterUnlocked> {
  return withSharedLock('staff_master', () => syncApprovedLeaveToStaffMasterUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function updateRolePermissionsChecklist(...args: Parameters<typeof updateRolePermissionsChecklistUnlocked>): ReturnType<typeof updateRolePermissionsChecklistUnlocked> {
  return withSharedLock('role_access', () => updateRolePermissionsChecklistUnlocked(...args));
}

/** Serialised across server instances: see withSharedLock. */
export function updateStaffAccessOverrides(...args: Parameters<typeof updateStaffAccessOverridesUnlocked>): ReturnType<typeof updateStaffAccessOverridesUnlocked> {
  return withSharedLock('staff_master', () => updateStaffAccessOverridesUnlocked(...args));
}
