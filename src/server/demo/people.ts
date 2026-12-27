// The invented people of the demo account. One seat for every place in the company, so every role can be tried.
// Names, numbers and addresses belong to nobody: .example can never receive mail, and the numbers are not in use.
import type { BwRole } from '../../shared/bw-staff-access'

export interface DemoPerson {
  empCode: string
  name: string
  nameAr: string
  email: string
  phone: string
  role: BwRole
  title: string
  /** What this person's day looks like, for the list of people one can switch to. */
  about: string
}

const mail = (n: string) => `${n}@demo-betterway.example`

export const DEMO_PEOPLE: readonly DemoPerson[] = [
  { empCode: 'BW-001', name: 'Layla Haddad', nameAr: 'ليلى حداد', email: mail('layla'), phone: '+971500000101', role: 'OWNER', title: 'Co-Owner — Managing Partner', about: 'Sees everything. Approves payouts, deletions and withdrawals together with the other Co-Owner.' },
  { empCode: 'BW-002', name: 'Omar Nasser', nameAr: 'عمر ناصر', email: mail('omar'), phone: '+971500000102', role: 'OWNER', title: 'Co-Owner — Founder', about: 'The second Owner: gives the second yes on everything that needs two.' },
  { empCode: 'BW-000', name: 'Priya Menon', nameAr: 'بريا مينون', email: mail('priya'), phone: '+971500000100', role: 'OFFICE_ADMIN', title: 'Office Administrator', about: 'Reception QR, papers, invoices, bulk calling sheets and staff expenses.' },
  { empCode: 'BW-003', name: 'Daniel Brooks', nameAr: 'دانيال بروكس', email: mail('daniel'), phone: '+971500000103', role: 'TEAM_MANAGER', title: 'Sales Team Manager', about: 'Runs the sales team: gives out leads, follows plans and reports to the Owners.' },
  { empCode: 'BW-004', name: 'Fatima Rahman', nameAr: 'فاطمة رحمن', email: mail('fatima'), phone: '+971500000104', role: 'OPERATIONS_MANAGER', title: 'Operations Manager', about: 'Takes files to the banks: submissions, valuations, final offers, NOC and transfer day.' },
  { empCode: 'BW-005', name: 'Sofia Petrova', nameAr: 'صوفيا بتروفا', email: mail('sofia'), phone: '+971500000105', role: 'HR_MANAGER', title: 'HR & Licensing Manager', about: 'Attendance, leave, salaries, warnings, visas and licences.' },
  { empCode: 'BW-006', name: 'Kenji Mori', nameAr: 'كينجي موري', email: mail('kenji'), phone: '+971500000106', role: 'IT_MARKETING', title: 'Marketing & IT Lead', about: 'Website, social media, enquiries from campaigns, and the system itself.' },
  { empCode: 'BW-007', name: 'Yousef Karim', nameAr: 'يوسف كريم', email: mail('yousef'), phone: '+971500000107', role: 'ADVISOR', title: 'Senior Mortgage Advisor', about: 'Calls, leads and own cases. The best place to start for sales staff.' },
  { empCode: 'BW-008', name: 'Grace Santos', nameAr: 'غريس سانتوس', email: mail('grace'), phone: '+971500000108', role: 'ADVISOR', title: 'Senior Mortgage Advisor', about: 'A second advisor, late with some follow-ups, so you can see how that looks to a manager.' },
]
