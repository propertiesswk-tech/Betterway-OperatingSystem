import React from 'react';
import { employmentProfileLabel, residencyLabel } from '@shared/mortgage/workflow';
import { fmtMoney } from '../../lib/format';

// The order the new case form asks in; anything else saved on the case follows.
const ORDER = [
  'fullName',
  'phone',
  'whatsapp',
  'email',
  'workEmail',
  'nationality',
  'dateOfBirth',
  'residency',
  'maritalStatus',
  'dependents',
  'relationshipToMain',
  'employmentType',
  'employerOrCompanyName',
  'jobTitle',
  'yearsInJob',
  'monthlyIncomeAed',
  'otherIncomeAed',
  'salaryBank',
  'personalLoanEmiAed',
  'carLoanEmiAed',
  'existingMortgageEmiAed',
  'otherEmiAed',
  'creditCardLimitsAed',
  'existingEmisAed',
  'aecbStatus',
  'liabilitiesNotes',
  'transactionType',
  'propertyStatus',
  'emirate',
  'propertyType',
  'community',
  'projectOrBuilding',
  'propertyValueAed',
  'requestedLoanAed',
  'ltvPct',
  'downPaymentAed',
  'tenureYears',
  'isFirstHome',
  'isOffPlan',
  'preferredBanks',
];

const LABELS: Record<string, string> = {
  fullName: 'Name',
  phone: 'UAE mobile',
  workEmail: 'Work email',
  dateOfBirth: 'Date of birth',
  employerOrCompanyName: 'Employer / company',
  existingEmisAed: 'All EMIs (AED / month)',
  aecbStatus: 'Credit history (AECB)',
  transactionType: 'Mortgage purpose',
  projectOrBuilding: 'Project / building',
  requestedLoanAed: 'Loan wanted (AED)',
  ltvPct: 'LTV (%)',
  isFirstHome: 'First property in the UAE',
  isOffPlan: 'Off-plan',
  relationshipToMain: 'Relationship',
};

/** "monthlyIncomeAed" → "Monthly income (AED)", as the phone app labels saved fields. */
export function factLabel(key: string): string {
  if (LABELS[key]) return LABELS[key]!;
  const unit = /Aed$/.test(key) ? ' (AED)' : /Pct$/.test(key) ? ' (%)' : '';
  const words = key
    .replace(/(Aed|Pct)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bemi\b/, 'EMI');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${unit}`;
}

export function factValue(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (key === 'residency') return residencyLabel(String(v));
  if (key === 'employmentType') return employmentProfileLabel(String(v));
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return /Aed$/.test(key) ? fmtMoney(v) : /Pct$/.test(key) ? `${v}%` : String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x !== 'object').join(', ');
  if (typeof v === 'object') return '';
  return String(v);
}

/** Every saved detail of an applicant or the property, in the form's order. Passwords and tokens are never shown. */
export function CaseFacts({ title, obj, testId }: { title: string; obj: Record<string, unknown> | null | undefined; testId?: string }) {
  const entries = Object.entries(obj ?? {}).filter(([k]) => !/password|token|secret/i.test(k));
  entries.sort(([a], [b]) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    return (ia < 0 ? ORDER.length : ia) - (ib < 0 ? ORDER.length : ib);
  });
  const rows = entries.map(([k, v]) => [factLabel(k), factValue(k, v)] as const).filter(([, v]) => v);
  return (
    <div className="p-3.5 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]" data-testid={testId}>
      <div className="font-bold text-[#0E6954] uppercase text-[10.5px] mb-1.5">{title}</div>
      {rows.length === 0 ? (
        <div className="opacity-60">Not filled in yet</div>
      ) : (
        <dl className="divide-y divide-black/5">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 py-1">
              <dt className="opacity-70">{k}</dt>
              <dd className="font-semibold text-right break-words">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
