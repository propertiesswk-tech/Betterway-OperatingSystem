import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Globe, Mail, MapPin, PhoneCall } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { StaffPhoto } from '../components/ui/staff-photo';
import { apiGet } from '../lib/api';
import { BW_COMPANY_ADDRESS, BW_COMPANY_EMAIL, BW_COMPANY_NAME, BW_COMPANY_PHONE, BW_COMPANY_PRIMARY_WEBSITE } from '@shared/corporate-footer';
import { ActionButton, CorporateFooterBar } from '../ui/kit';

interface PublicCard {
  name: string;
  title: string;
  email: string;
  phone: string;
  photo: string;
}

export function PublicDigitalCardPage() {
  const { slug = '' } = useParams();
  const [card, setCard] = useState<PublicCard | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    setMissing(false);
    setCard(null);
    apiGet<{ card: PublicCard }>(`/api/v1/public/card/${encodeURIComponent(slug)}`)
      .then((res) => setCard(res.card))
      .catch(() => setMissing(true));
  }, [slug]);

  // A leaver's card is switched off. Show the company's own details, never made-up ones.
  const phone = card?.phone || BW_COMPANY_PHONE;
  const email = card?.email || BW_COMPANY_EMAIL;

  return (
    <div className="min-h-screen bg-[var(--bwos-bg,#F1EFE9)] text-[var(--bwos-ink,#070E1A)] p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.1))] overflow-hidden shadow-xl">
        <div className="bg-[#070E1A] text-white p-6 text-center space-y-3">
          <div className="flex justify-center">
            <BwLogo variant="nav" style={{ height: 24 }} tone="dark" />
          </div>
          {card && (
            <div className="flex justify-center pt-2">
              <StaffPhoto name={card.name} photo={card.photo || undefined} size={84} />
            </div>
          )}
          <div>
            <h1 className="text-xl font-bold">{card ? card.name : missing ? BW_COMPANY_NAME : 'Loading…'}</h1>
            <p className="text-xs text-[#D7B158] font-semibold mt-0.5">
              {card ? card.title : missing ? 'This business card is no longer active. You can reach the office here.' : ' '}
            </p>
          </div>
        </div>

        <div className="p-6 space-y-3 text-xs">
          <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] hover:border-[#0E6954] border border-transparent">
            <PhoneCall className="w-4 h-4 text-[#0E6954]" />
            <span className="font-semibold">{phone}</span>
          </a>
          <a href={`mailto:${email}`} className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <Mail className="w-4 h-4 text-[#0E6954]" />
            <span>{email}</span>
          </a>
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <MapPin className="w-4 h-4 text-[#0E6954] shrink-0" />
            <span>{BW_COMPANY_ADDRESS}</span>
          </div>
          <a href={`https://${BW_COMPANY_PRIMARY_WEBSITE}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
            <Globe className="w-4 h-4 text-[#0E6954]" />
            <span>{BW_COMPANY_PRIMARY_WEBSITE}</span>
          </a>

          {card && (
            <a href={`/api/v1/public/vcard/${encodeURIComponent(slug)}`} download className="block">
              <ActionButton variant="primary" size="lg" className="w-full mt-2" icon={<Download className="w-4 h-4" />}>
                Save contact
              </ActionButton>
            </a>
          )}
        </div>
      </div>

      <div className="w-full max-w-md">
        <CorporateFooterBar compact />
      </div>
    </div>
  );
}
