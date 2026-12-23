import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import DOMPurify from 'dompurify';
import {
  Award,
  BadgeCheck,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Crown,
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  FolderLock,
  GraduationCap,
  IdCard,
  Image as ImageIcon,
  KeyRound,
  Landmark,
  Layers,
  Linkedin,
  Lock,
  Mail,
  MapPin,
  PhoneCall,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import type { BwRole } from '@shared/bw-staff-access';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_NAME,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import { canAccessRoutePath, type PermittedFolderSummary } from '@shared/rbac-matrix';
import type { VaultChecklistSlot } from '@shared/uae-company-standards';
import {
  buildZipArchiveBlob,
  fetchImageAsDataUrl,
  formatUaePhone,
  generateBusinessCardBackSvg,
  generateBusinessCardFrontSvg,
  generateCorporateEmailSignatureHtml,
  generateLinkedInBannerSvg,
  generateOfficeIdBadgeSvg,
  generateSquareAvatarSvg,
  generateStaffVCard,
  generateVideoBackdropSvg,
  getStaffVcardApiUrl,
  rasterizeSvgToPngBlob,
  type DigitalCardStaffProfile,
} from '@shared/assets/staff-digital-assets';
import { apiGet } from '../../lib/api';
import { useMeta } from '../../lib/meta';
import { useToast } from '../../lib/toast';
import {
  registerAvailableStaffPortraitSlugs,
  StaffPhoto,
} from '../../components/ui/staff-photo';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import {
  DocumentPreviewStudio,
  type StudioDocumentPayload,
} from '../../components/studio/DocumentPreviewStudio';
import { PageHeader, SectionCard } from '../../ui/kit';

interface OnboardingStaffProfile {
  id: number;
  empCode: string;
  slug: string;
  name: string;
  nameAr: string;
  email: string;
  role: BwRole;
  roleLabel: string;
  tier: string;
  scopeSummary: string;
  designation: string;
  department: string;
  phone: string;
  linkedin: string;
  bio: string;
  isOwner: boolean;
  effectivePermissionsCount: number;
  totalPermissionsCount: number;
  grantedPermissionKeys: string[];
  permittedFolders: PermittedFolderSummary[];
  avatarUrl: string | null;
  portraitUrl: string | null;
  thumbUrl: string | null;
}

interface MobileReleaseSummary {
  appName: string;
  packageId: string;
  version: string;
  build: number;
  iconUrl: string;
  apkDownloadPath: string;
  publicInstallPath: string;
  pwaUrl: string;
}

interface OnboardingKitsResponse {
  ok: boolean;
  canViewFullRoster: boolean;
  canViewOwnerPlaybook: boolean;
  me: OnboardingStaffProfile;
  roster: OnboardingStaffProfile[];
  availablePortraitSlugs: string[];
  companyStandards: {
    companyName: string;
    tradingName: string;
    detLicence: string;
    dulNumber: string;
    domain: string;
    osUrl: string;
    insideUrl: string;
    address: string;
    phone: string;
    email: string;
    feePolicy: string;
    dutySchedule: {
      summary: string;
      display12h: string;
      monFri: string;
      saturday: string;
      sunday: string;
      graceMinutes: number;
      timezone: string;
    };
    hrVaultChecklist: VaultChecklistSlot[];
    companyVaultChecklistCount: number;
    mobileApps: {
      betterwayOs: MobileReleaseSummary;
      betterwayInside: MobileReleaseSummary;
    };
  };
}

type StudioTabId = 'kit' | 'web' | 'mobile-os' | 'mobile-inside' | 'assets';
type KitTrackMode = 'seat' | 'staff-handbook' | 'owners-playbook';

interface RoleTrackBlueprint {
  reportingTo: string;
  slaTarget: string;
  primaryKpi: string;
  day1: string[];
  week1: string[];
  days306090: string[];
}

const ROLE_BLUEPRINTS: Record<BwRole, RoleTrackBlueprint> = {
  OWNER: {
    reportingTo: 'Both Co-Owners',
    slaTarget: 'Owner decisions within 4 hours · Bank escalations within 2 hours',
    primaryKpi: 'Brokerage Disbursal Volume, Net Commission Margin, Zero Regulatory / PDPL Breach',
    day1: [
      'Sign in with your company email, turn on two-step sign-in, and set up both phone apps.',
      'Look through Owner Home, Decisions and Company Overview.',
      'Check the staff accounts and what each role may open.',
      'Check that company email sign-in and the AI helper are connected.',
    ],
    week1: [
      'Review all 12 Corporate Licences (DET 1193921, DUL CC5804, FTA VAT TRN, MOHRE, GDRFA) in Company & Staff Documents Expiry Radar.',
      'Verify live CBUAE EIBOR rate sync & 24-bank spread matrix in Eligibility & Bank Offers and Website.',
      'Try one approval that needs both Owners: a seal request, a partner payout or a Master Log change.',
      'Download the Excel backup and open it once.',
    ],
    days306090: [
      'Day 30: Conduct monthly advisor conversion, bank turnaround, and 50/50 commission split review in Reports & Commissions.',
      'Day 60: Audit quarterly the VAT return, tax invoices and compliance records.',
      'Day 90: Execute quarterly institutional bank DSA review, team capacity planning, and practise restoring a backup.',
    ],
  },
  OFFICE_ADMIN: {
    reportingTo: 'Co-Owners / Managing Partners',
    slaTarget: 'Reception & Master Log Triage < 2 hrs · Daily Cashbook & Voucher Entry Same-Day',
    primaryKpi: '100% Reception Attendance Accuracy, Clean Tax Invoice / Expense Ledgers & Timely Master Log Proposals',
    day1: [
      'Activate @betterwaymortgages.ae login, turn on two-step sign-in in your profile, and upload mandatory HR documents in Company & Staff Documents.',
      'Check the reception poster and the reception check-in screen.',
      'Review UAE Office Duty Schedule (Mon–Fri 09:30–18:30 · Sat 10:00–16:00 GST · Sun Off) in Company Settings.',
      'Download personal NFC Metal card, Office ID Lanyard Badge, and paste Google Workspace HTML Email Signature.',
    ],
    week1: [
      'Practice logging VAT-recoverable office expenses & supplier tax receipts in Expenses.',
      'Prepare a practice tax invoice in English and Arabic in the Invoice Design.',
      'Submit a Master Log change proposal for both Co-Owners to check.',
      'Issue & verify staff Digital Business Cards and 40 corporate letter templates.',
    ],
    days306090: [
      'Day 30: Own daily reception attendance reconciliation, bank mail dispatch triage, and client portal resets.',
      'Day 60: Coordinate monthly 50/50 advisor commission statements and check the monthly Excel backup.',
      'Day 90: Complete Betterway Mortgage Academy certification and quarterly audit readiness checklist.',
    ],
  },
  TEAM_MANAGER: {
    reportingTo: 'Co-Owners / Managing Partners',
    slaTarget: 'Inbound Lead Assignment < 15 mins · Complex Structuring & 3-Bank Proposal Review < 4 hrs',
    primaryKpi: 'Team Pre-Approval-to-FOL Conversion %, Disbursal Target Achievement & Partner Broker Growth',
    day1: [
      'Sign in to Betterway OS Web, install the Betterway OS and Betterway Inside mobile apps, and turn on two-step sign-in.',
      'Upload mandatory UAE HR & DET/brokerage credentials in Company & Staff Documents.',
      'Review CRM Permanent BW-REF Ledger, lead routing rules, and Pipeline All Mortgage Cases (12 steps).',
      'Install personal Google Workspace HTML Email Signature, LinkedIn Banner, and NFC Metal Digital Card.',
    ],
    week1: [
      'Run stressed CBUAE 50% DBR & LTV structuring with custom underwriting overrides in Eligibility & Bank Offers.',
      'Coach advisors on Cold Calling conversion into permanent BW-REF borrower files.',
      'Audit 18-Document CBUAE Client Vault are complete, and check who private clients are assigned to.',
      'Onboard & review active real estate referral partners in Partner Agents.',
    ],
    days306090: [
      'Day 30: Drive daily Dashboard Team Today stand-ups, zero overdue follow-ups, and 100% 3-bank proposal quality.',
      'Day 60: Complete all 16 Niche Demo Scenarios and lead weekly team case clinics via Team Meetings.',
      'Day 90: Achieve Betterway Academy Capstone Certification and hit quarterly team disbursal & partner referral targets.',
    ],
  },
  OPERATIONS_MANAGER: {
    reportingTo: 'Co-Owners / Managing Partners',
    slaTarget: 'Bank application < 4 hrs of Complete Vault · Valuation / FOL / DLD Milestone Updates Same-Day',
    primaryKpi: 'Bank Turnaround Days (Login -> Pre-Approval -> FOL -> Disbursal) & Zero Document Rejection Rework',
    day1: [
      'Activate @betterwaymortgages.ae workspace, turn on two-step sign-in, and sign in to Betterway Inside for team calls.',
      'Upload mandatory HR documents to Company & Staff Documents and download Office ID Badge & Google Workspace signature.',
      'Inspect the five tabs of Mortgage Applications, Client Vault 18-Doc CBUAE checklist, and Pipeline.',
      'Review live 24-bank EIBOR rate matrices and bank submission templates.',
    ],
    week1: [
      'Verify & approve/reject 18-Doc CBUAE borrower packs in Client Vault prior to bank portal submission.',
      'Order & log panel property valuations, tracking shortfalls and re-valuation appeals.',
      'Coordinate Final Offer Letters, developer NOCs, and manager cheques.',
      'Manage Dubai Land Department Trustee transfer bookings through final disbursal.',
    ],
    days306090: [
      'Day 30: Maintain < 4-hour bank login SLA across all 24 UAE Conventional & Islamic banking partners.',
      'Day 60: Audit Company & Staff Document Vault Expiry Radar for zero expired bank DSA or HR files.',
      'Day 90: Earn Betterway Academy Capstone Certificate and optimize bank-by-bank FOL-to-disbursal cycle times.',
    ],
  },
  HR_MANAGER: {
    reportingTo: 'Co-Owners / Managing Partners',
    slaTarget: 'New-Hire Onboarding Kit & Vault Setup Day 1 · Zero Visa/EID Expiry Breach · WPS (.SIF) by 28th',
    primaryKpi: '100% MOHRE / GDRFA / DHA Compliance, Staff Vault Completion % & Academy Certification Rate',
    day1: [
      'Sign in via @betterwaymortgages.ae, turn on two-step sign-in, and review the staff files in Team.',
      'Inspect Company & Staff Documents Staff HR Document Vault (11 statutory UAE slots per employee) & Unified Expiry Radar.',
      'Check the reception check-in screen & UAE Duty Schedule (Mon–Fri 09:30–18:30 · Sat 10:00–16:00 GST).',
      'Export your personal Digital Asset Suite from Tab 5 and configure Gmail signature.',
    ],
    week1: [
      'Verify Emirates ID, UAE Residence Visa, Passport, MOHRE Contract, Medical Card & WPS IBAN letters for every seat.',
      'Prepare the monthly salary file (WPS) and run UAE Art. 51 EOSB calculations in Team.',
      'Issue personalized Onboarding Kits & Printable Office ID Lanyard Badges from Onboarding kits for all active staff.',
      'Generate official HR employment certificates & NOC letters using the 40-template Letters & Templates.',
    ],
    days306090: [
      'Day 30: Achieve 100% verified green status across all 11 mandatory HR document slots per employee.',
      'Day 60: Clear all 60/90-day Expiry Radar renewals ahead of statutory deadlines and track Academy completion.',
      'Day 90: Conduct 6-month probation reviews, annual leave ledger audits, and PDPL confidentiality refreshers.',
    ],
  },
  IT_MARKETING: {
    reportingTo: 'Co-Owners / Managing Partners',
    slaTarget: 'Website Rate & Campaign Publishing < 1 hr · Website enquiries and Social Media checked daily',
    primaryKpi: 'Inbound Verified Borrower Leads, 7-Platform Team Social Compliance & Zero Brand Governance Drift',
    day1: [
      'Activate @betterwaymortgages.ae account, turn on two-step sign-in, and upload HR onboarding documents in Company & Staff Documents.',
      'Inspect 6-Tab Website CMS Studio managing betterwaymortgages.ae banners, rates, SEO & team directory.',
      'Review Integrations (Google Workspace, AI helper, WhatsApp and website enquiries).',
      'Download personal Digital Asset Suite (NFC Card, LinkedIn Banner, Video Backdrop & Gmail HTML Signature).',
    ],
    week1: [
      'Sync live CBUAE EIBOR & 24-bank featured mortgage products to betterwaymortgages.ae.',
      'Publish a team post pack in Social Media and review advisor video/reel submissions.',
      'Test smart bulk CSV / WhatsApp lead imports into CRM (each new lead gets its BW-REF number).',
      'Check that the apps install from Mobile Apps, the Betterway OS page and the Betterway Inside page.',
    ],
    days306090: [
      'Day 30: Maintain brand consistency (DET 1193921 · DUL CC5804 · AED 0 Residential Client Fee).',
      'Day 60: Optimize organic & campaign lead-to-eligibility conversion funnels with Sales Team Manager.',
      'Day 90: Complete Betterway Academy Certification and the quarterly security and data protection review.',
    ],
  },
  ADVISOR: {
    reportingTo: 'Sales Team Manager & Co-Owners',
    slaTarget: 'New Lead First Contact < 15 mins · CBUAE Eligibility & 3-Bank Proposal < 2 hrs · Daily Follow-Ups 100%',
    primaryKpi: 'Monthly Disbursed Mortgage Volume (AED), Lead-to-FOL Conversion % & 5-Star Client Advocacy',
    day1: [
      'Sign in with @betterwaymortgages.ae on Web, the Betterway OS app and the Betterway Inside app.',
      'Turn off battery saving for Betterway Inside, so team calls and lead alerts ring when the phone is locked.',
      'Upload your 11 UAE HR documents in Company & Staff Documents (Passport, Visa, Emirates ID, MOHRE Contract, Signed NDA, WPS IBAN).',
      'Download your NFC Metal Card, LinkedIn Cover, Video Backdrop, Office ID Badge & paste your Gmail HTML Signature.',
    ],
    week1: [
      'Work assigned outbound queues in Cold Calling and convert qualified prospects into permanent BW-REF leads.',
      'Run CBUAE 50% DBR & LTV stress checks and export 3-Bank Branded Proposals (with Blind Mode) in Eligibility & Bank Offers.',
      'Send clients their secure upload link to collect the 18-Document CBUAE borrower pack.',
      'Practice all 12 UAE Mortgage Calculators and walk through 16 Demo Scenarios.',
    ],
    days306090: [
      'Day 30: Log 100% of daily borrower touches in Advisor Desk, GPS field meetings in Field Visits, and 7-app posts in Social Media.',
      'Day 60: Advance active BW-REF files cleanly from Pre-Approval through Valuation, FOL, NOC, and DLD Trustee Transfer.',
      'Day 90: Pass all Betterway Mortgage Academy modules, earn your Capstone Certificate, and hit monthly AED disbursal targets.',
    ],
  },
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const svgToDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function OnboardingKitsPage() {
  const { rbacPermissions, isOwner, openEntities } = useMeta();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [data, setData] = useState<OnboardingKitsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const initialTab = ((): StudioTabId => {
    const t = searchParams.get('tab');
    if (t === 'kit' || t === 'web' || t === 'mobile-os' || t === 'mobile-inside' || t === 'assets') return t;
    return 'kit';
  })();

  const [activeTab, setActiveTab] = useState<StudioTabId>(initialTab);
  const [trackMode, setTrackMode] = useState<KitTrackMode>('seat');
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);

  // Checklists & search
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});
  const [webGuideQuery, setWebGuideQuery] = useState('');

  // Digital assets & QR state
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [vcardQrUrl, setVcardQrUrl] = useState('');
  const [osAppQrUrl, setOsAppQrUrl] = useState('');
  const [insideAppQrUrl, setInsideAppQrUrl] = useState('');
  const [busyAssetKey, setBusyAssetKey] = useState<string | null>(null);
  const [copiedSig, setCopiedSig] = useState(false);

  // DocumentPreviewStudio modal
  const [studioDoc, setStudioDoc] = useState<StudioDocumentPayload | null>(null);

  const loadKits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<OnboardingKitsResponse>('/api/v1/onboarding-kits');
      if (res?.ok) {
        if (Array.isArray(res.availablePortraitSlugs)) {
          registerAvailableStaffPortraitSlugs(res.availablePortraitSlugs);
        }
        setData(res);

        // Deep-link resolution (?userId= | ?slug= | ?email= | ?mode=)
        const qMode = searchParams.get('mode');
        if (qMode === 'staff-handbook') {
          setTrackMode('staff-handbook');
        } else if (qMode === 'owners-playbook' && res.canViewOwnerPlaybook) {
          setTrackMode('owners-playbook');
        }

        const qUserId = Number(searchParams.get('userId') || 0);
        const qSlug = (searchParams.get('slug') || '').trim().toLowerCase();
        const qEmail = (searchParams.get('email') || '').trim().toLowerCase();

        const matched =
          res.roster.find((m) => qUserId > 0 && m.id === qUserId) ||
          res.roster.find((m) => qSlug && m.slug.toLowerCase() === qSlug) ||
          res.roster.find((m) => qEmail && m.email.toLowerCase() === qEmail) ||
          res.me;

        setSelectedUserId((prev) => {
          if (qUserId || qSlug || qEmail) return matched.id;
          if (prev && res.roster.some((m) => m.id === prev)) return prev;
          return res.me.id;
        });
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [searchParams, toast]);

  useEffect(() => {
    void loadKits();
  }, [loadKits]);

  const handleTabChange = (nextTab: StudioTabId) => {
    setActiveTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const selectedMember = useMemo<OnboardingStaffProfile | null>(() => {
    if (!data) return null;
    if (!data.canViewFullRoster) return data.me;
    return data.roster.find((m) => m.id === selectedUserId) || data.me;
  }, [data, selectedUserId]);

  // Persist interactive checklist ticks per seat in localStorage
  const checklistStorageKey = useMemo(
    () => `bwos_onb_checks_${trackMode}_${selectedMember?.id ?? 'me'}`,
    [trackMode, selectedMember?.id],
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(checklistStorageKey);
      setCheckedTasks(raw ? (JSON.parse(raw) as Record<string, boolean>) : {});
    } catch {
      setCheckedTasks({});
    }
  }, [checklistStorageKey]);

  const toggleTask = (taskKey: string) => {
    setCheckedTasks((prev) => {
      const next = { ...prev, [taskKey]: !prev[taskKey] };
      try {
        window.localStorage.setItem(checklistStorageKey, JSON.stringify(next));
      } catch {
        /* ignore storage quota */
      }
      return next;
    });
  };

  // Load inline base64 portrait for zero-taint SVG/PNG assets whenever selectedMember changes
  useEffect(() => {
    let cancelled = false;
    const url = selectedMember?.avatarUrl || null;
    if (!url) {
      setPhotoDataUrl(null);
      return;
    }
    fetchImageAsDataUrl(url).then((dataUri) => {
      if (!cancelled) setPhotoDataUrl(dataUri);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedMember?.avatarUrl, selectedMember?.id]);

  // Generate scannable QR codes for vCard, Betterway OS APK, and Betterway Inside APK
  useEffect(() => {
    if (!selectedMember) return;
    let cancelled = false;
    const vcardUrl = getStaffVcardApiUrl(selectedMember.slug);
    QRCode.toDataURL(vcardUrl, {
      width: 260,
      margin: 1,
      color: { dark: '#070E1A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((u) => {
        if (!cancelled) setVcardQrUrl(u);
      })
      .catch(() => {
        if (!cancelled) setVcardQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMember]);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    const origin = typeof window !== 'undefined' ? window.location.origin : data.companyStandards.osUrl;
    const osInstallUrl = `${origin}${data.companyStandards.mobileApps.betterwayOs.publicInstallPath}`;
    const insideInstallUrl = `${origin}${data.companyStandards.mobileApps.betterwayInside.publicInstallPath}`;

    QRCode.toDataURL(osInstallUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#070E1A', light: '#FFFFFF' },
    })
      .then((u) => {
        if (!cancelled) setOsAppQrUrl(u);
      })
      .catch(() => {});

    QRCode.toDataURL(insideInstallUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#070E1A', light: '#FFFFFF' },
    })
      .then((u) => {
        if (!cancelled) setInsideAppQrUrl(u);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [data]);

  const assetProfile = useMemo<DigitalCardStaffProfile | null>(() => {
    if (!selectedMember) return null;
    return {
      slug: selectedMember.slug,
      name: selectedMember.name,
      nameAr: selectedMember.nameAr || undefined,
      designation: selectedMember.designation,
      department: selectedMember.department,
      empCode: selectedMember.empCode,
      role: selectedMember.role,
      tier: selectedMember.tier,
      email: selectedMember.email,
      phone: selectedMember.phone,
      linkedin: selectedMember.linkedin || undefined,
      bio: selectedMember.bio || undefined,
      avatarUrl: selectedMember.avatarUrl,
      photoDataUrl,
    };
  }, [selectedMember, photoDataUrl]);

  const squareAvatarSvg = useMemo(
    () => (assetProfile ? generateSquareAvatarSvg(assetProfile, 'nfc-metal') : ''),
    [assetProfile],
  );
  const metalFrontSvg = useMemo(
    () => (assetProfile ? generateBusinessCardFrontSvg(assetProfile, 'nfc-metal') : ''),
    [assetProfile],
  );
  const metalBackSvg = useMemo(
    () => (assetProfile ? generateBusinessCardBackSvg(assetProfile, vcardQrUrl, 'nfc-metal') : ''),
    [assetProfile, vcardQrUrl],
  );
  const cottonFrontSvg = useMemo(
    () => (assetProfile ? generateBusinessCardFrontSvg(assetProfile, 'executive-cotton') : ''),
    [assetProfile],
  );
  const cottonBackSvg = useMemo(
    () => (assetProfile ? generateBusinessCardBackSvg(assetProfile, vcardQrUrl, 'executive-cotton') : ''),
    [assetProfile, vcardQrUrl],
  );
  const linkedInSvg = useMemo(
    () => (assetProfile ? generateLinkedInBannerSvg(assetProfile, 'nfc-metal') : ''),
    [assetProfile],
  );
  const videoBackdropSvg = useMemo(
    () => (assetProfile ? generateVideoBackdropSvg(assetProfile, 'nfc-metal') : ''),
    [assetProfile],
  );
  const officeBadgeSvg = useMemo(
    () => (assetProfile ? generateOfficeIdBadgeSvg(assetProfile, vcardQrUrl, 'nfc-metal') : ''),
    [assetProfile, vcardQrUrl],
  );
  const emailSigHtml = useMemo(
    () => (assetProfile ? generateCorporateEmailSignatureHtml(assetProfile) : ''),
    [assetProfile],
  );

  const effectiveRoleForTrack: BwRole = useMemo(() => {
    if (trackMode === 'owners-playbook' && data?.canViewOwnerPlaybook) return 'OWNER';
    if (trackMode === 'staff-handbook') return 'ADVISOR';
    return selectedMember?.role || 'ADVISOR';
  }, [trackMode, data?.canViewOwnerPlaybook, selectedMember?.role]);

  const blueprint = ROLE_BLUEPRINTS[effectiveRoleForTrack] || ROLE_BLUEPRINTS.ADVISOR;

  const showOwnerGovernanceTrack = Boolean(
    data?.canViewOwnerPlaybook &&
      (trackMode === 'owners-playbook' || (trackMode === 'seat' && selectedMember?.isOwner)),
  );

  const totalPermittedDesks = useMemo(() => {
    if (!selectedMember) return 0;
    const uniquePaths = new Set<string>();
    for (const f of selectedMember.permittedFolders) {
      for (const d of f.desks) uniquePaths.add(d.path);
    }
    return uniquePaths.size;
  }, [selectedMember]);

  // -------------------------------------------------------------------------
  // Export Personalized Onboarding Kit / Operating Guides in DocumentPreviewStudio
  // -------------------------------------------------------------------------
  function openOnboardingKitDocument() {
    if (!data || !selectedMember) return;
    const std = data.companyStandards;
    const isHandbook = trackMode === 'staff-handbook';
    const isOwnerBook = trackMode === 'owners-playbook' && data.canViewOwnerPlaybook;

    const docTitle = isOwnerBook
      ? 'Co-Owners Sovereign Governance & Operating Playbook'
      : isHandbook
        ? 'Master Staff Onboarding & Operating Handbook'
        : `Personalized Role Onboarding Kit — ${selectedMember.name}`;

    const sections: StudioDocumentPayload['sections'] = [
      {
        id: 'onb_identity',
        title: '1. Seat Profile, Reporting & UAE Statutory Office Duty Schedule',
        type: 'kv',
        kv: [
          { label: 'Assigned Name', value: isHandbook ? 'All Betterway Corporate Staff' : selectedMember.name },
          { label: 'Employee Code & Role Tier', value: `${selectedMember.empCode} · ${selectedMember.roleLabel} (${selectedMember.tier})` },
          { label: 'Designation & Department', value: `${selectedMember.designation} · ${selectedMember.department}` },
          { label: 'Corporate Workspace Email', value: selectedMember.email },
          { label: 'Direct UAE Mobile', value: formatUaePhone(selectedMember.phone) },
          { label: 'Direct Reporting Line', value: blueprint.reportingTo },
          { label: 'Operational SLA Standard', value: blueprint.slaTarget },
          { label: 'UAE Duty Timings (GST)', value: `${std.dutySchedule.summary} (${std.dutySchedule.graceMinutes}m Grace Window)` },
          { label: 'Corporate Regulatory Lock', value: `${std.companyName} · DET Licence ${std.detLicence} · DUL ${std.dulNumber}` },
        ],
      },
      {
        id: 'onb_day1_week1_90',
        title: '2. Day 1, Week 1 & Day 30-60-90 Execution Checklist',
        type: 'bullets',
        bullets: [
          ...blueprint.day1.map((s) => `[DAY 1] ${s}`),
          ...blueprint.week1.map((s) => `[WEEK 1] ${s}`),
          ...blueprint.days306090.map((s) => `[30-60-90] ${s}`),
        ],
      },
      {
        id: 'onb_hr_vault',
        title: '3. Required UAE Staff HR Vault Uploads',
        type: 'table',
        headers: ['Document Title', 'Category', 'Issuing Authority', 'Requirement', 'Expiry Tracked'],
        rows: std.hrVaultChecklist.map((slot) => [
          slot.title,
          slot.category,
          slot.defaultAuthority,
          slot.mandatory ? 'Mandatory' : 'Role-Applicable',
          slot.hasExpiry ? '30/60/90-Day Radar' : 'Permanent Record',
        ]),
      },
      {
        id: 'onb_rbac_desks',
        title: `4. Your desks in Betterway OS (${selectedMember.effectivePermissionsCount}/${selectedMember.totalPermissionsCount} permissions)`,
        type: 'table',
        headers: ['Sidebar Folder', 'Desk Count', 'Authorized Workbenches'],
        rows: selectedMember.permittedFolders.map((f) => [
          f.title,
          String(f.deskCount),
          f.desks.map((d) => d.label).join(', '),
        ]),
      },
      {
        id: 'onb_apps',
        title: '5. Phone apps and web address',
        type: 'kv',
        kv: [
          { label: 'Betterway OS (Web)', value: std.osUrl },
          {
            label: 'Mobile App 1 — Betterway OS',
            value: `${std.osUrl}/get-app`,
          },
          {
            label: 'Mobile App 2 — Betterway Inside',
            value: `${std.osUrl}/get-inside`,
          },
          { label: 'Client Fee Policy', value: std.feePolicy },
        ],
      },
    ];

    if (showOwnerGovernanceTrack) {
      sections.splice(1, 0, {
        id: 'onb_owner_sovereign',
        title: 'For the Co-Owners only',
        type: 'bullets',
        bullets: [
          'Approvals by both Owners: deleting records, partner payouts, company seals, Master Log changes and withdrawals.',
          'Private clients: a separate list that only the Owners can open.',
          'Staff accounts: change names, emails, titles, roles and passwords; the person is signed out at once.',
          'Roles and access: set what each role may open, and allow or block a single person.',
          'Connections: company email sign-in, the AI helper and other services.',
          'Company & Staff Document Vault: 12 corporate licences + 11 HR files per employee monitored by 30/60/90-day Unified Expiry Radar.',
          'VAT return, tax invoices and Excel backups.',
        ],
      });
    }

    setStudioDoc({
      title: docTitle,
      subtitle: `${std.companyName} · Onboarding and Working Guide`,
      docCategory: 'People Operations & Corporate Onboarding',
      referenceCode: `BW-ONB-${selectedMember.empCode}`,
      issueDate: new Date().toISOString().slice(0, 10),
      clientName: isHandbook ? 'Betterway Corporate Team' : `${selectedMember.name} (${selectedMember.designation})`,
      clientEmail: selectedMember.email,
      clientPhone: formatUaePhone(selectedMember.phone),
      advisorName: std.companyName,
      advisorTitle: `DET Licence ${std.detLicence} · DUL ${std.dulNumber} · ${std.domain}`,
      executiveSummary: `Onboarding pack for ${selectedMember.name} (${selectedMember.empCode} · ${selectedMember.roleLabel}). Governs UAE statutory duty schedule (${std.dutySchedule.summary}), mandatory HR Vault uploads, the desks this person may open, and how we use the web and phone apps.`,
      metrics: [
        { label: 'Employee Code', value: selectedMember.empCode },
        { label: 'Role Tier', value: selectedMember.role },
        { label: 'Authorized Desks', value: `${totalPermittedDesks} Desks` },
        { label: 'Saturday Duty', value: '10:00–16:00 GST' },
      ],
      sections,
      showSignatureBlock: true,
    });
  }

  // -------------------------------------------------------------------------
  // Digital Asset Download Actions
  // -------------------------------------------------------------------------
  function downloadSvg(svg: string, filename: string) {
    triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
    toast.success(`Downloaded ${filename}`);
  }

  async function downloadPng(key: string, svg: string, width: number, height: number, filename: string) {
    setBusyAssetKey(key);
    try {
      const blob = await rasterizeSvgToPngBlob(svg, width, height);
      triggerBlobDownload(blob, filename);
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PNG export failed');
    } finally {
      setBusyAssetKey(null);
    }
  }

  function downloadVcf() {
    if (!assetProfile) return;
    const vcf = generateStaffVCard(assetProfile);
    triggerBlobDownload(new Blob([vcf], { type: 'text/vcard;charset=utf-8' }), `${assetProfile.slug}.vcf`);
    toast.success(`Downloaded ${assetProfile.slug}.vcf`);
  }

  function downloadSignatureHtml() {
    if (!assetProfile || !emailSigHtml) return;
    triggerBlobDownload(
      new Blob([emailSigHtml], { type: 'text/html;charset=utf-8' }),
      `${assetProfile.slug}-google-workspace-signature.html`,
    );
    toast.success(`Downloaded ${assetProfile.slug}-google-workspace-signature.html`);
  }

  async function copySignatureHtml() {
    if (!emailSigHtml) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBlob = new Blob([emailSigHtml], { type: 'text/html' });
        const txtBlob = new Blob([emailSigHtml], { type: 'text/plain' });
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': txtBlob })]);
      } else {
        await navigator.clipboard.writeText(emailSigHtml);
      }
      setCopiedSig(true);
      toast.success('Rich HTML Email Signature copied — paste directly into Gmail / Google Workspace or Outlook');
      window.setTimeout(() => setCopiedSig(false), 2400);
    } catch {
      toast.error('Clipboard copy unavailable in this browser');
    }
  }

  async function downloadAllDigitalAssetsZip() {
    if (!assetProfile) return;
    setBusyAssetKey('all-zip');
    try {
      const slug = assetProfile.slug;
      const toUint8 = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

      const [
        avatarPng,
        metalFrontPng,
        metalBackPng,
        cottonFrontPng,
        cottonBackPng,
        linkedInPng,
        backdropPng,
        badgePng,
      ] = await Promise.all([
        rasterizeSvgToPngBlob(squareAvatarSvg, 1080, 1080).then(toUint8),
        rasterizeSvgToPngBlob(metalFrontSvg, 1050, 662).then(toUint8),
        rasterizeSvgToPngBlob(metalBackSvg, 1050, 662).then(toUint8),
        rasterizeSvgToPngBlob(cottonFrontSvg, 1050, 662).then(toUint8),
        rasterizeSvgToPngBlob(cottonBackSvg, 1050, 662).then(toUint8),
        rasterizeSvgToPngBlob(linkedInSvg, 1584, 396).then(toUint8),
        rasterizeSvgToPngBlob(videoBackdropSvg, 1920, 1080).then(toUint8),
        rasterizeSvgToPngBlob(officeBadgeSvg, 662, 1050).then(toUint8),
      ]);

      const entries = [
        { name: `${slug}/01-${slug}-square-avatar-1080x1080.png`, data: avatarPng },
        { name: `${slug}/02-${slug}-nfc-metal-card-front.png`, data: metalFrontPng },
        { name: `${slug}/02-${slug}-nfc-metal-card-front.svg`, data: metalFrontSvg },
        { name: `${slug}/03-${slug}-nfc-metal-card-back-qr.png`, data: metalBackPng },
        { name: `${slug}/03-${slug}-nfc-metal-card-back-qr.svg`, data: metalBackSvg },
        { name: `${slug}/04-${slug}-executive-cotton-card-front.png`, data: cottonFrontPng },
        { name: `${slug}/04-${slug}-executive-cotton-card-back-qr.png`, data: cottonBackPng },
        { name: `${slug}/05-${slug}-linkedin-cover-1584x396.png`, data: linkedInPng },
        { name: `${slug}/06-${slug}-video-backdrop-1920x1080.png`, data: backdropPng },
        { name: `${slug}/07-${slug}-office-id-lanyard-badge.png`, data: badgePng },
        { name: `${slug}/07-${slug}-office-id-lanyard-badge.svg`, data: officeBadgeSvg },
        { name: `${slug}/08-${slug}-google-workspace-signature.html`, data: emailSigHtml },
        { name: `${slug}/09-${slug}.vcf`, data: generateStaffVCard(assetProfile) },
      ];

      // Include original studio DIFC portrait file when present
      if (selectedMember?.avatarUrl) {
        try {
          const pRes = await fetch(selectedMember.avatarUrl, { credentials: 'same-origin' });
          if (pRes.ok) {
            const pBytes = new Uint8Array(await pRes.arrayBuffer());
            const ext = selectedMember.avatarUrl.toLowerCase().endsWith('.webp') ? 'webp' : 'jpg';
            entries.unshift({ name: `${slug}/00-${slug}-studio-difc-portrait.${ext}`, data: pBytes });
          }
        } catch {
          /* ignore optional raw portrait fetch */
        }
      }

      const zipBlob = buildZipArchiveBlob(entries);
      triggerBlobDownload(zipBlob, `${slug}-betterway-digital-asset-kit.zip`);
      toast.success(`Downloaded complete ${slug}-betterway-digital-asset-kit.zip (${entries.length} files)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Digital asset bundle export failed');
    } finally {
      setBusyAssetKey(null);
    }
  }

  // -------------------------------------------------------------------------
  // Interactive Betterway OS (Web) Manual Chapters (Tab 2)
  // -------------------------------------------------------------------------
  const webGuideChapters = useMemo(
    () => [
      {
        id: 'signin-sso-qr',
        title: '1. Signing in',
        badge: 'Start here',
        link: '/profile',
        linkLabel: 'Open my profile →',
        steps: [
          'With your password: go to os.betterwaymortgages.ae and use your company email and password.',
          'With Google: choose Continue with Google and pick your company account.',
          'With your phone: on an office computer choose QR sign-in, scan the code with your phone and approve it there. Approve only a code you opened yourself.',
          'In your profile, turn on two-step sign-in and sign out a phone or computer you no longer use.',
        ],
      },
      {
        id: 'six-sidebar-folders',
        title: '2. The Sidebar: Your Day, the Pipeline Step by Step, Then the Company',
        badge: 'Pipeline Order',
        link: '/home',
        linkLabel: 'Open All Apps Launcher →',
        steps: [
          'My Day: Home (or Owner Home), Advisor Desk and My Team.',
          'Leads & Cases, in working order with each 12-stage number shown: All Mortgage Cases, 01 Cold Calling, 01 Leads, 02 Consultations, 02–03 Eligibility & Bank Offers, 03 Client Agreement & KFS, 04 Client Documents, 04 Bank Forms, 05–06 Mortgage Applications, 07 Valuations, 08 Final Offer (FOL), 09 Developer NOC, 10 Manager’s Cheques, 10 Property Transfer (DLD), 11 Commissions, 12 Fixed Rate Ending, then Cancelled Cases & Refunds.',
          'Company Operations: Decisions, Company Overview, Dashboard, Reports, Calendar, Betterway Inside, Team Meetings, Automations, Partner Agents, Website, Social Media, Agreements, Company Records & Delete Requests.',
          'HR & Team: Staff & Salaries, Positions, Attendance QR, Bank & Client Visits, Warnings & Notices, Company & Staff Documents, New Staff Guide & Brand Files, Digital Business Cards & Mortgage Academy.',
          'Accounts & Compliance: Tax Invoices, Invoice Design, Receipts, Payments, Bills, Expenses & Petty Cash, Bank Statement Matching, Profit & Loss and VAT, Owner Withdrawals & Client Checks (KYC / AML).',
          'Tools: Letters & Templates, Write a Letter, PDF & Scan Tools, All Files & E-Signatures, Mortgage Calculators, AI Assistant, My Lists & Mobile Apps. Settings: Company Settings, Staff Accounts, Roles & Access, Integrations, Change the Layout, Backups & Change History.',
          'Every desk appears once. You only see the desks your role can open.',
        ],
      },
      {
        id: 'permanent-bw-ref',
        title: '3. Unbroken Permanent Reference Number (BW-REF-YYYY-XXXXXX) End-to-End Thread',
        badge: 'Golden Thread',
        link: '/crm',
        linkLabel: 'Open CRM & BW-REF Ledger →',
        steps: [
          'Stage 1 — Cold Calling & Intake: Every qualified prospect gets one BW-REF number that stays with the client until the end.',
          'Stage 2 — CBUAE Eligibility & 2–3 Bank Proposal: Stress-test 50% DBR & LTV across 24 UAE banks and export a branded 2–3 bank comparison (with optional Blind Bank Mode).',
          'Stage 3 — Mortgage Application & 18-Doc Client Vault: Send clients their secure upload link, verify KYC/Salary/AECB/Property files, and dispatch bank info sheets.',
          'Stage 4 — 12-Step Pipeline to Property Transfer (DLD): Advance seamlessly through Pre-Approval, Panel Valuation, Final Offer Letter (FOL), Developer NOC, Manager’s Cheques & DLD Trustee Transfer.',
          'Stage 5 — Commission, Bilingual VAT Invoice & Client Care: Settle 50/50 advisor commission splits, issue 5% UAE VAT TRN tax invoices to the bank DSA, and transition the borrower to rate-reset Client Care.',
        ],
      },
      {
        id: 'studio-customise-ui',
        title: '4. Editing documents and the look of your screen',
        badge: 'Documents',
        link: '/customise-ui',
        linkLabel: 'Open Change the Layout →',
        steps: [
          'Every proposal, calculator sheet and letter opens in a preview. Click any text to edit it, and hide or show logos, headers, notes and signatures.',
          'Blind Proposal Mode: Mask bank names as "Tier-1 UAE Bank A / B / C" when presenting initial rate structures before mandate sign-off.',
          'Save it as PDF or Word, print it, or copy a short summary for WhatsApp.',
          'Change the Layout: Switch between light and dark, toggle English LTR / Arabic RTL, and pin favorite desks.',
        ],
      },
      {
        id: 'rates-calculators',
        title: '5. Live CBUAE / EIBOR Rates & 12 UAE Mortgage Calculators',
        badge: '24 UAE Banks',
        link: '/calculators',
        linkLabel: 'Open 12 Calculators →',
        steps: [
          'EIBOR rates are updated every working day.',
          '12 Specialized Calculators: Standard EMI, CBUAE Max Loan by 50% DBR, Upfront DLD & Trustee Closing Costs, Buyout / Refinance Break-Even, Early Settlement Cap, Islamic Murabaha/Ijara, Equity Release, Overpayment, Offset, Rent-vs-Buy, Commercial & Multi-Currency FX.',
          '16 Niche Demo Scenarios: Pre-built resident, non-resident, self-employed, golden-visa, and rescue case studies that launch directly into Eligibility & Bank Offers.',
        ],
      },
      {
        id: 'client-and-company-vaults',
        title: '6. 18-Doc CBUAE Client Vault vs Company & Staff Document Vault',
        badge: 'Documents',
        link: '/company-vault',
        linkLabel: 'Open Company & Staff Documents →',
        steps: [
          '18-Doc CBUAE Client Vault: Manages borrower Passport, Visa, Emirates ID, Salary Certificate, 6-Month Bank Statements, Pay Slips, AECB Credit Report, Liability Letters, Title Deed & MOU.',
          'Company & Staff Document Vault: Houses the 12 statutory UAE corporate licences (DET 1193921, DUL CC5804, MOA, FTA VAT TRN, MOHRE, GDRFA, Commercial Lease, CBUAE/DSA, Chamber, Bank Mandate, Insurance, Stamp Pack) plus 11 HR files per employee.',
          'Unified Expiry Radar: Colour-coded Expired / 30-Day / 60-Day / 90-Day countdown alerts prevent any corporate licence or staff visa/EID lapse.',
        ],
      },
      {
        id: 'ai-omni-pdpl',
        title: '7. Betterway AI',
        badge: 'Private',
        link: '/ai',
        linkLabel: 'Open Betterway AI →',
        steps: [
          'Ask about bank rules, compare offers, or draft letters in English and Arabic.',
          'ID numbers, passport numbers, bank account numbers, phone numbers and emails are removed before a question is answered. Still, do not type a client’s name.',
        ],
      },
      {
        id: 'social-and-academy',
        title: '8. Social Media (7 Platforms) & Betterway Mortgage Academy Certification',
        badge: 'Growth & Cert',
        link: '/social-media',
        linkLabel: 'Open Social Media →',
        steps: [
          'Social Media: Copy approved campaign captions, publish across LinkedIn, Instagram, TikTok, YouTube, Facebook, X & Snapchat, mark each platform posted, and submit advisor video reels for compliance approval.',
          'Betterway Mortgage Academy: Complete CBUAE regulatory video masterclasses, download presentation decks, pass the short tests, and earn your certificate.',
        ],
      },
    ],
    [],
  );

  const filteredWebChapters = useMemo(() => {
    const q = webGuideQuery.trim().toLowerCase();
    if (!q) return webGuideChapters;
    return webGuideChapters.filter((c) =>
      [c.title, c.badge, ...c.steps].join(' ').toLowerCase().includes(q),
    );
  }, [webGuideChapters, webGuideQuery]);

  const std = data?.companyStandards;
  const osApp = std?.mobileApps.betterwayOs;
  const insideApp = std?.mobileApps.betterwayInside;

  return (
    <CorporatePageTransition className="space-y-5 min-w-0">
      <div data-testid="onboarding-kits-page" className="space-y-5 min-w-0">
        <PageHeader
          eyebrow="Welcome to Betterway"
          title="Onboarding and brand kits"
          subtitle={`A welcome guide for each role, how to use the web and phone apps, and your personal card, badge and signature · DET ${BW_DET_LICENCE} · DUL ${BW_DUL_NUMBER}.`}
          badge={<StatusPill label="Always up to date" tone="emerald" />}
          actions={
            <div className="flex flex-wrap gap-2">
              <CorporateActionButton
                variant="gold"
                size="sm"
                icon={<Printer className="w-3.5 h-3.5" />}
                onClick={openOnboardingKitDocument}
                data-testid="export-onboarding-kit-btn"
              >
                Export Onboarding Kit (PDF / Word)
              </CorporateActionButton>
              <CorporateActionButton
                variant="secondary"
                size="sm"
                loading={loading}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void loadKits()}
              >
                Refresh Live Roster
              </CorporateActionButton>
            </div>
          }
        />

        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricTile
            label={trackMode === 'seat' ? 'Active Kit Profile' : 'Active Handbook Track'}
            value={
              trackMode === 'owners-playbook'
                ? 'Owners Playbook'
                : trackMode === 'staff-handbook'
                  ? 'Staff Handbook'
                  : selectedMember?.empCode || '—'
            }
            hint={
              trackMode === 'seat'
                ? `${selectedMember?.name || 'Loading…'} · ${selectedMember?.roleLabel || ''}`
                : 'Betterway Mortgage Broker L.L.C'
            }
            tone="navy"
          />
          <MetricTile
            label="UAE Duty Schedule"
            value="Mon–Sat"
            hint={std?.dutySchedule.summary || 'Mon–Fri 09:30–18:30 · Sat 10:00–16:00 GST · Sun Closed'}
            tone="emerald"
          />
          <MetricTile
            label="Desks you can open"
            value={`${totalPermittedDesks} Desks`}
            hint={
              selectedMember
                ? `${selectedMember.effectivePermissionsCount}/${selectedMember.totalPermissionsCount} permissions`
                : 'Set by the Owners'
            }
            tone="gold"
          />
          <MetricTile
            label="Corporate Licences"
            value={`DET ${std?.detLicence || BW_DET_LICENCE}`}
            hint={`DUL ${std?.dulNumber || BW_DUL_NUMBER} · ${std?.domain || BW_COMPANY_PRIMARY_WEBSITE}`}
            tone="default"
          />
        </div>

        {/* Person & Handbook Track Switcher */}
        <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface,#FFFFFF)] p-4 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-6 space-y-1.5 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#0E6954]">
                Onboarding Track Mode
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="track-mode-seat"
                  onClick={() => setTrackMode('seat')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                    trackMode === 'seat'
                      ? 'bg-[#0E6954] text-white border-[#0E6954]'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  Personalized Seat Kit
                </button>
                <button
                  type="button"
                  data-testid="track-mode-handbook"
                  onClick={() => setTrackMode('staff-handbook')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                    trackMode === 'staff-handbook'
                      ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  Master Staff Handbook
                </button>
                {data?.canViewOwnerPlaybook && (
                  <button
                    type="button"
                    data-testid="track-mode-owners"
                    onClick={() => setTrackMode('owners-playbook')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all inline-flex items-center gap-1.5 ${
                      trackMode === 'owners-playbook'
                        ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158] shadow-sm'
                        : 'bg-[#D7B158]/15 text-[#8A6518] dark:text-[#ECD9A2] border-[#D7B158]/40'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5" />
                    Owners Sovereign Playbook
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 min-w-0">
              {data?.canViewFullRoster ? (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--bwos-muted,#516075)] mb-1">
                    Owner / HR Team Seat Switcher ({data.roster.length} Active DB Seats)
                  </label>
                  <select
                    data-testid="onboarding-person-switcher"
                    value={selectedMember?.id ?? ''}
                    onChange={(e) => {
                      setSelectedUserId(Number(e.target.value));
                      setTrackMode('seat');
                    }}
                    className="w-full h-10 px-3 rounded-xl text-xs font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.15))]"
                  >
                    {data.roster.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} — {m.designation} ({m.empCode} · {m.email})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div
                  data-testid="onboarding-self-locked-badge"
                  className="p-2.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] flex items-center gap-2.5 text-xs"
                >
                  <Lock className="w-4 h-4 text-[#0E6954] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold truncate">
                      Your guide: {selectedMember?.name} ({selectedMember?.empCode})
                    </div>
                    <div className="text-[11px] text-[var(--bwos-muted,#516075)] truncate">
                      Shows only your own account and the desks you can open.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </SpotlightSurface>

        {/* 5-Tab Sovereign Studio Rail */}
        <AnimatedTabRail
          layoutIdPrefix="onboarding-kits-tabs"
          value={activeTab}
          onChange={handleTabChange}
          tabs={[
            {
              id: 'kit',
              label: '1. Role Onboarding Kit',
              icon: <UserCheck className="w-3.5 h-3.5" />,
            },
            {
              id: 'web',
              label: '2. Betterway OS (Web) Guide',
              icon: <BookOpen className="w-3.5 h-3.5" />,
            },
            {
              id: 'mobile-os',
              label: `3. Betterway OS App (v${osApp?.version || '4.11.1'})`,
              icon: <Smartphone className="w-3.5 h-3.5" />,
            },
            {
              id: 'mobile-inside',
              label: `4. Betterway Inside (v${insideApp?.version || '1.3.6'})`,
              icon: <PhoneCall className="w-3.5 h-3.5" />,
            },
            {
              id: 'assets',
              label: '5. Digital Asset Suite (7)',
              icon: <IdCard className="w-3.5 h-3.5" />,
              count: 7,
            },
          ]}
        />

        {/* ================================================================= */}
        {/* TAB 1: PERSONALIZED ROLE ONBOARDING KIT                           */}
        {/* ================================================================= */}
        {activeTab === 'kit' && selectedMember && (
          <div data-testid="onboarding-panel-kit" className="space-y-5 min-w-0">
            {/* Personalized Sovereign Welcome Card */}
            <SpotlightSurface className="rounded-2xl border border-[#D7B158]/40 bg-[linear-gradient(135deg,#070E1A,#0C1D2E)] text-white p-5 shadow-md">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 min-w-0">
                  <StaffPhoto
                    name={selectedMember.name}
                    email={selectedMember.email}
                    photo={selectedMember.avatarUrl}
                    size={76}
                    className="ring-2 ring-[#D7B158]/60"
                  />
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill label={selectedMember.empCode} tone="gold" />
                      <StatusPill label={selectedMember.tier} tone="emerald" />
                      <StatusPill label={selectedMember.roleLabel} tone="navy" />
                    </div>
                    <h2 className="text-xl sm:text-2xl font-bold leading-tight break-words">
                      {trackMode === 'owners-playbook'
                        ? 'Co-Owners Sovereign Governance Playbook'
                        : trackMode === 'staff-handbook'
                          ? `Master Staff Onboarding Handbook — ${BW_COMPANY_NAME}`
                          : `Welcome to ${BW_COMPANY_NAME}, ${selectedMember.name}`}
                    </h2>
                    <div className="text-xs text-[#B5C2D3] flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>{selectedMember.designation}</span>
                      <span>•</span>
                      <span className="font-mono text-[#ECD9A2] break-all">{selectedMember.email}</span>
                      <span>•</span>
                      <span className="font-mono">{formatUaePhone(selectedMember.phone)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    icon={<Printer className="w-3.5 h-3.5" />}
                    onClick={openOnboardingKitDocument}
                  >
                    Export Complete Kit (PDF / Word / Print)
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="secondary"
                    size="sm"
                    icon={<IdCard className="w-3.5 h-3.5" />}
                    onClick={() => handleTabChange('assets')}
                  >
                    Open My 7 Digital Assets →
                  </CorporateActionButton>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4 pt-4 border-t border-white/10 text-xs">
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[#ECD9A2] font-bold">
                    Direct Reporting &amp; Scope
                  </div>
                  <div className="font-semibold mt-1">{blueprint.reportingTo}</div>
                  <div className="text-[11px] text-white/70 mt-0.5">{selectedMember.department}</div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[#ECD9A2] font-bold">
                    Role SLA Commitments
                  </div>
                  <div className="font-semibold mt-1">{blueprint.slaTarget}</div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[#ECD9A2] font-bold">
                    UAE Office Duty Timings (GST)
                  </div>
                  <div className="font-semibold mt-1">
                    Mon–Fri 09:30–18:30 · Saturday 10:00–16:00 GST
                  </div>
                  <div className="text-[11px] text-white/70 mt-0.5">
                    Sunday Weekly Off · {std?.dutySchedule.graceMinutes || 15}-Min Grace · {BW_COMPANY_ADDRESS}
                  </div>
                </div>
              </div>
            </SpotlightSurface>

            {/* Dedicated Co-Owner Sovereign Governance Track (STRICTLY Owner-Only!) */}
            {showOwnerGovernanceTrack && (
              <SectionCard
                title="For the Co-Owners only"
                subtitle="Approvals, private clients, staff accounts, access, document expiry, VAT and backups"
                actions={<Crown className="w-4 h-4 text-[#D7B158]" />}
              >
                <div
                  data-testid="co-owner-governance-track"
                  className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs"
                >
                  {[
                    {
                      title: '1. Approvals by both Owners',
                      desc: 'Dual Co-Owner sign-off required for permanent deletions, partner agency payouts, corporate seal attachment, Master Log changes & withdrawals.',
                      to: '/decisions',
                      cta: 'Open →',
                    },
                    {
                      title: '2. Private clients',
                      desc: 'A separate list of confidential clients that only the Co-Owners can open.',
                      to: '/owner-suite',
                      cta: 'Open →',
                    },
                    {
                      title: '3. Staff accounts',
                      desc: 'Edit any seat display name, @betterwaymortgages.ae email, role, title & password anytime — Onboarding Kits & Digital Cards update live.',
                      to: '/admin/users',
                      cta: 'Open →',
                    },
                    {
                      title: '4. Roles and access',
                      desc: 'Set what each of the 7 roles may open, and allow or block a single person.',
                      to: '/admin/roles',
                      cta: 'Open →',
                    },
                    {
                      title: '5. Connections',
                      desc: 'Company email sign-in, the AI helper and other connected services.',
                      to: '/integrations',
                      cta: 'Open →',
                    },
                    {
                      title: '6. Company & Staff Documents Expiry Radar',
                      desc: '12 statutory UAE corporate licences (DET 1193921, DUL CC5804, VAT, MOHRE) + 11 staff HR files tracked at 30/60/90 days.',
                      to: '/company-vault',
                      cta: 'Open →',
                    },
                    {
                      title: '7. VAT return and tax invoices',
                      desc: 'Quarterly VAT return, tax invoices in English and Arabic, and matching of bank statements.',
                      to: '/finance/year-end',
                      cta: 'Open VAT 201 Desk →',
                    },
                    {
                      title: '8. Backups',
                      desc: 'A backup every night, and an Excel copy whenever you want one.',
                      to: '/admin/backup',
                      cta: 'Open →',
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="rounded-2xl border border-[#D7B158]/35 bg-[var(--bwos-surface-2,#F6F4EF)] p-3.5 flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1">
                        <div className="font-bold text-[var(--bwos-ink,#070E1A)]">{item.title}</div>
                        <p className="text-[11px] text-[var(--bwos-muted,#516075)] leading-relaxed">{item.desc}</p>
                      </div>
                      <Link to={item.to} className="text-[11px] font-bold text-[#0E6954] hover:underline">
                        {item.cta}
                      </Link>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {/* Day 1 / Week 1 / Day 30-60-90 Interactive Checklist */}
            <SectionCard
              title={`Day 1 · Week 1 · Day 30-60-90 Onboarding Roadmap (${selectedMember.roleLabel})`}
              subtitle="Tick milestones as you complete your Betterway Mortgage Broker L.L.C onboarding progression"
              actions={<CalendarClock className="w-4 h-4 text-[#0E6954]" />}
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                {[
                  { id: 'd1', title: 'Day 1 — Identity, Apps & Vault', badge: 'Day 1', items: blueprint.day1 },
                  { id: 'w1', title: 'Week 1 — Core Desk Execution', badge: 'Week 1', items: blueprint.week1 },
                  { id: 'd90', title: 'Day 30-60-90 — Mastery & Cert', badge: '30-60-90', items: blueprint.days306090 },
                ].map((col) => (
                  <div
                    key={col.id}
                    className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{col.title}</span>
                      <StatusPill label={col.badge} tone="emerald" />
                    </div>
                    <div className="space-y-2">
                      {col.items.map((step, idx) => {
                        const tKey = `${col.id}_${idx}`;
                        const done = Boolean(checkedTasks[tKey]);
                        return (
                          <label
                            key={tKey}
                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                              done
                                ? 'bg-[#0E6954]/10 border-[#0E6954]/35'
                                : 'bg-[var(--bwos-surface,#FFFFFF)] border-[var(--bwos-border,rgba(7,14,26,0.08))]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={done}
                              onChange={() => toggleTask(tKey)}
                              className="mt-0.5 accent-[#0E6954]"
                            />
                            <span className={`leading-relaxed ${done ? 'line-through opacity-75' : ''}`}>
                              {step}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>

            {/* Required HR Vault Uploads + Exact Desks you can open */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <div className="xl:col-span-6 min-w-0">
                <SectionCard
                  title={`Required UAE HR Vault Uploads (${std?.hrVaultChecklist.length || 11} Slots)`}
                  subtitle="Upload clear PDF/JPG scans in Company & Staff Documents for MOHRE, GDRFA, DHA & CBUAE compliance"
                  actions={
                    <Link to={`/company-vault?tab=staff&staffId=${selectedMember.id}`}>
                      <CorporateActionButton variant="primary" size="sm" icon={<FolderLock className="w-3.5 h-3.5" />}>
                        Open /company-vault →
                      </CorporateActionButton>
                    </Link>
                  }
                >
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1 text-xs">
                    {(std?.hrVaultChecklist || []).map((slot) => (
                      <div
                        key={slot.docKey}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold truncate">{slot.title}</div>
                          <div className="text-[11px] text-[var(--bwos-muted,#516075)] truncate">
                            {slot.category} · {slot.defaultAuthority}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <StatusPill
                            label={slot.mandatory ? 'Mandatory' : 'Role-Based'}
                            tone={slot.mandatory ? 'emerald' : 'navy'}
                          />
                          {slot.hasExpiry && <StatusPill label="Expiry Radar" tone="gold" />}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>
              </div>

              <div className="xl:col-span-6 min-w-0">
                <SectionCard
                  title={`Desks you can open (${totalPermittedDesks} Desks)`}
                  subtitle={`${selectedMember.effectivePermissionsCount} of ${selectedMember.totalPermissionsCount} permissions for ${selectedMember.name}`}
                  actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}
                >
                  <div
                    data-testid="onboarding-permitted-desks"
                    className="space-y-3 max-h-[420px] overflow-y-auto pr-1 text-xs"
                  >
                    {selectedMember.permittedFolders.map((folder) => (
                      <div
                        key={folder.id}
                        className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[var(--bwos-ink,#070E1A)]">{folder.title}</span>
                          <StatusPill label={`${folder.deskCount} Desks`} tone="navy" />
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {folder.desks.map((desk) => (
                            <Link
                              key={desk.id}
                              to={desk.path}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] hover:border-[#0E6954] text-[11px] font-semibold text-[var(--bwos-ink,#070E1A)]"
                            >
                              {desk.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: DETAILED BETTERWAY OS (WEB) USAGE GUIDE                    */}
        {/* ================================================================= */}
        {activeTab === 'web' && (
          <div data-testid="onboarding-panel-web" className="space-y-5 min-w-0">
            <SectionCard
              title="Betterway OS (Web) — Complete Step-by-Step Operating Manual"
              subtitle="End-to-end guide from @betterwaymortgages.ae Sign-In & Permanent BW-REF creation through Property Transfer (DLD), Bilingual 5% VAT Invoicing, PDPL AI & Academy Certification"
              actions={
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    type="search"
                    value={webGuideQuery}
                    onChange={(e) => setWebGuideQuery(e.target.value)}
                    placeholder="Filter manual topics…"
                    className="w-full h-9 pl-8 pr-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                  />
                </div>
              }
            >
              {/* Visual BW-REF Lifecycle Strip */}
              <div className="rounded-2xl bg-[#070E1A] text-white p-4 mb-4 border border-[#D7B158]/35">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#D7B158] mb-2">
                  Unbroken Permanent Reference Number Lifecycle (BW-REF-YYYY-XXXXXX)
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  {[
                    '1. Cold Calling',
                    '2. Lead (BW-REF)',
                    '3. CBUAE Eligibility',
                    '4. 2–3 Bank Proposal',
                    '5. Mortgage Application & 18-Doc Vault',
                    '6. 12-Step Pipeline',
                    '7. Valuation',
                    '8. Final Offer Letter (FOL)',
                    '9. Developer NOC & Property Transfer (DLD)',
                    '10. 50/50 Commission',
                    '11. Bilingual 5% VAT Tax Invoice',
                    '12. Client Portal & Rate-Reset Care',
                  ].map((stage, i, arr) => (
                    <React.Fragment key={stage}>
                      <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-[#ECD9A2]">
                        {stage}
                      </span>
                      {i < arr.length - 1 && <span className="text-white/40">→</span>}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                {filteredWebChapters.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="font-bold text-sm text-[var(--bwos-ink,#070E1A)]">{ch.title}</h3>
                        <StatusPill label={ch.badge} tone="emerald" />
                      </div>
                      <ul className="space-y-1.5 text-[11.5px] text-[var(--bwos-ink,#070E1A)] leading-relaxed">
                        {ch.steps.map((s) => (
                          <li key={s} className="flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#0E6954] shrink-0 mt-0.5" />
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    {canAccessRoutePath(ch.link, rbacPermissions, isOwner, openEntities).allowed && (
                      <div className="pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.08))]">
                        <Link to={ch.link} className="inline-flex items-center gap-1 font-bold text-[#0E6954] hover:underline">
                          {ch.linkLabel}
                        </Link>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: MOBILE APP 1 GUIDE — BETTERWAY OS (v4.11.1)                 */}
        {/* ================================================================= */}
        {activeTab === 'mobile-os' && (
          <div data-testid="onboarding-panel-mobile-os" className="space-y-5 min-w-0">
            <SpotlightSurface className="rounded-2xl border border-[#D7B158]/40 bg-[var(--bwos-surface,#FFFFFF)] p-5 shadow-sm">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div className="lg:col-span-8 flex flex-wrap sm:flex-nowrap items-start gap-4 min-w-0">
                  <img
                    src={osApp?.iconUrl || '/brand/betterway-os-ios-icon-3d.png'}
                    alt="Betterway OS"
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] border border-[#D7B158]/45 shadow-lg bg-[#070E1A] shrink-0 object-cover"
                  />
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill label={`Version ${osApp?.version || '4.11.1'}`} tone="gold" />
                      <StatusPill label="Android and iPhone" tone="emerald" />
                    </div>
                    <h2 className="text-xl font-bold">
                      Betterway OS on your phone
                    </h2>
                    <p className="text-xs text-[var(--bwos-muted,#516075)] leading-relaxed">
                      Executive &amp; field mortgage operating app for Co-Owner 2-of-2 biometric approvals, Advisor Desk,
                      12 CBUAE calculators, camera document scan-to-PDF, 150m reception QR attendance, GPS field visits &amp; emergency SOS.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a href={osApp?.apkDownloadPath || '/api/public/app/apk'} target="_blank" rel="noreferrer">
                        <CorporateActionButton variant="primary" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                          Download for Android
                        </CorporateActionButton>
                      </a>
                      <Link to="/get-app">
                        <CorporateActionButton variant="secondary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                          Install page
                        </CorporateActionButton>
                      </Link>
                      <Link to="/mobile-apps">
                        <CorporateActionButton variant="ghost" size="sm" icon={<Smartphone className="w-3.5 h-3.5" />}>
                          Mobile apps
                        </CorporateActionButton>
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-3.5 text-center space-y-1.5">
                  {osAppQrUrl ? (
                    <img
                      src={osAppQrUrl}
                      alt="Scan to install Betterway OS Mobile App"
                      className="w-32 h-32 mx-auto rounded-xl bg-white p-1.5 border border-black/10"
                    />
                  ) : (
                    <div className="w-32 h-32 mx-auto rounded-xl bg-white flex items-center justify-center">
                      <QrCode className="w-10 h-10 text-[#0E6954]" />
                    </div>
                  )}
                  <div className="text-xs font-bold">Scan on Phone to Install Betterway OS</div>
                  <div className="text-[10.5px] font-mono text-[var(--bwos-muted,#516075)]">/get-app</div>
                </div>
              </div>
            </SpotlightSurface>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
              {[
                {
                  title: '1. Install and sign in',
                  body: 'Scan the code above with your phone, install the app, sign in with your company email, and turn on face or fingerprint unlock.',
                },
                {
                  title: '2. The tabs at the bottom',
                  body: 'Today, Tasks, Pipeline and Team. You only see what your role can open.',
                },
                {
                  title: '3. Owner approvals',
                  body: 'Co-Owners get an alert for each item that needs both of them, and approve or reject it with face or fingerprint.',
                },
                {
                  title: '4. Mobile Advisor Desk & BW-REF Lookup',
                  body: 'Search any permanent BW-REF-YYYY-XXXXXX file in seconds, log borrower calls & WhatsApp touches, update follow-up outcomes, and inspect bank login statuses between client meetings.',
                },
                {
                  title: '5. 12 On-Site CBUAE Calculators',
                  body: 'Run live EMI, 50% DBR Max Loan, LTV, DLD 4% + Trustee closing fee breakdowns, and buyout break-even calculations side-by-side with buyers at property viewings.',
                },
                {
                  title: '6. Camera Document Scan-to-PDF',
                  body: 'Capture clean multi-page PDF scans of Emirates ID, Passport, Salary Certificate, and Title Deed directly from your phone camera into the borrower 18-Doc CBUAE Client Vault.',
                },
                {
                  title: '7. Reception QR Attendance (150m Geofence)',
                  body: 'Punch in on arrival by scanning the rotating Dubai HQ Reception QR within the 150m office geofence & verified office Wi-Fi (Mon–Fri 09:30–18:30 · Sat 10:00–16:00 GST).',
                },
                {
                  title: '8. Field Duty GPS Check-In & SOS',
                  body: 'Log geo-verified developer briefings, bank branch signings, and DLD Trustee escorts with live GPS timestamps — plus a 1-tap SOS alert to leadership if assistance is required.',
                },
                {
                  title: '9. Social Media and updates',
                  body: 'Copy approved 7-platform post packs, send in your videos for review, and update the app when it tells you a new version is ready.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-1.5"
                >
                  <div className="font-bold text-sm text-[#0E6954]">{card.title}</div>
                  <p className="text-[11.5px] text-[var(--bwos-muted,#516075)] leading-relaxed">{card.body}</p>
                </div>
              ))}
            </div>

            <SectionCard
              title="iPhone and iPad"
              subtitle="Add Betterway OS to your home screen"
            >
              <ol className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <li className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <strong>Step 1:</strong> Open <span className="font-mono text-[#0E6954]">https://os.betterwaymortgages.ae</span> in <strong>Apple Safari</strong> on iPhone or iPad.
                </li>
                <li className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <strong>Step 2:</strong> Tap the <strong>Share</strong> button in the Safari toolbar and choose <strong>Add to Home Screen</strong>.
                </li>
                <li className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
                  <strong>Step 3:</strong> Launch <strong>Betterway OS</strong> from your Home Screen and sign in with your company email.
                </li>
              </ol>
            </SectionCard>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: MOBILE APP 2 GUIDE — BETTERWAY INSIDE (v1.3.6)             */}
        {/* ================================================================= */}
        {activeTab === 'mobile-inside' && (
          <div data-testid="onboarding-panel-mobile-inside" className="space-y-5 min-w-0">
            <SpotlightSurface className="rounded-2xl border border-[#D7B158]/40 bg-[var(--bwos-surface,#FFFFFF)] p-5 shadow-sm">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div className="lg:col-span-8 flex flex-wrap sm:flex-nowrap items-start gap-4 min-w-0">
                  <img
                    src={insideApp?.iconUrl || '/brand/betterway-inside-ios-icon-3d.png'}
                    alt="Betterway Inside"
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] border border-[#D7B158]/45 shadow-lg bg-[#070E1A] shrink-0 object-cover"
                  />
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill label={`Version ${insideApp?.version || '1.3.6'}`} tone="gold" />
                      <StatusPill label="Chat, calls and alerts" tone="emerald" />
                    </div>
                    <h2 className="text-xl font-bold">
                      Betterway Inside on your phone
                    </h2>
                    <p className="text-xs text-[var(--bwos-muted,#516075)] leading-relaxed">
                      Team chat and calls, live alerts, client messages and the protected client list, always at hand.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a href={insideApp?.apkDownloadPath || '/api/public/inside/apk'} target="_blank" rel="noreferrer">
                        <CorporateActionButton variant="obsidian" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                          Download for Android
                        </CorporateActionButton>
                      </a>
                      <Link to="/inside">
                        <CorporateActionButton variant="gold" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />}>
                          Open in browser
                        </CorporateActionButton>
                      </Link>
                      <Link to="/get-inside">
                        <CorporateActionButton variant="secondary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                          Install page
                        </CorporateActionButton>
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-2xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] p-3.5 text-center space-y-1.5">
                  {insideAppQrUrl ? (
                    <img
                      src={insideAppQrUrl}
                      alt="Scan to install Betterway Inside App"
                      className="w-32 h-32 mx-auto rounded-xl bg-white p-1.5 border border-black/10"
                    />
                  ) : (
                    <div className="w-32 h-32 mx-auto rounded-xl bg-white flex items-center justify-center">
                      <QrCode className="w-10 h-10 text-[#0E6954]" />
                    </div>
                  )}
                  <div className="text-xs font-bold">Scan on Phone to Install Betterway Inside</div>
                  <div className="text-[10.5px] font-mono text-[var(--bwos-muted,#516075)]">/get-inside</div>
                </div>
              </div>
            </SpotlightSurface>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {[
                {
                  title: '1. Allow it to stay on',
                  body: 'The first time you open it, allow notifications, microphone and camera, and set battery use to “Unrestricted”, so that you do not miss a call or a new lead.',
                },
                {
                  title: '2. Calls on the lock screen',
                  body: 'Team calls ring even when the phone is locked. Answer or decline with one swipe.',
                },
                {
                  title: '3. Calling clients',
                  body: 'Call clients and banks from the company line and note the outcome on the client’s file. Marketing calls: 9 am to 6 pm only, never to numbers on the Do Not Call list.',
                },
                {
                  title: '4. WhatsApp messages',
                  body: 'Answer client WhatsApp messages from the team inbox, with approved texts.',
                },
                {
                  title: '5. Protected client list',
                  body: 'Screenshots and screen recording are blocked while client details are on screen.',
                },
                {
                  title: '6. Quick replies, social media and Academy',
                  body: 'Reply to internal team @mentions directly from the notification shade, mark daily 7-platform Social Media campaigns posted, and stream Betterway Mortgage Academy lessons on the move.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 space-y-1.5"
                >
                  <div className="font-bold text-sm text-[#070E1A] dark:text-[#ECD9A2]">{card.title}</div>
                  <p className="text-[11.5px] text-[var(--bwos-muted,#516075)] leading-relaxed">{card.body}</p>
                </div>
              ))}
            </div>

            <SectionCard
              title="iPhone and iPad"
              subtitle="Add Betterway Inside to your home screen"
            >
              <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] text-xs leading-relaxed">
                On iPhone or iPad, open <span className="font-mono font-bold text-[#0E6954]">https://os.betterwaymortgages.ae/inside</span> in <strong>Safari</strong> → tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
              </div>
            </SectionCard>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5: COMPLETE PERSONAL DIGITAL ASSET SUITE (1-CLICK DOWNLOAD)   */}
        {/* ================================================================= */}
        {activeTab === 'assets' && selectedMember && assetProfile && (
          <div data-testid="onboarding-panel-assets" className="space-y-5 min-w-0">
            <SpotlightSurface className="rounded-2xl border border-[#D7B158]/40 bg-[linear-gradient(135deg,#070E1A,#0D2336)] text-white p-5 shadow-md">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <StaffPhoto
                    name={selectedMember.name}
                    email={selectedMember.email}
                    photo={selectedMember.avatarUrl}
                    size={60}
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#D7B158]">
                      Complete 7-Piece Personal Digital Asset Suite
                    </div>
                    <h2 className="text-lg sm:text-xl font-bold truncate">
                      {selectedMember.name} — {selectedMember.designation}
                    </h2>
                    <div className="text-xs text-[#B5C2D3] truncate">
                      {selectedMember.email} · {formatUaePhone(selectedMember.phone)} · /card/{selectedMember.slug}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <CorporateActionButton
                    variant="gold"
                    size="md"
                    loading={busyAssetKey === 'all-zip'}
                    icon={<FileArchive className="w-4 h-4" />}
                    onClick={() => void downloadAllDigitalAssetsZip()}
                    data-testid="download-all-digital-assets-btn"
                  >
                    1-Click Download All Assets (.ZIP)
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="secondary"
                    size="md"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={downloadVcf}
                  >
                    Download .vcf vCard
                  </CorporateActionButton>
                </div>
              </div>
            </SpotlightSurface>

            {/* Asset 1 & Asset 6: Studio DIFC Portrait / Square Avatar + Vertical CR80 Office ID Lanyard Badge */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-6 min-w-0">
                <SectionCard
                  title="1. Portrait and square avatar"
                  subtitle={
                    selectedMember.avatarUrl
                      ? 'Studio portrait and framed 1080×1080 avatar'
                      : 'Initials avatar, replaced when a portrait is added'
                  }
                  actions={<ImageIcon className="w-4 h-4 text-[#0E6954]" />}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="max-w-[240px] mx-auto w-full">
                      <img
                        src={svgToDataUri(squareAvatarSvg)}
                        alt={`${selectedMember.name} Square Avatar`}
                        className="w-full aspect-square rounded-2xl shadow-md border border-black/10 object-cover"
                      />
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <div className="font-bold">Ready for Google Workspace, Slack, WhatsApp Business &amp; LinkedIn</div>
                      <p className="text-[11px] text-[var(--bwos-muted,#516075)] leading-relaxed">
                        A square picture (1080 × 1080) made from {selectedMember.name}&apos;s profile.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <CorporateActionButton
                          variant="primary"
                          size="sm"
                          loading={busyAssetKey === 'sq-avatar'}
                          icon={<Download className="w-3.5 h-3.5" />}
                          onClick={() =>
                            void downloadPng(
                              'sq-avatar',
                              squareAvatarSvg,
                              1080,
                              1080,
                              `${selectedMember.slug}-square-avatar-1080.png`,
                            )
                          }
                        >
                          Download Square Avatar PNG
                        </CorporateActionButton>
                        {selectedMember.portraitUrl && (
                          <a href={selectedMember.portraitUrl} download={`${selectedMember.slug}-portrait-1080.webp`}>
                            <CorporateActionButton variant="secondary" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                              Studio 1080p Portrait
                            </CorporateActionButton>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </SectionCard>
              </div>

              <div className="lg:col-span-6 min-w-0">
                <SectionCard
                  title="6. Printable CR80 Vertical Office ID Lanyard Badge"
                  subtitle="662×1050 high-DPI badge with lanyard punch slot, portrait & verification QR"
                  actions={<IdCard className="w-4 h-4 text-[#D7B158]" />}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="max-w-[190px] mx-auto w-full">
                      <img
                        src={svgToDataUri(officeBadgeSvg)}
                        alt={`${selectedMember.name} Office ID Badge`}
                        className="w-full rounded-2xl shadow-md border border-black/10"
                      />
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <div className="font-bold">CR80 PVC Card &amp; Lanyard Print Specification</div>
                      <p className="text-[11px] text-[var(--bwos-muted,#516075)] leading-relaxed">
                        Displays Employee Code ({selectedMember.empCode}), DET {BW_DET_LICENCE}, DUL {BW_DUL_NUMBER}, and instant vCard verification QR.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <CorporateActionButton
                          variant="primary"
                          size="sm"
                          loading={busyAssetKey === 'id-badge'}
                          icon={<Download className="w-3.5 h-3.5" />}
                          onClick={() =>
                            void downloadPng(
                              'id-badge',
                              officeBadgeSvg,
                              662,
                              1050,
                              `${selectedMember.slug}-office-id-badge.png`,
                            )
                          }
                        >
                          Download Badge PNG
                        </CorporateActionButton>
                        <CorporateActionButton
                          variant="secondary"
                          size="sm"
                          icon={<Download className="w-3.5 h-3.5" />}
                          onClick={() => downloadSvg(officeBadgeSvg, `${selectedMember.slug}-office-id-badge.svg`)}
                        >
                          Badge SVG
                        </CorporateActionButton>
                      </div>
                    </div>
                  </div>
                </SectionCard>
              </div>
            </div>

            {/* Asset 2: NFC Metal Business Card (Midnight Navy & Champagne Gold — Front & Back) */}
            <SectionCard
              title="2. NFC Metal Business Card — Midnight Navy & Champagne Gold (Front & Back)"
              subtitle="CR80 1050×662 print-ready front & scannable vCard QR back"
              actions={<BadgeCheck className="w-4 h-4 text-[#D7B158]" />}
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <img
                    src={svgToDataUri(metalFrontSvg)}
                    alt={`${selectedMember.name} NFC Metal Front`}
                    className="w-full rounded-2xl shadow-md border border-black/10"
                  />
                  <div className="flex flex-wrap gap-2">
                    <CorporateActionButton
                      variant="primary"
                      size="sm"
                      loading={busyAssetKey === 'metal-front'}
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() =>
                        void downloadPng(
                          'metal-front',
                          metalFrontSvg,
                          1050,
                          662,
                          `${selectedMember.slug}-nfc-metal-front.png`,
                        )
                      }
                    >
                      Download Front PNG
                    </CorporateActionButton>
                    <CorporateActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadSvg(metalFrontSvg, `${selectedMember.slug}-nfc-metal-front.svg`)}
                    >
                      Front SVG
                    </CorporateActionButton>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <img
                    src={svgToDataUri(metalBackSvg)}
                    alt={`${selectedMember.name} NFC Metal Back`}
                    className="w-full rounded-2xl shadow-md border border-black/10"
                  />
                  <div className="flex flex-wrap gap-2">
                    <CorporateActionButton
                      variant="primary"
                      size="sm"
                      loading={busyAssetKey === 'metal-back'}
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() =>
                        void downloadPng(
                          'metal-back',
                          metalBackSvg,
                          1050,
                          662,
                          `${selectedMember.slug}-nfc-metal-back-qr.png`,
                        )
                      }
                    >
                      Download Back PNG
                    </CorporateActionButton>
                    <CorporateActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadSvg(metalBackSvg, `${selectedMember.slug}-nfc-metal-back-qr.svg`)}
                    >
                      Back SVG
                    </CorporateActionButton>
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* Asset 3: Executive Alabaster Cotton Business Card */}
            <SectionCard
              title="3. Executive Alabaster Cotton Business Card — 600gsm cotton stock"
              subtitle="CR80 1050×662 Alabaster & Sovereign Emerald front and QR back"
              actions={<Award className="w-4 h-4 text-[#0E6954]" />}
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <img
                    src={svgToDataUri(cottonFrontSvg)}
                    alt={`${selectedMember.name} Executive Cotton Front`}
                    className="w-full rounded-2xl shadow-md border border-black/10"
                  />
                  <div className="flex flex-wrap gap-2">
                    <CorporateActionButton
                      variant="primary"
                      size="sm"
                      loading={busyAssetKey === 'cotton-front'}
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() =>
                        void downloadPng(
                          'cotton-front',
                          cottonFrontSvg,
                          1050,
                          662,
                          `${selectedMember.slug}-executive-cotton-front.png`,
                        )
                      }
                    >
                      Download Cotton Front PNG
                    </CorporateActionButton>
                    <CorporateActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadSvg(cottonFrontSvg, `${selectedMember.slug}-executive-cotton-front.svg`)}
                    >
                      Cotton Front SVG
                    </CorporateActionButton>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <img
                    src={svgToDataUri(cottonBackSvg)}
                    alt={`${selectedMember.name} Executive Cotton Back`}
                    className="w-full rounded-2xl shadow-md border border-black/10"
                  />
                  <div className="flex flex-wrap gap-2">
                    <CorporateActionButton
                      variant="primary"
                      size="sm"
                      loading={busyAssetKey === 'cotton-back'}
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() =>
                        void downloadPng(
                          'cotton-back',
                          cottonBackSvg,
                          1050,
                          662,
                          `${selectedMember.slug}-executive-cotton-back-qr.png`,
                        )
                      }
                    >
                      Download Cotton Back PNG
                    </CorporateActionButton>
                    <CorporateActionButton
                      variant="secondary"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadSvg(cottonBackSvg, `${selectedMember.slug}-executive-cotton-back-qr.svg`)}
                    >
                      Cotton Back SVG
                    </CorporateActionButton>
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* Asset 4 & Asset 5: LinkedIn Cover (1584x396) + Zoom/Teams/Meet Backdrop (1920x1080) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <SectionCard
                title="4. LinkedIn Cover Banner (1584×396 PNG)"
                subtitle="Right-aligned layout clears LinkedIn circular profile overlay"
                actions={
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    loading={busyAssetKey === 'linkedin'}
                    icon={<Linkedin className="w-3.5 h-3.5" />}
                    onClick={() =>
                      void downloadPng(
                        'linkedin',
                        linkedInSvg,
                        1584,
                        396,
                        `${selectedMember.slug}-linkedin-cover-1584x396.png`,
                      )
                    }
                  >
                    Download 1584×396 PNG
                  </CorporateActionButton>
                }
              >
                <img
                  src={svgToDataUri(linkedInSvg)}
                  alt={`${selectedMember.name} LinkedIn Banner`}
                  className="w-full rounded-xl border border-black/10"
                />
              </SectionCard>

              <SectionCard
                title="5. Zoom / Teams / Google Meet HD Backdrop (1920×1080)"
                subtitle="Framed clear of speaker head & shoulders for executive client video calls"
                actions={
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    loading={busyAssetKey === 'backdrop'}
                    icon={<Video className="w-3.5 h-3.5" />}
                    onClick={() =>
                      void downloadPng(
                        'backdrop',
                        videoBackdropSvg,
                        1920,
                        1080,
                        `${selectedMember.slug}-video-backdrop-1920x1080.png`,
                      )
                    }
                  >
                    Download 1920×1080 PNG
                  </CorporateActionButton>
                }
              >
                <img
                  src={svgToDataUri(videoBackdropSvg)}
                  alt={`${selectedMember.name} Video Backdrop`}
                  className="w-full rounded-xl border border-black/10"
                />
              </SectionCard>
            </div>

            {/* Asset 7: Google Workspace HTML Email Signature + .vcf vCard */}
            <SectionCard
              title="7. Ready-to-Paste Google Workspace HTML Email Signature + .vcf vCard"
              subtitle="Paste directly into Gmail Settings → Signature or Outlook, and share your public vCard"
              actions={
                <div className="flex flex-wrap gap-2">
                  <CorporateActionButton
                    variant="primary"
                    size="sm"
                    icon={copiedSig ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    onClick={() => void copySignatureHtml()}
                  >
                    {copiedSig ? 'Copied Rich HTML!' : 'Copy Rich HTML Signature'}
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="secondary"
                    size="sm"
                    icon={<FileText className="w-3.5 h-3.5" />}
                    onClick={downloadSignatureHtml}
                  >
                    Download .html
                  </CorporateActionButton>
                  <CorporateActionButton
                    variant="gold"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={downloadVcf}
                  >
                    Download .vcf
                  </CorporateActionButton>
                  <Link to={`/card/${encodeURIComponent(selectedMember.slug)}`}>
                    <CorporateActionButton variant="ghost" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                      /card/{selectedMember.slug}
                    </CorporateActionButton>
                  </Link>
                </div>
              }
            >
              <div className="p-4 rounded-xl bg-white border border-slate-200 overflow-x-auto">
                <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(emailSigHtml) }} />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--bwos-muted,#516075)]">
                <Mail className="w-3.5 h-3.5 text-[#0E6954] shrink-0" />
                <span>
                  Gmail Setup: Click <strong>Copy Rich HTML Signature</strong> → open Gmail Settings → See all settings → Signature → Paste &amp; Save Changes.
                </span>
              </div>
            </SectionCard>
          </div>
        )}
      </div>

      {studioDoc && (
        <DocumentPreviewStudio
          open={Boolean(studioDoc)}
          document={studioDoc}
          onClose={() => setStudioDoc(null)}
        />
      )}
    </CorporatePageTransition>
  );
}
