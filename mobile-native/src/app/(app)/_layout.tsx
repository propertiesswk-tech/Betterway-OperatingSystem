import { Stack } from 'expo-router';

import { DemoFrame } from '@/components/demo-bar';
import { fontFor, useTheme } from '@/lib/theme';

// Screens opened from a notification or deep link sit on top of the tabs, so Back returns to the app instead of closing it.
export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  const t = useTheme();
  const sheet = { presentation: 'formSheet' as const, sheetGrabberVisible: true, sheetAllowedDetents: [0.75, 1] as number[], headerShown: false };
  return (
    <DemoFrame>
      <Stack
        screenOptions={{
          headerTintColor: t.primary,
          headerStyle: { backgroundColor: t.bg },
          headerTitleStyle: { color: t.text, fontFamily: fontFor(800), fontSize: 18 },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: t.bg },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="case/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="staff/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="thread/[channel]" options={{ title: '' }} />
        <Stack.Screen name="approval/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="new-task" options={sheet} />
        <Stack.Screen name="new-lead" options={sheet} />
        <Stack.Screen name="day-close" options={sheet} />
        {/* The staff day: big titles sit in each screen, so the header only carries Back. */}
        <Stack.Screen name="day-log" options={{ title: '' }} />
        <Stack.Screen name="day-plan" options={{ title: '' }} />
        <Stack.Screen name="team-day" options={{ title: '' }} />
        <Stack.Screen name="my-team" options={{ title: '' }} />
        <Stack.Screen name="person/[id]" options={{ title: '' }} />
        <Stack.Screen name="staff-report" options={{ title: '' }} />
        <Stack.Screen name="staff-reports/index" options={{ title: '' }} />
        <Stack.Screen name="staff-reports/[id]" options={{ title: '' }} />
        <Stack.Screen name="team-builder" options={{ title: '' }} />
        <Stack.Screen name="staff-follow-up" options={{ title: '' }} />
        <Stack.Screen name="staff-question/[id]" options={{ title: '' }} />
        <Stack.Screen name="team-leads" options={{ title: '' }} />
        <Stack.Screen name="assign-work" options={{ title: '' }} />
        <Stack.Screen name="check-ins" options={{ title: '' }} />
        <Stack.Screen name="attendance-sheet" options={{ title: '' }} />
        <Stack.Screen name="case-groups" options={{ title: '' }} />
        <Stack.Screen name="case-group/[id]" options={{ title: '' }} />
        <Stack.Screen name="pay-salaries" options={{ title: '' }} />
        <Stack.Screen name="expenses" options={{ title: '' }} />
        <Stack.Screen name="new-expense" options={sheet} />
        <Stack.Screen name="enquiries/index" options={{ title: '' }} />
        <Stack.Screen name="enquiries/[id]" options={{ title: '' }} />
        <Stack.Screen name="guide" options={{ title: '' }} />
        <Stack.Screen name="demo" options={{ title: '' }} />
        <Stack.Screen name="follow-ups" options={{ title: '' }} />
        <Stack.Screen name="call-sheet/index" options={{ title: '' }} />
        <Stack.Screen name="call-sheet/[id]" options={{ title: '' }} />
        <Stack.Screen name="bank-logins" options={{ title: '' }} />
        <Stack.Screen name="my-cases" options={{ title: '' }} />
        <Stack.Screen name="enquiry/[id]" options={{ title: '' }} />
        <Stack.Screen name="case-file/[id]" options={{ title: '' }} />
        <Stack.Screen name="task/[id]" options={{ title: '' }} />
        <Stack.Screen name="file-view" options={{ title: '' }} />
        <Stack.Screen name="bio-setup" options={{ ...sheet, sheetAllowedDetents: [0.5] }} />
        <Stack.Screen name="advance" options={{ ...sheet, sheetAllowedDetents: [0.6, 1] }} />
        <Stack.Screen name="check-in" dangerouslySingular options={{ presentation: 'fullScreenModal', headerShown: false }} />
        <Stack.Screen name="call/[id]" options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="call-people" options={{ presentation: 'modal', title: 'New call' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="digital-card" options={{ title: '' }} />
        <Stack.Screen name="photo" options={{ title: '' }} />
        <Stack.Screen name="calculator" options={{ title: 'Eligibility & bank offers' }} />
        <Stack.Screen name="mortgage-calculator" options={{ title: 'Mortgage calculator' }} />
        <Stack.Screen name="profile" options={{ title: 'Profile' }} />
        <Stack.Screen name="all-tasks" options={{ title: 'Team tasks' }} />
        <Stack.Screen name="utilities" options={{ title: 'Tools' }} />
        <Stack.Screen name="social-media" options={{ title: 'Social Media' }} />
        <Stack.Screen name="desks" options={{ title: 'All pages' }} />
        <Stack.Screen name="records/[entity]/index" options={{ title: '' }} />
        <Stack.Screen name="records/[entity]/[id]" options={{ title: '' }} />
        <Stack.Screen name="records/[entity]/edit" options={{ title: '' }} />
        <Stack.Screen name="apps" options={{ title: 'Mobile apps' }} />
        <Stack.Screen name="advisor-desk" options={{ title: 'Advisor Desk' }} />
        <Stack.Screen name="desk/[id]" options={{ title: '' }} />
        <Stack.Screen name="academy/index" options={{ title: 'Mortgage Academy' }} />
        <Stack.Screen name="academy/course/[id]" options={{ title: '' }} />
        <Stack.Screen name="academy/lesson/[id]" options={{ title: '' }} />
        <Stack.Screen name="whatsapp" options={{ title: 'Client WhatsApp' }} />
        <Stack.Screen name="wa/[key]" options={{ title: '' }} />
        <Stack.Screen name="phone" options={{ title: 'Office phone line' }} />
        <Stack.Screen name="leads" options={{ title: 'My leads' }} />
        <Stack.Screen name="lead/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="tool/[id]" options={{ title: '' }} />
        <Stack.Screen name="qr" options={{ title: 'Make a QR code' }} />
        <Stack.Screen name="search" options={{ title: 'Search' }} />
        <Stack.Screen name="translator" options={{ title: 'Mortgage glossary' }} />
        <Stack.Screen name="letters" options={{ title: 'Write a letter' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan a document' }} />
        <Stack.Screen name="field-duty" options={{ title: '' }} />
        <Stack.Screen name="field-report" options={{ title: 'Visit report' }} />
        <Stack.Screen name="reports" options={{ title: 'Excel reports' }} />
        <Stack.Screen name="hr/leave" options={{ title: 'Leave' }} />
        <Stack.Screen name="hr/new-leave" options={sheet} />
        <Stack.Screen name="hr/documents" options={{ title: 'HR documents' }} />
        <Stack.Screen name="office/board" options={{ title: 'Home board' }} />
        <Stack.Screen name="office/notes" options={{ title: 'Notes & alarms' }} />
        <Stack.Screen name="office/new-note" options={sheet} />
        <Stack.Screen name="office/invoices" options={{ title: 'Invoices' }} />
        <Stack.Screen name="office/invoice" options={{ title: 'Invoice' }} />
        <Stack.Screen name="office/commissions" options={{ title: 'Agent commissions' }} />
        <Stack.Screen name="office/commission" options={{ title: 'Commission' }} />
        <Stack.Screen name="office/warnings" options={{ title: 'Warnings' }} />
        <Stack.Screen name="office/warning" options={{ title: 'Warning' }} />
      </Stack>
    </DemoFrame>
  );
}
