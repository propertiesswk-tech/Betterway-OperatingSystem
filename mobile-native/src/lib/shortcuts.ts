import { router, type Href } from 'expo-router';

import type { IconName } from '@/components/icon';
import { useAuth } from './auth';
import { openInside } from './inside';
import { useLiveConnected } from './live';
import { MY_DAY_AREAS, type MyDay } from './staff-day';
import type { ChannelSummary } from './types';
import { useApi } from './use-api';

const INSIDE_ICON = require('@/../assets/brand/inside-icon.png');

export type Shortcut = { key: string; label: string; icon: IconName; image?: number; badge?: number; dot?: boolean; onPress: () => void };

/** How many shortcuts the home screen shows. The others are at the top of All pages. */
export const HOME_SHORTCUTS = 8;

/** The eight on Home by role, most used first. One that a person may not open is replaced by the next in the full list. */
const FIRST: Record<string, string[]> = {
  OWNER: ['inside', 'enquiries', 'leads', 'assign', 'my-team', 'report', 'expenses', 'month'],
  HR_MANAGER: ['att', 'inside', 'enquiries', 'assign', 'my-team', 'follow-up', 'month', 'salaries'],
  OFFICE_ADMIN: ['att', 'inside', 'enquiries', 'assign', 'my-team', 'follow-up', 'expenses', 'month'],
  OPERATIONS_MANAGER: ['att', 'inside', 'enquiries', 'leads', 'calls', 'assign', 'my-team', 'follow-up'],
  TEAM_MANAGER: ['att', 'inside', 'enquiries', 'leads', 'calls', 'assign', 'my-team', 'follow-up'],
  IT_MARKETING: ['att', 'inside', 'enquiries', 'leads', 'calls', 'social', 'my-team', 'expenses'],
  STAFF: ['att', 'inside', 'calls', 'leads', 'enquiries', 'my-team', 'expenses', 'cards'],
};
const FOLLOWS_UP = ['HR_MANAGER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'];

const go = (href: Href) => () => router.push(href);

