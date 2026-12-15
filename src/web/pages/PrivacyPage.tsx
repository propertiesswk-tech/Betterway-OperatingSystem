import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '@shared/corporate-footer';
import { ActionButton, CorporateFooterBar, SectionCard } from '../ui/kit';

export function PrivacyPage() {
  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-[200px] sm:max-w-none">
            <BwLogo variant="master" className="max-w-full w-auto" style={{ height: 28 }} />
          </div>
          <Link to="/login">
            <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
              Back to Betterway OS
            </ActionButton>
          </Link>
        </div>

        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0E6954]" />
              Betterway Mortgages — Data Protection & Privacy Policy
            </span>
          }
          subtitle={`${BW_COMPANY_NAME} • DET Licence ${BW_DET_LICENCE} • DUL ${BW_DUL_NUMBER}`}
        >
          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-[var(--bwos-muted,#5E6B7B)]">
            <p>
              {BW_COMPANY_NAME} (&ldquo;Betterway&rdquo;) processes borrower, co-applicant, and real-estate partner records solely for UAE Central Bank compliant mortgage advisory, bank credit underwriting submissions, property valuation coordination, and Dubai Land Department transfer readiness.
            </p>
            <p>
              All identity, income, and bank statement uploads within Betterway OS and the Client Portal are encrypted in transit and stored under role-scoped access governance audited by Betterway leadership.
            </p>
            <p>
              For data access, correction, or privacy enquiries, contact our Data Governance Desk at{' '}
              <strong className="text-[var(--bwos-ink,#070E1A)]">{BW_COMPANY_EMAIL}</strong> or{' '}
              <strong className="text-[var(--bwos-ink,#070E1A)]">{BW_COMPANY_PHONE}</strong> ({BW_COMPANY_ADDRESS}).
            </p>
          </div>
        </SectionCard>

        <CorporateFooterBar />
      </div>
    </div>
  );
}
