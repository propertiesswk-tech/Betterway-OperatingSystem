import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Contact, Download, Globe, Mail, MapPin, MessageCircle, PhoneCall } from 'lucide-react';
import { BwLogo } from '../components/BwBrand';
import { StaffPhoto } from '../components/ui/staff-photo';
import { apiGet } from '../lib/api';
import { BW_COMPANY_ADDRESS, BW_COMPANY_EMAIL, BW_COMPANY_NAME, BW_COMPANY_PHONE, BW_COMPANY_PRIMARY_WEBSITE } from '@shared/corporate-footer';
import { phoneText } from '@shared/phone';
import { CorporateFooterBar } from '../ui/kit';

interface PublicCard {
  name: string;
  title: string;
  email: string;
  phone: string;
  photo: string;
  nameAr: string;
  linkedin: string;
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

  const digits = phone.replace(/\D/g, '');
  const row = 'flex min-h-12 items-center gap-3 border-b border-[var(--bwos-border,rgba(7,14,26,0.1))] py-3 text-sm last:border-b-0';
  const icon = 'h-4 w-4 shrink-0 text-[#0E6954]';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F1EFE9] p-4 text-[#070E1A] sm:p-8">
      <main className="w-full max-w-md overflow-hidden rounded-2xl border border-[rgba(7,14,26,0.1)] bg-white shadow-xl">
        <div className="bg-[#070E1A] px-7 py-8">
          <BwLogo tone="dark" style={{ height: 40 }} />
        </div>
        <div className="p-7">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold leading-tight">{card ? card.name : missing ? BW_COMPANY_NAME : ' '}</h1>
              {card?.nameAr && <p lang="ar" dir="rtl" className="mt-1 text-left text-base text-[#516075]">{card.nameAr}</p>}
              <p className="mt-1 text-sm font-semibold text-[#0E6954]">{card ? card.title : missing ? 'This card is no longer active. You can reach the office here.' : ' '}</p>
            </div>
            {card?.photo && <StaffPhoto name={card.name} photo={card.photo} size={72} />}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5">
            {card && (
              <a href={`/api/v1/public/vcard/${encodeURIComponent(slug)}`} download className="col-span-2 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0E6954] text-sm font-semibold text-white hover:bg-[#0b5645]">
                <Download className="h-4 w-4" /> Save contact
              </a>
            )}
            <a href={`tel:+${digits}`} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-[rgba(7,14,26,0.16)] text-sm font-semibold hover:bg-[#F6F4EF]">
              <PhoneCall className={icon} /> Call
            </a>
            <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-[rgba(7,14,26,0.16)] text-sm font-semibold hover:bg-[#F6F4EF]">
              <MessageCircle className={icon} /> WhatsApp
            </a>
          </div>

          <div className="mt-5">
            <p className={row}><PhoneCall className={icon} /> {phoneText(phone)}</p>
            <a href={`mailto:${email}`} className={`${row} break-all hover:text-[#0E6954]`}><Mail className={icon} /> {email}</a>
            <a href={`https://${BW_COMPANY_PRIMARY_WEBSITE}`} target="_blank" rel="noreferrer" className={`${row} hover:text-[#0E6954]`}><Globe className={icon} /> {BW_COMPANY_PRIMARY_WEBSITE}</a>
            {card?.linkedin && <a href={card.linkedin} target="_blank" rel="noreferrer" className={`${row} hover:text-[#0E6954]`}><Contact className={icon} /> LinkedIn</a>}
            <p className={row}><MapPin className={icon} /> {BW_COMPANY_ADDRESS}</p>
          </div>
        </div>
      </main>
      <div className="w-full max-w-md">
        <CorporateFooterBar compact />
      </div>
    </div>
  );
}