/** Every shortcut this person may use, the everyday ones first, with the day and the number of enquiries waiting. */
export function useShortcuts(): { items: Shortcut[]; day: MyDay | undefined; reloadDay: () => void; waiting: number } {
  const { user, hasPerm } = useAuth();
  const live = useLiveConnected();
  const owner = !!user?.isOwner;
  const role = owner ? 'OWNER' : String(user?.role ?? '');
  const may = (perm: string | string[]) => owner || hasPerm(perm);

  const { data: day, reload: reloadDay } = useApi<MyDay>('/my-day', { pollMs: 120_000, areas: MY_DAY_AREAS });
  const canInside = may('tools.meetings_pbx_inside');
  const chat = useApi<{ channels: Record<string, ChannelSummary>; totalUnread?: number }>(canInside ? '/chat?summary=1' : null, {
    pollMs: live ? 120_000 : 60_000,
  });
  // Without the enquiries permission the list holds only the ones given to this person.
  const answers = may(['crm.enquiries_desk', 'crm.leads_create_edit']);
  const desk = useApi<{ counts: { waiting: number } }>(answers ? '/enquiry-desk?show=waiting' : null, { pollMs: 60_000, areas: ['enquiries'] });
  const waiting = desk.data?.counts.waiting ?? 0;

  const today = day?.attendance.today;
  const attendance: Shortcut = !today?.checkIn
    ? { key: 'att', icon: 'qr', label: 'Check in', dot: !!day?.working, onPress: go('/check-in') }
    : { key: 'att', icon: today.checkOut ? 'checkCircle' : 'clock', label: today.checkOut ? 'Day closed' : 'Close day', onPress: go('/day-close') };

  const all: (Shortcut & { allowed?: boolean })[] = [
    { ...attendance, allowed: !owner },
    { key: 'inside', icon: 'chat', image: INSIDE_ICON, label: 'Inside', badge: chat.data?.totalUnread ?? 0, onPress: () => void openInside(), allowed: canInside },
    { key: 'enquiries', icon: 'inbox', label: 'Enquiries', badge: waiting, onPress: go('/enquiries'), allowed: answers },
    { key: 'leads', icon: 'personAdd', label: 'Leads', onPress: go({ pathname: '/my-cases', params: { view: 'enquiries' } }), allowed: may(['crm.leads_create_edit', 'crm.leads_view_all']) },
    { key: 'calls', icon: 'call', label: 'Calls', onPress: go('/call-sheet'), allowed: may('crm.cold_calling_desk') },
    { key: 'assign', icon: 'send', label: 'Assign work', onPress: go('/assign-work'), allowed: may(['crm.calling_lists_manage', 'crm.leads_view_all']) },
    { key: 'my-team', icon: 'team', label: 'My team', onPress: go('/my-team') },
    { key: 'follow-up', icon: 'reply', label: 'Follow up', onPress: go('/staff-follow-up'), allowed: owner || FOLLOWS_UP.includes(role) },
    { key: 'report', icon: 'trend', label: 'Staff report', onPress: go('/staff-report'), allowed: owner || FOLLOWS_UP.includes(role) },
    { key: 'reports', icon: 'flag', label: 'Reports', onPress: go('/staff-reports'), allowed: owner },
    { key: 'expenses', icon: 'money', label: 'Expenses', onPress: go('/expenses') },
    { key: 'month', icon: 'calendar', label: 'Attendance', onPress: go('/attendance-sheet') },
    { key: 'approve-in', icon: 'shield', label: 'Check-ins', onPress: go('/check-ins'), allowed: may(['governance.hr_360_dossiers', 'governance.field_gps_monitor']) },
    { key: 'salaries', icon: 'bank', label: 'Pay salaries', onPress: go('/pay-salaries'), allowed: may('governance.wps_payroll_eosb') },
    { key: 'cards', icon: 'card', label: 'My card', onPress: go('/digital-card') },
    { key: 'social', icon: 'globe', label: 'Social media', onPress: go('/social-media'), allowed: may('tools.social_media_hub') },
    { key: 'desk', icon: 'pipeline', label: 'Advisor desk', onPress: go('/advisor-desk'), allowed: may(['mortgage.eligibility_run', 'crm.cold_calling_desk']) },
    { key: 'elig', icon: 'approvals', label: 'Eligibility', onPress: go('/calculator'), allowed: may('mortgage.calculators_access') },
    { key: 'proposal', icon: 'doc', label: 'Proposal', onPress: go({ pathname: '/calculator', params: { tab: 'proposal' } }), allowed: may('mortgage.proposal_generate') },
    { key: 'calc', icon: 'calculator', label: 'Calculator', onPress: go('/mortgage-calculator'), allowed: may('mortgage.calculators_access') },
    { key: 'field', icon: 'pin', label: 'Visits', onPress: go('/field-duty'), allowed: may(['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk']) },
    { key: 'leave', icon: 'clock', label: 'Leave', onPress: go('/hr/leave') },
    { key: 'hrdocs', icon: 'folder', label: 'HR papers', onPress: go('/hr/documents') },
    { key: 'academy', icon: 'book', label: 'Academy', onPress: go('/academy'), allowed: may('tools.academy_access') },
    { key: 'guide', icon: 'help', label: 'Button guide', onPress: go('/guide') },
    { key: 'utilities', icon: 'bolt', label: 'Tools', onPress: go('/utilities'), allowed: may(['tools.document_word_pdf_studio', 'mortgage.calculators_access']) },
  ];
  const first = FIRST[role] ?? FIRST.STAFF;
  const rank = (s: Shortcut) => (first.includes(s.key) ? first.indexOf(s.key) : first.length);
  const items = all.filter((s) => s.allowed !== false).sort((x, y) => rank(x) - rank(y));
  return { items, day, reloadDay, waiting };
}
