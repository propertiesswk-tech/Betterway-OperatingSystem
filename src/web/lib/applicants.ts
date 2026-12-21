import { applicantOwnerLabel, coApplicantNumber } from '@shared/mortgage/workflow';

export interface CoApplicantInfo {
  fullName?: string;
  relationshipToMain?: string;
  phone?: string;
  email?: string;
  employmentType?: string;
  monthlyIncomeAed?: number;
}

interface CaseWithApplicants {
  mainApplicant?: { fullName?: string };
  coApplicants?: CoApplicantInfo[] | null;
  coBorrower?: CoApplicantInfo | null;
}

/** Everyone applying with the main applicant (older API answers carry only coBorrower). */
export function coApplicantsOf(c: CaseWithApplicants | null | undefined): CoApplicantInfo[] {
  if (!c) return [];
  if (c.coApplicants?.length) return c.coApplicants;
  return c.coBorrower?.fullName ? [c.coBorrower] : [];
}

/** "Main applicant · Ahmed Khan", "Co-applicant 2 · Sara Khan" or "Property". */
export function documentOwnerLabel(owner: string, c?: CaseWithApplicants | null): string {
  const label = applicantOwnerLabel(owner);
  const n = coApplicantNumber(owner);
  const name = owner === 'main_applicant' ? c?.mainApplicant?.fullName : n ? coApplicantsOf(c)[n - 1]?.fullName : undefined;
  return name ? `${label} · ${name}` : label;
}

/** Each person (and the property) with documents on the case, in order, with how many documents they have. */
export function documentOwnerTabs(docs: Array<{ owner: string }>): Array<{ owner: string; label: string; count: number }> {
  const rank = (o: string) => (o === 'main_applicant' ? 0 : o === 'property' ? 1000 : (coApplicantNumber(o) ?? 999));
  const counts = new Map<string, number>();
  for (const d of docs) counts.set(d.owner, (counts.get(d.owner) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([owner, count]) => ({ owner, label: applicantOwnerLabel(owner), count }));
}
