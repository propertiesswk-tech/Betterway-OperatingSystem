import React, { Component, Suspense, lazy } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { canAccessAdminLogic, isOwnerBwUser } from '@shared/bw-staff-access';
import { canAccessRoutePath } from '@shared/rbac-matrix';
import { BrandSplashScreen } from './components/BrandSplashScreen';
import { NoticePanel } from './components/NoticePanel';
import { Shell } from './components/Shell';
import { UiCustomiserProvider } from './context/UiCustomiserContext';
import { AutoUpdateOnNavigation, isMissingPageFile, reloadForMissingFile } from './lib/autoUpdate';
import { useMeta } from './lib/meta';
import { ActionButton } from './ui/kit';

// Public & Core Immediate Imports
import { Login } from './pages/Login';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { NewPasswordPage } from './pages/NewPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { AcceptInvite } from './pages/AcceptInvite';
import { PortalPage } from './pages/PortalPage';
import { PartnerPortalPage } from './pages/PartnerPortalPage';
import { ReceptionQrPage } from './pages/ReceptionQrPage';
import { PublicDigitalCardPage } from './pages/PublicDigitalCardPage';
import { PublicAppDownloadPage } from './pages/PublicAppDownloadPage';
import { PublicInsideDownloadPage } from './pages/PublicInsideDownloadPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { PrintPage } from './print/PrintPage';
import { Launcher } from './pages/Launcher';
import { OwnerHome } from './pages/OwnerHome';
import { DecisionsPage } from './pages/DecisionsPage';

/** Old notification links (/case-logins/:id) open the case on the coordinator desk. */
function CaseLoginRedirect() {
  const { id } = useParams();
  return <Navigate to={`/coordinator?case=${encodeURIComponent(id || '')}`} replace />;
}

