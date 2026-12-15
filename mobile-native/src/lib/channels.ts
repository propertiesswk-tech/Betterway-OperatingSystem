// Mirrors INSIDE_CHANNELS in the web OS (src/app/os/inside/page.tsx) so threads are shared with the web.
export const CHANNELS = [
  { id: 'general', label: 'General desk', ownerOnly: false },
  { id: 'urgent-alerts', label: 'Urgent alerts & SOS', ownerOnly: false },
  { id: 'bank-desk', label: 'Bank RM updates', ownerOnly: false },
  { id: 'pre-approvals', label: 'Pre-approvals', ownerOnly: false },
  { id: 'progression', label: 'Valuations & FOL', ownerOnly: false },
  { id: 'disbursals', label: 'Disbursals & payouts', ownerOnly: false },
  { id: 'attendance-checkin', label: 'Attendance', ownerOnly: false },
  { id: 'owners-private', label: 'Owners private', ownerOnly: true },
] as const;

export const dmChannel = (a: string, b: string) => {
  const [first, second] = [a, b].sort();
  return `dm:${first}:${second}`;
};
