import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Globe, Mail, MapPin, PhoneCall } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { StaffPhoto } from '../components/ui/staff-photo';
import { apiGet } from '../lib/api';
import { BW_COMPANY_ADDRESS, BW_COMPANY_NAME, BW_COMPANY_PRIMARY_WEBSITE } from '@shared/corporate-footer';
import { ActionButton, CorporateFooterBar } from '../ui/kit';

export function PublicDigitalCardPage() {
  const { slug = 'managing-partner' } = useParams();
  const [card, setCard] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    apiGet<Record<string, unknown>>(`/api/v1/public/vcard/${encodeURIComponent(slug)}`)
      .then((res) => setCard(res))
      .catch(() => setCard({ name: 'Betterway Mortgages Advisor', title: 'Mortgage Consultant', email: 'info@betterwaymortgages.ae', phone: '+971 4 388 8800' }));
  }, [slug]);

  function downloadVcf() {
    const name = String(card?.name || 'Betterway Advisor');
    const title = String(card?.title || 'Mortgage Advisor');
    const phone = String(card?.phone || '+971 4 388 8800');
    const email = String(card?.email || 'info@betterwaymortgages.ae');
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${name}`,
      `ORG:${BW_COMPANY_NAME}`,
      `TITLE:${title}`,
      `TEL;TYPE=WORK,VOICE:${phone}`,
      `EMAIL;TYPE=WORK:${email}`,
      `URL:${BW_COMPANY_PRIMARY_WEBSITE}`,
      'END:VCARD',
    ].join('\n');
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] overflow-hidden shadow-xl">
        <div className="bg-[#070E1A] text-white p-6 text-center space-y-3">
          <div className="flex justify-center">
            <BwLogo variant="nav" style={{ height: 24 }} tone="dark" />
          </div>
          <div className="flex justify-center pt-2">
            <StaffPhoto
              name={String(card?.name || 'Betterway')}
              email={card?.email ? String(card.email) : undefined}
              size={84}
            />
          </div>
          <div>
            <h1 className="text-xl font-bold">{String(card?.name || 'Betterway Mortgage Specialist')}</h1>
            <p className="text-xs text-[#D7B158] font-semibold mt-0.5">{String(card?.title || 'Senior Mortgage Advisor')}</p>
          </div>
        </div>

        <div className="p-6 space-y-3 text-xs">
          <a href={`tel:${String(card?.phone || '+97143888800')}`} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent">
            <PhoneCall className="w-4 h-4 text-[#0E6954]" />
            <span className="font-semibold">{String(card?.phone || '+971 4 388 8800')}</span>
          </a>
          <a href={`mailto:${String(card?.email || 'info@betterwaymortgages.ae')}`} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <Mail className="w-4 h-4 text-[#0E6954]" />
            <span>{String(card?.email || 'info@betterwaymortgages.ae')}</span>
          </a>
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <MapPin className="w-4 h-4 text-[#0E6954] shrink-0" />
            <span>{BW_COMPANY_ADDRESS}</span>
          </div>
          <a href={BW_COMPANY_PRIMARY_WEBSITE} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <Globe className="w-4 h-4 text-[#0E6954]" />
            <span>{BW_COMPANY_PRIMARY_WEBSITE}</span>
          </a>

          <ActionButton variant="primary" size="lg" className="w-full mt-2" icon={<Download className="w-4 h-4" />} onClick={downloadVcf}>
            Save Contact (vCard)
          </ActionButton>
        </div>
      </div>

      <div className="w-full max-w-md">
        <CorporateFooterBar compact />
      </div>
    </div>
  );
}
