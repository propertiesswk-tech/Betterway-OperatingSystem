/**
 * Betterway Mortgage Broker L.L.C — Standard UAE Corporate, Labour Law & Duty Schedule Standards
 *
 * Statutory basis:
 * - UAE Federal Decree-Law No. 33 of 2021 (UAE Labour Law) & Cabinet Resolution No. 27 of 2024
 * - UAE Federal Tax Authority (FTA) VAT 5% / VAT 201 Quarterly Return & MoF PINT-AE E-Invoicing
 * - MOHRE Wages Protection System (WPS .SIF)
 * - Central Bank of the UAE (CBUAE) Mortgage Regulations & UAE Federal PDPL (Decree-Law No. 45 of 2021)
 */

export const UAE_STANDARD_SETTINGS = {
  company_country: 'United Arab Emirates',
  company_emirate: 'Dubai',
  company_timezone: 'Asia/Dubai',
  company_currency: 'AED',
  company_date_format: 'DD/MM/YYYY',
  company_fiscal_year: 'Jan-Dec',
  company_vat_rate: '5',
  company_vat_filing: 'Quarterly (FTA VAT 201)',
  company_pint_ae_enabled: 'true',
  company_work_week: 'Mon-Sat (Sun Off)',
  duty_mon_fri_start: '09:00',
  duty_mon_fri_end: '18:00',
  duty_sat_start: '10:00',
  duty_sat_end: '16:00',
  duty_sun_off: 'true',
  duty_grace_minutes: '15',
  duty_ramadan_reduction_hours: '2',
  duty_ramadan_active: 'false',
  hr_annual_leave_days: '30',
  hr_sick_leave_policy: '15 Full / 30 Half / 45 Unpaid (UAE Labour Law Art. 31)',
  hr_probation_months: '6',
  hr_eosb_formula: '21d/yr (<=5y) · 30d/yr (>5y) · 2yr cap (UAE Art. 51)',
  hr_notice_period_days: '30',
  hr_wps_bank_routing: '',
} as const;

export type UaeStandardSettingKey = keyof typeof UAE_STANDARD_SETTINGS;

export const UAE_DUTY_SHIFT_STANDARD = 'Mon–Fri 09:00–18:00 · Sat 10:00–16:00';
export const UAE_DUTY_SHIFT_SATURDAY = 'Saturday 10:00–16:00';
export const UAE_OFFICE_HOURS_DISPLAY = 'Mon–Fri 9:00 AM – 6:00 PM · Sat 10:00 AM – 4:00 PM GST · Sun Closed';

export interface UaePublicHolidayRef {
  id: string;
  name: string;
  calendarType: 'Gregorian' | 'Hijri';
  timing: string;
  durationDays: string;
  authorityNote: string;
}

export const UAE_PUBLIC_HOLIDAYS_REF: readonly UaePublicHolidayRef[] = [
  {
    id: 'new_year',
    name: "New Year's Day",
    calendarType: 'Gregorian',
    timing: '1 January',
    durationDays: '1 Day',
    authorityNote: 'UAE Cabinet Resolution No. 27 of 2024',
  },
  {
    id: 'eid_al_fitr',
    name: 'Eid Al Fitr',
    calendarType: 'Hijri',
    timing: '1–3 Shawwal (30 Ramadan if 30-day month)',
    durationDays: '3–4 Days',
    authorityNote: 'Confirmed by UAE Moon Sighting Committee',
  },
  {
    id: 'arafat_day',
    name: 'Arafat Day',
    calendarType: 'Hijri',
    timing: '9 Dhu Al Hijjah',
    durationDays: '1 Day',
    authorityNote: 'Official UAE Public & Private Sector Holiday',
  },
  {
    id: 'eid_al_adha',
    name: 'Eid Al Adha',
    calendarType: 'Hijri',
    timing: '10–12 Dhu Al Hijjah',
    durationDays: '3 Days',
    authorityNote: 'Official UAE Public & Private Sector Holiday',
  },
  {
    id: 'islamic_new_year',
    name: 'Islamic New Year (Al Hijri)',
    calendarType: 'Hijri',
    timing: '1 Muharram',
    durationDays: '1 Day',
    authorityNote: 'Official UAE Public & Private Sector Holiday',
  },
  {
    id: 'prophets_birthday',
    name: "Prophet's Birthday (Mawlid Al Nabi)",
    calendarType: 'Hijri',
    timing: "12 Rabi' Al Awwal",
    durationDays: '1 Day',
    authorityNote: 'Official UAE Public & Private Sector Holiday',
  },
  {
    id: 'commemoration_day',
    name: 'Commemoration Day',
    calendarType: 'Gregorian',
    timing: '30 November / 1 December',
    durationDays: '1 Day',
    authorityNote: 'Observed prior to UAE National Day',
  },
  {
    id: 'uae_national_day',
    name: 'UAE National Day (Eid Al Etihad)',
    calendarType: 'Gregorian',
    timing: '2–3 December',
    durationDays: '2 Days',
    authorityNote: 'Official UAE Federal Public Holiday',
  },
] as const;