// Lazy-loaded Workspace & Eligibility & Bank Offers pages
const InsideApp = lazy(() => import('./pages/inside/InsideApp').then((m) => ({ default: m.InsideApp })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const EntityListPage = lazy(() => import('./pages/EntityPages').then((m) => ({ default: m.EntityListPage })));
const EntityFormPage = lazy(() => import('./pages/EntityPages').then((m) => ({ default: m.EntityFormPage })));
const EntityRecordPage = lazy(() => import('./pages/EntityPages').then((m) => ({ default: m.EntityRecordPage })));
const CustomListsPage = lazy(() => import('./pages/CustomListsPage').then((m) => ({ default: m.CustomListsPage })));
const SectionsPage = lazy(() => import('./pages/SectionsPage').then((m) => ({ default: m.SectionsPage })));
const AdminUsersPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminUsersPage })));
const AdminRolesPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminRolesPage })));
const AdminSettingsPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminSettingsPage })));
const AdminAuditPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminAuditPage })));
const AdminBackupPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminBackupPage })));
const BankImportPage = lazy(() => import('./pages/FinanceExtras').then((m) => ({ default: m.BankImportPage })));
const YearEndPage = lazy(() => import('./pages/FinanceExtras').then((m) => ({ default: m.YearEndPage })));
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })));
const StudioPage = lazy(() => import('./pages/StudioPage').then((m) => ({ default: m.StudioPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const DocumentsPage = lazy(() => import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const AiPage = lazy(() => import('./pages/AiPage').then((m) => ({ default: m.AiPage })));
const WhatsAppPage = lazy(() => import('./pages/WhatsAppPage').then((m) => ({ default: m.WhatsAppPage })));
const EmailPage = lazy(() => import('./pages/EmailPage').then((m) => ({ default: m.EmailPage })));
const ChatPage = lazy(() => import('./pages/ChatPage').then((m) => ({ default: m.ChatPage })));

// Dedicated Mortgage Workbenches (bw/*)
const OwnerSuitePage = lazy(() => import('./pages/bw/OwnerSuitePage').then((m) => ({ default: m.OwnerSuitePage })));
const AdvisorDeskPage = lazy(() => import('./pages/bw/AdvisorDeskPage').then((m) => ({ default: m.AdvisorDeskPage })));
const MortgageDeskPage = lazy(() => import('./pages/bw/MortgageDeskPage').then((m) => ({ default: m.MortgageDeskPage })));
const CoordinatorPage = lazy(() => import('./pages/bw/CoordinatorPage').then((m) => ({ default: m.CoordinatorPage })));
const PipelinePage = lazy(() => import('./pages/bw/PipelinePage').then((m) => ({ default: m.PipelinePage })));
const StatementCheckPage = lazy(() => import('./pages/bw/StatementCheckPage').then((m) => ({ default: m.StatementCheckPage })));
const SalesDisbursalPage = lazy(() => import('./pages/bw/SalesDisbursalPage').then((m) => ({ default: m.SalesDisbursalPage })));
const CalculatorsPage = lazy(() => import('./pages/bw/CalculatorsPage').then((m) => ({ default: m.CalculatorsPage })));
const DemoGuidePage = lazy(() => import('./pages/bw/DemoGuidePage').then((m) => ({ default: m.DemoGuidePage })));
const DemoScenariosPage = lazy(() => import('./pages/bw/DemoScenariosPage').then((m) => ({ default: m.DemoScenariosPage })));
const AcademyPage = lazy(() => import('./pages/bw/AcademyPage').then((m) => ({ default: m.AcademyPage })));
const PartnerAgentsPage = lazy(() => import('./pages/bw/PartnerAgentsPage').then((m) => ({ default: m.PartnerAgentsPage })));
const DigitalCardsPage = lazy(() => import('./pages/bw/DigitalCardsPage').then((m) => ({ default: m.DigitalCardsPage })));
const CheckInPage = lazy(() => import('./pages/bw/CheckInPage').then((m) => ({ default: m.CheckInPage })));
const CheckInsPage = lazy(() => import('./pages/bw/CheckInsPage').then((m) => ({ default: m.CheckInsPage })));
const FieldDutyPage = lazy(() => import('./pages/bw/FieldDutyPage').then((m) => ({ default: m.FieldDutyPage })));
const FieldLiveMapPage = lazy(() => import('./pages/bw/FieldLiveMapPage').then((m) => ({ default: m.FieldLiveMapPage })));
const CallingListsPage = lazy(() => import('./pages/bw/CallingListsPage').then((m) => ({ default: m.CallingListsPage })));
const ColdCallingPage = lazy(() => import('./pages/bw/ColdCallingPage').then((m) => ({ default: m.ColdCallingPage })));
const CrmHubPage = lazy(() => import('./pages/bw/CrmHubPage').then((m) => ({ default: m.CrmHubPage })));
const CrmVaultPage = lazy(() => import('./pages/bw/CrmVaultPage').then((m) => ({ default: m.CrmVaultPage })));
const ClientVaultPage = lazy(() => import('./pages/bw/ClientVaultPage').then((m) => ({ default: m.ClientVaultPage })));
const MyAssignedDealsPage = lazy(() => import('./pages/bw/MyAssignedDealsPage').then((m) => ({ default: m.MyAssignedDealsPage })));
const CommandCenterPage = lazy(() => import('./pages/bw/CommandCenterPage').then((m) => ({ default: m.CommandCenterPage })));
const MyTeamPage = lazy(() => import('./pages/bw/MyTeamPage').then((m) => ({ default: m.MyTeamPage })));
const EnquiriesPage = lazy(() => import('./pages/bw/EnquiriesPage').then((m) => ({ default: m.EnquiriesPage })));
const AssignWorkPage = lazy(() => import('./pages/bw/AssignWorkPage').then((m) => ({ default: m.AssignWorkPage })));
const TeamLeadsPage = lazy(() => import('./pages/bw/TeamLeadsPage').then((m) => ({ default: m.TeamLeadsPage })));
const MyExpensesPage = lazy(() => import('./pages/bw/MyExpensesPage').then((m) => ({ default: m.MyExpensesPage })));
const CaseGroupsPage = lazy(() => import('./pages/bw/CaseGroupsPage').then((m) => ({ default: m.CaseGroupsPage })));
const PaySalariesPage = lazy(() => import('./pages/bw/PaySalariesPage').then((m) => ({ default: m.PaySalariesPage })));
const AttendanceSheetPage = lazy(() => import('./pages/bw/AttendanceSheetPage').then((m) => ({ default: m.AttendanceSheetPage })));
const DailyWorkPage = lazy(() => import('./pages/bw/DailyWorkPage').then((m) => ({ default: m.DailyWorkPage })));
const MasterLogPage = lazy(() => import('./pages/bw/MasterLogPage').then((m) => ({ default: m.MasterLogPage })));
const ExpensesPage = lazy(() => import('./pages/bw/ExpensesPage').then((m) => ({ default: m.ExpensesPage })));
const CommissionsPage = lazy(() => import('./pages/bw/CommissionsPage').then((m) => ({ default: m.CommissionsPage })));
const InvoiceDesignerPage = lazy(() => import('./pages/bw/InvoiceDesignerPage').then((m) => ({ default: m.InvoiceDesignerPage })));
const CompliancePage = lazy(() => import('./pages/bw/CompliancePage').then((m) => ({ default: m.CompliancePage })));
const HrDeskPage = lazy(() => import('./pages/bw/HrDeskPage').then((m) => ({ default: m.HrDeskPage })));
const TeamPage = lazy(() => import('./pages/bw/TeamPage').then((m) => ({ default: m.TeamPage })));
const WarningsPage = lazy(() => import('./pages/bw/WarningsPage').then((m) => ({ default: m.WarningsPage })));
const MyWorkPage = lazy(() => import('./pages/bw/MyWorkPage').then((m) => ({ default: m.MyWorkPage })));
const AutomationsPage = lazy(() => import('./pages/bw/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const WebsiteStudioPage = lazy(() => import('./pages/bw/WebsiteStudioPage').then((m) => ({ default: m.WebsiteStudioPage })));
const UtilitiesHubPage = lazy(() => import('./pages/bw/UtilitiesHubPage').then((m) => ({ default: m.UtilitiesHubPage })));
const WordStudioPage = lazy(() => import('./pages/bw/WordStudioPage').then((m) => ({ default: m.WordStudioPage })));
const TranslatorPage = lazy(() => import('./pages/bw/TranslatorPage').then((m) => ({ default: m.TranslatorPage })));
const UnifiedSearchPage = lazy(() => import('./pages/bw/UnifiedSearchPage').then((m) => ({ default: m.UnifiedSearchPage })));
const CustomiseUiPage = lazy(() => import('./pages/bw/CustomiseUiPage').then((m) => ({ default: m.CustomiseUiPage })));
const MobileAppsPage = lazy(() => import('./pages/bw/MobileAppsPage').then((m) => ({ default: m.MobileAppsPage })));
const RecycleBinPage = lazy(() => import('./pages/bw/RecycleBinPage').then((m) => ({ default: m.RecycleBinPage })));
const MarketPage = lazy(() => import('./pages/bw/MarketPage').then((m) => ({ default: m.MarketPage })));
const WithdrawalsPage = lazy(() => import('./pages/bw/WithdrawalsPage').then((m) => ({ default: m.WithdrawalsPage })));
const AmortizationSheetPage = lazy(() => import('./pages/bw/AmortizationSheetPage').then((m) => ({ default: m.AmortizationSheetPage })));
const DocumentToolsPage = lazy(() => import('./pages/bw/DocumentToolsPage').then((m) => ({ default: m.DocumentToolsPage })));
const BankFormsPage = lazy(() => import('./pages/bw/BankFormsPage').then((m) => ({ default: m.BankFormsPage })));
const ReceptionQrPosterPage = lazy(() => import('./pages/bw/ReceptionQrPosterPage').then((m) => ({ default: m.ReceptionQrPosterPage })));
const QrApprovePage = lazy(() => import('./pages/bw/QrApprovePage').then((m) => ({ default: m.QrApprovePage })));
const MeetingsPage = lazy(() => import('./pages/bw/MeetingsPage').then((m) => ({ default: m.MeetingsPage })));
const SocialMediaPage = lazy(() => import('./pages/bw/SocialMediaPage').then((m) => ({ default: m.SocialMediaPage })));
const CompanyStaffVaultPage = lazy(() => import('./pages/bw/CompanyStaffVaultPage').then((m) => ({ default: m.CompanyStaffVaultPage })));
const OnboardingKitsPage = lazy(() => import('./pages/bw/OnboardingKitsPage').then((m) => ({ default: m.OnboardingKitsPage })));

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: Error | null; reloading: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null, reloading: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { error: error ?? new Error('Unknown error'), reloading: false };
  }

  componentDidCatch(error: Error) {
    // A new version was published and the file of this page is gone: load the page again, in the new version.
    if (isMissingPageFile(error)) this.setState({ reloading: reloadForMissingFile() });
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) return <BrandSplashScreen message="Loading the new version…" />;
    const missing = isMissingPageFile(error);
    return (
      <div className="min-h-[50vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full">
          <NoticePanel
            tone="error"
            title={missing ? 'This page could not be loaded' : 'This page stopped working'}
            message={
              missing
                ? 'Check the internet connection, then load it again.'
                : `Your saved work is safe. Load the page again. If it happens again, send this line to the office admin: ${error.message}`
            }
            action={
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="primary" size="sm" onClick={() => window.location.reload()}>
                  Load again
                </ActionButton>
                <ActionButton variant="secondary" size="sm" onClick={() => window.location.assign('/')}>
                  Go to my home page
                </ActionButton>
              </div>
            }
          />
        </div>
      </div>
    );
  }
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { loading, authenticated, mustChangePassword } = useMeta();
  const location = useLocation();
  if (loading) return <BrandSplashScreen />;
  if (!authenticated) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (mustChangePassword) return <NewPasswordPage />;
  return <>{children}</>;
}

function OwnerRoute({ children }: { children: React.ReactNode }) {
  const { user } = useMeta();
  if (!isOwnerBwUser(user)) {
    return (
      <NoticePanel
        mode="no-access"
        title="Co-Owner Governance Clearance Required"
        message="This executive desk is restricted exclusively to Betterway Managing Partners / Co-Owners."
      />
    );
  }
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, isOwner, hasPerm } = useMeta();
  if (!isOwner && !hasPerm('governance.admin_console') && !canAccessAdminLogic(user)) {
    return (
      <NoticePanel
        mode="no-access"
        title="Access Restricted by Owner Policy"
        message="This governance area requires Co-Owner or Office Admin clearance."
      />
    );
  }
  return <>{children}</>;
}

function RbacRouteGuard({ children }: { children: React.ReactNode }) {
  const { rbacPermissions, openEntities, isOwner, loading } = useMeta();
  const location = useLocation();
  if (loading) return <BrandSplashScreen message="Verifying Owner access policy…" />;
  const verdict = canAccessRoutePath(location.pathname, rbacPermissions, isOwner, openEntities);
  // A notice about a task leads to its record; who may not open the task list finds the task under My Work.
  if (!verdict.allowed && location.pathname.startsWith('/e/tasks')) return <Navigate to="/my-work" replace />;
  if (!verdict.allowed) {
    const homeHref = isOwner ? '/owner' : '/home';
    return (
      <div data-testid="rbac-access-restricted" className="max-w-2xl mx-auto py-8">
        <NoticePanel
          mode="no-access"
          title="Access Restricted by Owner Policy"
          message={
            verdict.requiredLabel
              ? `Your current access profile does not include "${verdict.requiredLabel}". Contact your Managing Partner / Co-Owner to request access to this desk.`
              : 'This Betterway OS desk is restricted under your current Owner permission policy.'
          }
          action={
            <Link
              to={homeHref}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E6954] hover:bg-[#0b5645] text-white text-xs font-semibold"
            >
              Go to My Home
            </Link>
          }
        />
      </div>
    );
  }
  return <>{children}</>;
}

function HomeRedirect() {
  const { isOwner } = useMeta();
  return <Navigate to={isOwner ? '/owner' : '/home'} replace />;
}

function WrappedShellRoute({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    <RequireAuth>
      <Shell>
        <RbacRouteGuard>
          {/* A fault stays on its own page: the menu keeps working and the next page starts fresh. */}
          <AppErrorBoundary key={pathname}>
            <Suspense fallback={<BrandSplashScreen message="Opening Betterway Desk…" />}>{children}</Suspense>
          </AppErrorBoundary>
        </RbacRouteGuard>
      </Shell>
    </RequireAuth>
  );
}

/** hub.betterwaymortgages.ae serves the Hub for clients and partners; every path opens it. */
const IS_HUB_HOST = typeof window !== 'undefined' && /^hub\./i.test(window.location.hostname);

export function App() {
  if (IS_HUB_HOST) {
    return (
      <MotionConfig reducedMotion="user">
        <AppErrorBoundary>
          <PartnerPortalPage />
        </AppErrorBoundary>
      </MotionConfig>
    );
  }
  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        <UiCustomiserProvider>
          <AutoUpdateOnNavigation />
          <Suspense fallback={<BrandSplashScreen />}>
          <Routes>
          {/* Public & Standalone Authentication */}
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/accept-invite" element={<AcceptInvite />} />

          {/* Public Client, Partner, Kiosk & App Install Routes */}
          <Route path="/portal" element={<PortalPage />} />
          <Route path="/partner-portal" element={<PartnerPortalPage />} />
          <Route path="/hub/*" element={<PartnerPortalPage />} />
          <Route path="/kiosk" element={<ReceptionQrPage kioskMode />} />
          <Route path="/reception-qr" element={<ReceptionQrPage />} />
          <Route path="/reception-qr/poster" element={<ReceptionQrPosterPage />} />
          <Route path="/qr-approve" element={<WrappedShellRoute><QrApprovePage /></WrappedShellRoute>} />
          <Route path="/card/:slug" element={<PublicDigitalCardPage />} />
          <Route path="/get-app" element={<PublicAppDownloadPage />} />
          <Route path="/app" element={<PublicAppDownloadPage />} />
          <Route path="/get-inside" element={<PublicInsideDownloadPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />

          {/* Standalone Authenticated Routes (Outside OS Shell) */}
          <Route
            path="/inside/*"
            element={
              <RequireAuth>
                <RbacRouteGuard>
                  <InsideApp />
                </RbacRouteGuard>
              </RequireAuth>
            }
          />
          <Route
            path="/print/:entity/:id"
            element={
              <RequireAuth>
                <PrintPage />
              </RequireAuth>
            }
          />

          {/* Main OS Shell Routes */}
          <Route path="/" element={<WrappedShellRoute><HomeRedirect /></WrappedShellRoute>} />
          <Route path="/home" element={<WrappedShellRoute><Launcher /></WrappedShellRoute>} />
          <Route path="/owner" element={<WrappedShellRoute><OwnerRoute><OwnerHome /></OwnerRoute></WrappedShellRoute>} />
          <Route path="/decisions" element={<WrappedShellRoute><OwnerRoute><DecisionsPage /></OwnerRoute></WrappedShellRoute>} />
          <Route path="/owner-suite" element={<WrappedShellRoute><OwnerRoute><OwnerSuitePage /></OwnerRoute></WrappedShellRoute>} />
          <Route path="/withdrawals" element={<WrappedShellRoute><OwnerRoute><WithdrawalsPage /></OwnerRoute></WrappedShellRoute>} />

          <Route path="/dashboard" element={<WrappedShellRoute><Dashboard /></WrappedShellRoute>} />
          <Route path="/advisor-desk" element={<WrappedShellRoute><AdvisorDeskPage /></WrappedShellRoute>} />
          <Route path="/mortgage-desk" element={<WrappedShellRoute><MortgageDeskPage /></WrappedShellRoute>} />
          <Route path="/coordinator" element={<WrappedShellRoute><CoordinatorPage /></WrappedShellRoute>} />
          {/* Older notifications linked to /case-logins/:id — open that case on the coordinator desk */}
          <Route path="/case-logins/:id" element={<CaseLoginRedirect />} />
          <Route path="/pipeline" element={<WrappedShellRoute><PipelinePage /></WrappedShellRoute>} />
          <Route path="/statement-check" element={<WrappedShellRoute><StatementCheckPage /></WrappedShellRoute>} />
          <Route path="/sales" element={<WrappedShellRoute><SalesDisbursalPage /></WrappedShellRoute>} />
          <Route path="/sales-disbursal" element={<WrappedShellRoute><SalesDisbursalPage /></WrappedShellRoute>} />
          <Route path="/calculators" element={<WrappedShellRoute><CalculatorsPage /></WrappedShellRoute>} />
          <Route path="/demo-guide" element={<WrappedShellRoute><DemoGuidePage /></WrappedShellRoute>} />
          <Route path="/demo" element={<WrappedShellRoute><DemoScenariosPage /></WrappedShellRoute>} />
          <Route path="/demo-scenarios" element={<WrappedShellRoute><DemoScenariosPage /></WrappedShellRoute>} />
          <Route path="/academy" element={<WrappedShellRoute><AcademyPage /></WrappedShellRoute>} />
          <Route path="/ai-training" element={<WrappedShellRoute><AcademyPage /></WrappedShellRoute>} />
          <Route path="/partners" element={<WrappedShellRoute><PartnerAgentsPage /></WrappedShellRoute>} />
          <Route path="/partner-agents" element={<WrappedShellRoute><PartnerAgentsPage /></WrappedShellRoute>} />
          <Route path="/digital-cards" element={<WrappedShellRoute><DigitalCardsPage /></WrappedShellRoute>} />
          <Route path="/check-in" element={<WrappedShellRoute><CheckInPage /></WrappedShellRoute>} />
          <Route path="/check-ins" element={<WrappedShellRoute><CheckInsPage /></WrappedShellRoute>} />
          <Route path="/field-duty" element={<WrappedShellRoute><FieldDutyPage /></WrappedShellRoute>} />
          {/* Addresses that notices and older bookmarks use. */}
          <Route path="/field-live-map" element={<Navigate to="/field-live" replace />} />
          <Route path="/call/:id" element={<Navigate to="/inside" replace />} />
          <Route path="/partners/:id" element={<WrappedShellRoute><PartnerAgentsPage /></WrappedShellRoute>} />
          <Route path="/field-live" element={<WrappedShellRoute><FieldLiveMapPage /></WrappedShellRoute>} />
          <Route path="/cold-calling" element={<WrappedShellRoute><ColdCallingPage /></WrappedShellRoute>} />
          <Route path="/calling-lists" element={<WrappedShellRoute><CallingListsPage /></WrappedShellRoute>} />
          <Route path="/cold-calling/followups" element={<WrappedShellRoute><ColdCallingPage /></WrappedShellRoute>} />
          <Route path="/crm" element={<WrappedShellRoute><CrmHubPage /></WrappedShellRoute>} />
          <Route path="/crm-hub" element={<WrappedShellRoute><CrmHubPage /></WrappedShellRoute>} />
          <Route path="/crm-vault" element={<WrappedShellRoute><CrmVaultPage /></WrappedShellRoute>} />
          <Route path="/client-vault" element={<WrappedShellRoute><ClientVaultPage /></WrappedShellRoute>} />
          <Route path="/my-deals" element={<WrappedShellRoute><MyAssignedDealsPage /></WrappedShellRoute>} />
          <Route path="/my-team" element={<WrappedShellRoute><MyTeamPage /></WrappedShellRoute>} />
          <Route path="/command" element={<WrappedShellRoute><CommandCenterPage /></WrappedShellRoute>} />
          <Route path="/command-center" element={<WrappedShellRoute><CommandCenterPage /></WrappedShellRoute>} />
          <Route path="/master-log" element={<WrappedShellRoute><MasterLogPage /></WrappedShellRoute>} />
          <Route path="/expenses" element={<WrappedShellRoute><ExpensesPage /></WrappedShellRoute>} />
          <Route path="/commissions" element={<WrappedShellRoute><CommissionsPage /></WrappedShellRoute>} />
          <Route path="/invoice-designer" element={<WrappedShellRoute><InvoiceDesignerPage /></WrappedShellRoute>} />
          <Route path="/finance/bank-import" element={<WrappedShellRoute><BankImportPage /></WrappedShellRoute>} />
          <Route path="/finance/year-end" element={<WrappedShellRoute><YearEndPage /></WrappedShellRoute>} />
          <Route path="/compliance" element={<WrappedShellRoute><CompliancePage /></WrappedShellRoute>} />
          <Route path="/hr-desk" element={<WrappedShellRoute><HrDeskPage /></WrappedShellRoute>} />
          <Route path="/team" element={<WrappedShellRoute><TeamPage /></WrappedShellRoute>} />
          <Route path="/company-vault" element={<WrappedShellRoute><CompanyStaffVaultPage /></WrappedShellRoute>} />
          <Route path="/onboarding-kits" element={<WrappedShellRoute><OnboardingKitsPage /></WrappedShellRoute>} />
          <Route path="/hr/wps" element={<WrappedShellRoute><TeamPage /></WrappedShellRoute>} />
          <Route path="/enquiries" element={<WrappedShellRoute><EnquiriesPage /></WrappedShellRoute>} />
          <Route path="/assign-work" element={<WrappedShellRoute><AssignWorkPage /></WrappedShellRoute>} />
          <Route path="/team-leads" element={<WrappedShellRoute><TeamLeadsPage /></WrappedShellRoute>} />
          <Route path="/my-expenses" element={<WrappedShellRoute><MyExpensesPage /></WrappedShellRoute>} />
          <Route path="/case-groups" element={<WrappedShellRoute><CaseGroupsPage /></WrappedShellRoute>} />
          <Route path="/pay-salaries" element={<WrappedShellRoute><PaySalariesPage /></WrappedShellRoute>} />
          <Route path="/attendance-sheet" element={<WrappedShellRoute><AttendanceSheetPage /></WrappedShellRoute>} />
          <Route path="/daily-work" element={<WrappedShellRoute><DailyWorkPage /></WrappedShellRoute>} />
          <Route path="/warnings" element={<WrappedShellRoute><WarningsPage /></WrappedShellRoute>} />
          <Route path="/my-work" element={<WrappedShellRoute><MyWorkPage /></WrappedShellRoute>} />
          <Route path="/automations" element={<WrappedShellRoute><AutomationsPage /></WrappedShellRoute>} />
          <Route path="/website" element={<WrappedShellRoute><WebsiteStudioPage /></WrappedShellRoute>} />
          <Route path="/website-studio" element={<WrappedShellRoute><WebsiteStudioPage /></WrappedShellRoute>} />
          <Route path="/utilities" element={<WrappedShellRoute><UtilitiesHubPage /></WrappedShellRoute>} />
          <Route path="/utilities/word" element={<WrappedShellRoute><WordStudioPage /></WrappedShellRoute>} />
          <Route path="/word" element={<WrappedShellRoute><WordStudioPage /></WrappedShellRoute>} />
          <Route path="/word-studio" element={<WrappedShellRoute><WordStudioPage /></WrappedShellRoute>} />
          <Route path="/translator" element={<WrappedShellRoute><TranslatorPage /></WrappedShellRoute>} />
          <Route path="/search" element={<WrappedShellRoute><UnifiedSearchPage /></WrappedShellRoute>} />
          <Route path="/customise-ui" element={<WrappedShellRoute><CustomiseUiPage /></WrappedShellRoute>} />
          <Route path="/mobile-apps" element={<WrappedShellRoute><MobileAppsPage /></WrappedShellRoute>} />
          <Route path="/recycle-bin" element={<WrappedShellRoute><RecycleBinPage /></WrappedShellRoute>} />
          <Route path="/market" element={<WrappedShellRoute><MarketPage /></WrappedShellRoute>} />
          <Route path="/sidebar" element={<Navigate to="/customise-ui" replace />} />

          <Route path="/studio" element={<WrappedShellRoute><StudioPage /></WrappedShellRoute>} />
          <Route path="/studio/:id" element={<WrappedShellRoute><StudioPage /></WrappedShellRoute>} />
          <Route path="/reports" element={<WrappedShellRoute><ReportsPage /></WrappedShellRoute>} />
          <Route path="/calendar" element={<WrappedShellRoute><CalendarPage /></WrappedShellRoute>} />
          <Route path="/meetings" element={<WrappedShellRoute><MeetingsPage /></WrappedShellRoute>} />
          <Route path="/social-media" element={<WrappedShellRoute><SocialMediaPage /></WrappedShellRoute>} />
          <Route path="/roles" element={<WrappedShellRoute><AdminRoute><AdminRolesPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/documents" element={<WrappedShellRoute><DocumentsPage /></WrappedShellRoute>} />
          <Route path="/amortization" element={<WrappedShellRoute><AmortizationSheetPage /></WrappedShellRoute>} />
          <Route path="/documents-tools" element={<WrappedShellRoute><DocumentToolsPage /></WrappedShellRoute>} />
          <Route path="/document-tools" element={<WrappedShellRoute><DocumentToolsPage /></WrappedShellRoute>} />
          <Route path="/bank-forms" element={<WrappedShellRoute><BankFormsPage /></WrappedShellRoute>} />
          <Route path="/profile" element={<WrappedShellRoute><ProfilePage /></WrappedShellRoute>} />
          <Route path="/ai" element={<WrappedShellRoute><AiPage /></WrappedShellRoute>} />
          <Route path="/whatsapp" element={<WrappedShellRoute><WhatsAppPage /></WrappedShellRoute>} />
          <Route path="/email" element={<WrappedShellRoute><EmailPage /></WrappedShellRoute>} />
          <Route path="/chat" element={<WrappedShellRoute><ChatPage /></WrappedShellRoute>} />
          <Route path="/lists" element={<WrappedShellRoute><CustomListsPage /></WrappedShellRoute>} />
          <Route path="/lists/:key" element={<WrappedShellRoute><CustomListsPage /></WrappedShellRoute>} />
          <Route path="/sections" element={<WrappedShellRoute><SectionsPage /></WrappedShellRoute>} />
          <Route path="/integrations" element={<WrappedShellRoute><IntegrationsPage /></WrappedShellRoute>} />

          {/* Admin Governance Routes */}
          <Route path="/admin/users" element={<WrappedShellRoute><AdminRoute><AdminUsersPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/roles" element={<WrappedShellRoute><AdminRoute><AdminRolesPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/settings" element={<WrappedShellRoute><AdminRoute><AdminSettingsPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/audit" element={<WrappedShellRoute><AdminRoute><AdminAuditPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/backup" element={<WrappedShellRoute><AdminRoute><AdminBackupPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/integrations" element={<WrappedShellRoute><AdminRoute><IntegrationsPage /></AdminRoute></WrappedShellRoute>} />
          <Route path="/admin/sections" element={<WrappedShellRoute><AdminRoute><SectionsPage /></AdminRoute></WrappedShellRoute>} />

          {/* Generic Dynamic Entity Ledger Routes */}
          <Route path="/e/:entity" element={<WrappedShellRoute><EntityListPage /></WrappedShellRoute>} />
          <Route path="/e/:entity/new" element={<WrappedShellRoute><EntityFormPage /></WrappedShellRoute>} />
          <Route path="/e/:entity/:id/edit" element={<WrappedShellRoute><EntityFormPage /></WrappedShellRoute>} />
          <Route path="/e/:entity/:id" element={<WrappedShellRoute><EntityRecordPage /></WrappedShellRoute>} />

          <Route path="*" element={<WrappedShellRoute><NoticePanel mode="not-found" /></WrappedShellRoute>} />
        </Routes>
        </Suspense>
        </UiCustomiserProvider>
      </AppErrorBoundary>
    </MotionConfig>
  );
}