export interface DutyScheduleOverrides {
  duty_mon_fri_start?: string | null;
  duty_mon_fri_end?: string | null;
  duty_sat_start?: string | null;
  duty_sat_end?: string | null;
  duty_sun_off?: string | boolean | null;
  duty_grace_minutes?: string | number | null;
  duty_ramadan_reduction_hours?: string | number | null;
  duty_ramadan_active?: string | boolean | null;
}

export interface DutyScheduleResult {
  dayOfWeek: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  isWorkingDay: boolean;
  isSaturday: boolean;
  isSunday: boolean;
  label: string;
  shiftName: string;
  start: string | null;
  end: string | null;
  display: string;
  expectedHours: number;
  graceMinutes: number;
  ramadanAdjusted: boolean;
}

export interface DubaiArrivalEvaluation {
  isLate: boolean;
  lateMinutes: number;
  isWithinWorkHours: boolean;
  checkInTimeDubai: string;
  cutoffTime: string | null;
  schedule: DutyScheduleResult;
}

function parseBoolSetting(val: string | boolean | null | undefined, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes') return true;
    if (clean === 'false' || clean === '0' || clean === 'no') return false;
  }
  return fallback;
}

function parseHhmm(raw: string | null | undefined, fallback: string): string {
  const s = String(raw ?? '').trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return s;
  return fallback;
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function minutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function format12Hour(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  const h = Number.isFinite(hRaw) ? hRaw : 0;
  const m = Number.isFinite(mRaw) ? mRaw : 0;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getDubaiTimeParts(date: Date = new Date()): {
  weekday: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  dateStr: string;
  hhmm: string;
  minutesOfDay: number;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dubai',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const rawHour = Number(parts.hour ?? 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.minute ?? 0);
  const wdRaw = String(parts.weekday || 'Mon').slice(0, 3);
  const weekday = (['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(wdRaw) ? wdRaw : 'Mon') as
    | 'Mon'
    | 'Tue'
    | 'Wed'
    | 'Thu'
    | 'Fri'
    | 'Sat'
    | 'Sun';
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    weekday,
    dateStr,
    hhmm,
    minutesOfDay: hour * 60 + minute,
  };
}

/**
 * Returns the exact Dubai-timezone (`Asia/Dubai`) corporate duty schedule for a given Date:
 * - Mon–Fri: 09:00–18:00 GST (9 hrs)
 * - Saturday: 10:00–16:00 GST (6 hrs — 10:00 AM to 4:00 PM)
 * - Sunday: Weekly Off (Closed)
 */
export function getDutyScheduleForDate(
  date: Date = new Date(),
  overrides?: DutyScheduleOverrides | Record<string, unknown> | null,
): DutyScheduleResult {
  const ov = (overrides || {}) as DutyScheduleOverrides;
  const { weekday } = getDubaiTimeParts(date);

  const monFriStart = parseHhmm(ov.duty_mon_fri_start, UAE_STANDARD_SETTINGS.duty_mon_fri_start);
  const monFriEnd = parseHhmm(ov.duty_mon_fri_end, UAE_STANDARD_SETTINGS.duty_mon_fri_end);
  const satStart = parseHhmm(ov.duty_sat_start, UAE_STANDARD_SETTINGS.duty_sat_start);
  const satEnd = parseHhmm(ov.duty_sat_end, UAE_STANDARD_SETTINGS.duty_sat_end);
  const sunOff = parseBoolSetting(ov.duty_sun_off, true);
  const graceRaw = Number(ov.duty_grace_minutes ?? UAE_STANDARD_SETTINGS.duty_grace_minutes);
  const graceMinutes = Number.isFinite(graceRaw) && graceRaw >= 0 ? Math.min(120, Math.round(graceRaw)) : 15;
  const ramadanActive = parseBoolSetting(ov.duty_ramadan_active, false);
  const ramadanRedRaw = Number(ov.duty_ramadan_reduction_hours ?? UAE_STANDARD_SETTINGS.duty_ramadan_reduction_hours);
  const ramadanReductionHours = Number.isFinite(ramadanRedRaw) && ramadanRedRaw > 0 ? Math.min(4, ramadanRedRaw) : 2;

  if (weekday === 'Sun' && sunOff) {
    return {
      dayOfWeek: 'Sun',
      isWorkingDay: false,
      isSaturday: false,
      isSunday: true,
      label: 'Weekly Off (Sunday)',
      shiftName: 'Weekly Off (Sunday)',
      start: null,
      end: null,
      display: 'Closed (Sunday Off)',
      expectedHours: 0,
      graceMinutes,
      ramadanAdjusted: false,
    };
  }

  const isSaturday = weekday === 'Sat';
  const baseStart = isSaturday ? satStart : monFriStart;
  const baseEnd = isSaturday ? satEnd : monFriEnd;
  const startMin = hhmmToMinutes(baseStart);
  let endMin = hhmmToMinutes(baseEnd);
  if (ramadanActive) {
    endMin = Math.max(startMin + 60, endMin - Math.round(ramadanReductionHours * 60));
  }
  const finalEnd = minutesToHhmm(endMin);
  const expectedHours = Math.max(0, Math.round(((endMin - startMin) / 60) * 100) / 100);
  const display = `${format12Hour(baseStart)} – ${format12Hour(finalEnd)} GST`;

  return {
    dayOfWeek: weekday,
    isWorkingDay: true,
    isSaturday,
    isSunday: weekday === 'Sun',
    label: isSaturday ? 'Saturday Duty' : 'Weekday Shift',
    shiftName: isSaturday ? `Saturday ${baseStart}–${finalEnd}` : `Mon–Fri ${monFriStart}–${monFriEnd} · Sat ${satStart}–${satEnd}`,
    start: baseStart,
    end: finalEnd,
    display,
    expectedHours,
    graceMinutes,
    ramadanAdjusted: ramadanActive,
  };
}

export function isWithinDubaiDutyHours(
  date: Date = new Date(),
  overrides?: DutyScheduleOverrides | Record<string, unknown> | null,
): boolean {
  const sched = getDutyScheduleForDate(date, overrides);
  if (!sched.isWorkingDay || !sched.start || !sched.end) return false;
  const { minutesOfDay } = getDubaiTimeParts(date);
  return minutesOfDay >= hhmmToMinutes(sched.start) && minutesOfDay <= hhmmToMinutes(sched.end);
}

export function evaluateDubaiArrival(
  checkInDate: Date = new Date(),
  overrides?: DutyScheduleOverrides | Record<string, unknown> | null,
): DubaiArrivalEvaluation {
  const sched = getDutyScheduleForDate(checkInDate, overrides);
  const { hhmm, minutesOfDay } = getDubaiTimeParts(checkInDate);
  if (!sched.isWorkingDay || !sched.start || !sched.end) {
    return {
      isLate: false,
      lateMinutes: 0,
      isWithinWorkHours: false,
      checkInTimeDubai: hhmm,
      cutoffTime: null,
      schedule: sched,
    };
  }
  const startMin = hhmmToMinutes(sched.start);
  const endMin = hhmmToMinutes(sched.end);
  const cutoffMin = startMin + sched.graceMinutes;
  const lateMinutes = minutesOfDay > cutoffMin ? minutesOfDay - cutoffMin : 0;
  return {
    isLate: lateMinutes > 0,
    lateMinutes,
    isWithinWorkHours: minutesOfDay >= startMin && minutesOfDay <= endMin,
    checkInTimeDubai: hhmm,
    cutoffTime: minutesToHhmm(cutoffMin),
    schedule: sched,
  };
}

export function isLateArrivalDubai(
  checkInDate: Date = new Date(),
  overrides?: DutyScheduleOverrides | Record<string, unknown> | null,
): boolean {
  return evaluateDubaiArrival(checkInDate, overrides).isLate;
}

export interface VaultChecklistSlot {
  docKey: string;
  title: string;
  category: string;
  defaultAuthority: string;
  mandatory: boolean;
  hasExpiry: boolean;
  defaultDocNumber?: string;
  guidance: string;
}

/** 12 Standard UAE Corporate Brokerage Documents for Company Records Vault. */
export const COMPANY_VAULT_CHECKLIST: readonly VaultChecklistSlot[] = [
  {
    docKey: 'det_trade_licence',
    title: 'DET Trade Licence',
    category: 'Licensing',
    defaultAuthority: 'Department of Economy and Tourism (DET), Dubai',
    mandatory: true,
    hasExpiry: true,
    defaultDocNumber: '1193921',
    guidance: 'Active Dubai Mainland commercial trade licence for Betterway Mortgage Broker L.L.C.',
  },
  {
    docKey: 'dul_unified_licence',
    title: 'Dubai Unified Licence (DUL)',
    category: 'Licensing',
    defaultAuthority: 'Dubai Unified Licence Registry',
    mandatory: true,
    hasExpiry: true,
    defaultDocNumber: 'CC5804',
    guidance: 'Unified Dubai corporate digital identity certificate linked to DET licence.',
  },
  {
    docKey: 'moa_aoa',
    title: 'MOA / AOA (Memorandum & Articles of Association)',
    category: 'Corporate Governance',
    defaultAuthority: 'Dubai Courts Notary Public',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Notarised Memorandum of Association, shareholdings, and Managing Partner authority clauses.',
  },
  {
    docKey: 'fta_vat_trn',
    title: 'FTA VAT TRN Certificate',
    category: 'Tax & VAT',
    defaultAuthority: 'Federal Tax Authority (FTA), UAE',
    mandatory: true,
    hasExpiry: false,
    guidance: '15-digit Tax Registration Number certificate for 5% UAE VAT & quarterly VAT 201 filings.',
  },
  {
    docKey: 'mohre_establishment_card',
    title: 'MOHRE Establishment Card',
    category: 'Labour & Immigration',
    defaultAuthority: 'Ministry of Human Resources & Emiratisation (MOHRE)',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Company labour establishment card required for staff work permits and WPS payroll.',
  },
  {
    docKey: 'gdrfa_immigration_card',
    title: 'GDRFA Immigration Card',
    category: 'Labour & Immigration',
    defaultAuthority: 'General Directorate of Residency & Foreigners Affairs (GDRFA)',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Corporate immigration establishment card for employee residence visa sponsorship.',
  },
  {
    docKey: 'office_commercial_lease',
    title: 'Commercial Tenancy / Office Lease',
    category: 'Facilities & Lease',
    defaultAuthority: 'Commercial Landlord / Dubai Land Department',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Executed commercial office lease for Office 603, B1, Umm Hurair 2, Dubai HQ.',
  },
  {
    docKey: 'cbuae_regulatory_registration',
    title: 'CBUAE / Regulatory Registration & Bank DSA Approvals',
    category: 'Regulatory',
    defaultAuthority: 'Central Bank of the UAE (CBUAE) / Panel Banks',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Regulatory compliance confirmations and master Direct Sales Agency panel agreements.',
  },
  {
    docKey: 'dubai_chamber_certificate',
    title: 'Dubai Chamber Certificate',
    category: 'Licensing',
    defaultAuthority: 'Dubai Chambers',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Annual Dubai Chamber of Commerce membership certificate.',
  },
  {
    docKey: 'corporate_bank_signatory_mandate',
    title: 'Corporate Bank Account & Signatory Mandate',
    category: 'Banking & Treasury',
    defaultAuthority: 'UAE Corporate Bank',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Corporate IBAN letter, authorised signatory board resolution, and WPS disbursement setup.',
  },
  {
    docKey: 'professional_indemnity_medical_insurance',
    title: 'Professional Indemnity & Group Medical Insurance',
    category: 'Insurance',
    defaultAuthority: 'UAE Licensed Insurance Provider / DHA',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Brokerage Professional Indemnity policy schedule and DHA-compliant corporate health policy.',
  },
  {
    docKey: 'company_stamp_letterhead_pack',
    title: 'Company Stamp & Official Letterhead Pack',
    category: 'Corporate Governance',
    defaultAuthority: 'Betterway Mortgage Broker L.L.C',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Specimen company stamp register, Sovereign DIFC letterhead masters, and seal custody log.',
  },
] as const;

/** 11 Standard UAE HR Documents per Employee for Staff HR Document Vault. */
export const STAFF_VAULT_CHECKLIST: readonly VaultChecklistSlot[] = [
  {
    docKey: 'passport_copy',
    title: 'Passport Copy',
    category: 'Identity',
    defaultAuthority: 'National Passport Authority',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Full colour bio-page and validity page (minimum 6 months validity for UAE renewals).',
  },
  {
    docKey: 'uae_residence_visa',
    title: 'UAE Residence Visa',
    category: 'Immigration',
    defaultAuthority: 'GDRFA / ICP UAE',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Digital e-Visa / UAE residence permit copy with UID and file number.',
  },
  {
    docKey: 'emirates_id',
    title: 'Emirates ID (Front & Back)',
    category: 'Identity',
    defaultAuthority: 'Federal Authority for Identity & Citizenship (ICP)',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Both front and back sides of valid UAE Emirates ID card.',
  },
  {
    docKey: 'mohre_labour_contract',
    title: 'MOHRE Labour Contract',
    category: 'Employment',
    defaultAuthority: 'MOHRE UAE',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Signed bilingual MOHRE limited-term employment contract registered under Federal Decree-Law No. 33.',
  },
  {
    docKey: 'offer_appointment_letter',
    title: 'Offer / Appointment Letter',
    category: 'Employment',
    defaultAuthority: 'Betterway HR Operations',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Signed corporate offer letter detailing compensation, 50/50 split schedule, and probation terms.',
  },
  {
    docKey: 'signed_nda_code_of_conduct',
    title: 'Signed NDA & Code of Conduct',
    category: 'Compliance',
    defaultAuthority: 'Betterway Legal & PDPL Governance',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Executed confidentiality agreement, PDPL borrower privacy pledge, and CBUAE ethics undertaking.',
  },
  {
    docKey: 'rera_broker_advisor_card',
    title: 'RERA / Broker Advisor Card',
    category: 'Licensing',
    defaultAuthority: 'DET / Regulatory Authority',
    mandatory: false,
    hasExpiry: true,
    guidance: 'Active broker/advisor registration card or bank DSA certification credential.',
  },
  {
    docKey: 'attested_education_certificates',
    title: 'Attested Education Certificates',
    category: 'Qualifications',
    defaultAuthority: 'UAE MOFAIC / University',
    mandatory: false,
    hasExpiry: false,
    guidance: 'MOFAIC-attested degree or diploma certificates required for skilled MOHRE visa classification.',
  },
  {
    docKey: 'medical_insurance_card',
    title: 'Medical Insurance Card',
    category: 'Insurance',
    defaultAuthority: 'DHA Approved Insurer',
    mandatory: true,
    hasExpiry: true,
    guidance: 'Active DHA-compliant employee medical insurance card and policy certificate.',
  },
  {
    docKey: 'bank_iban_wps_letter',
    title: 'Bank IBAN Letter (WPS)',
    category: 'Payroll',
    defaultAuthority: 'UAE Salary Bank',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Stamped IBAN confirmation letter and 9-digit bank routing code for MOHRE WPS (.SIF) payroll.',
  },
  {
    docKey: 'cv_background_verification',
    title: 'CV & Background Verification',
    category: 'Onboarding',
    defaultAuthority: 'Betterway HR Operations',
    mandatory: true,
    hasExpiry: false,
    guidance: 'Verified curriculum vitae, reference checks, and onboarding compliance sign-off.',
  },
] as const;
