import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Building2, CheckCircle2, Printer, ShieldCheck, Smartphone, Wifi } from 'lucide-react';
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_COMPANY_PRIMARY_WEBSITE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
  BW_FEE_POLICY,
} from '@shared/corporate-footer';
import { UAE_OFFICE_HOURS_DISPLAY } from '@shared/uae-company-standards';
import { UAE_BANKS } from '@shared/mortgage/banks';
import { ActionButton } from '../../ui/kit';

type PosterSide = 'both' | 'front' | 'back';

export function ReceptionQrPosterPage() {
  const [side, setSide] = useState<PosterSide>('both');
  const [checkinQr, setCheckinQr] = useState('');
  const [portalQr, setPortalQr] = useState('');
  const [appQr, setAppQr] = useState('');

  useEffect(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://os.betterwaymortgages.ae';
    Promise.all([
      QRCode.toDataURL(`${origin}/reception-qr`, {
        width: 320,
        margin: 1,
        color: { dark: '#070E1A', light: '#FFFFFF' },
        errorCorrectionLevel: 'M',
      }),
      QRCode.toDataURL(`${origin}/portal`, {
        width: 220,
        margin: 1,
        color: { dark: '#0E6954', light: '#FFFFFF' },
        errorCorrectionLevel: 'M',
      }),
      QRCode.toDataURL(`${origin}/get-app`, {
        width: 220,
        margin: 1,
        color: { dark: '#070E1A', light: '#FFFFFF' },
        errorCorrectionLevel: 'M',
      }),
    ])
      .then(([c, p, a]) => {
        setCheckinQr(c);
        setPortalQr(p);
        setAppQr(a);
      })
      .catch(() => undefined);
  }, []);

  const showFront = side === 'both' || side === 'front';
  const showBack = side === 'both' || side === 'back';

  return (
    <div className="min-h-screen bg-[#E9E6DE] text-[#070E1A] p-4 sm:p-6 print:p-0 print:bg-white">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          .no-print { display: none !important; }
          .bw-poster-sheet {
            width: 210mm !important;
            min-height: 297mm !important;
            margin: 0 !important;
            border-radius: 0 !important;
            border: none !important;
            box-shadow: none !important;
            page-break-after: always;
          }
          .bw-poster-sheet:last-of-type {
            page-break-after: auto;
          }
        }
      `}</style>

      {/* Top Controls (hidden on print) */}
      <div className="no-print max-w-[210mm] mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-black/10 shadow-sm">
        <div className="flex items-center gap-2">
          <Link to="/reception-qr">
            <ActionButton variant="secondary" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />}>
              Back to Reception QR
            </ActionButton>
          </Link>
          <span className="text-xs font-bold text-[#0E6954] hidden sm:inline">
            Front &amp; Back Duplex A4 Reception Wall Poster
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['both', 'front', 'back'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSide(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer border ${
                side === s
                  ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                  : 'bg-[#F6F4EF] border-black/10'
              }`}
            >
              {s === 'both' ? 'Duplex (Front + Back)' : `${s} Side Only`}
            </button>
          ))}
          <ActionButton variant="primary" size="sm" icon={<Printer className="w-3.5 h-3.5" />} onClick={() => window.print()}>
            Print Duplex A4
          </ActionButton>
        </div>
      </div>

      <div className="space-y-8 print:space-y-0">
        {/* FRONT SIDE: Walk-in Client Check-In QR + Wi-Fi & Portal Info */}
        {showFront && (
          <section
            data-testid="poster-front"
            className="bw-poster-sheet max-w-[210mm] mx-auto bg-white rounded-3xl border border-[#D7B158]/40 shadow-xl overflow-hidden flex flex-col justify-between"
            style={{ minHeight: '280mm', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            {/* Sovereign Header */}
            <div className="bg-[#070E1A] text-white px-8 py-7 border-b-4 border-[#D7B158]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img src="/brand/betterway-icon.svg" alt="Betterway Mortgages" className="w-14 h-14 object-contain rounded-2xl bg-white/10 p-2 border border-[#D7B158]/45" />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-[0.24em] text-[#D7B158]">
                      FRONT SIDE · RECEPTION DESK CHECK-IN
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{BW_COMPANY_NAME}</h1>
                    <div className="text-xs opacity-85 mt-0.5">
                      Oud Metha Headquarters · Dubai, United Arab Emirates
                    </div>
                  </div>
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-[#0E6954] text-white text-xs font-bold border border-[#D7B158]/40">
                  {BW_FEE_POLICY}
                </span>
              </div>
            </div>

            {/* Center QR Showcase */}
            <div className="px-8 py-8 flex-1 flex flex-col justify-center space-y-7">
              <div className="text-center space-y-2">
                <div className="text-xs font-bold uppercase tracking-[0.22em] text-[#0E6954]">
                  WELCOME TO BETTERWAY MORTGAGES
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#070E1A]">
                  Walk-In Client &amp; Staff Reception Check-In
                </h2>
                <p className="text-sm text-[#516075] max-w-xl mx-auto">
                  Scan the QR code below with your smartphone camera to check in at reception, access your isolated Client Mortgage Portal, or verify office attendance.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-stretch">
                <div className="p-6 rounded-3xl bg-[#F6F4EF] border-2 border-[#0E6954]/35 flex flex-col items-center text-center justify-between">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#0E6954]">
                    1. Reception Check-In QR
                  </div>
                  <div className="my-4 p-4 rounded-2xl bg-white border border-black/10 shadow-sm">
                    {checkinQr && <img src={checkinQr} alt="Walk-In Reception Check-In QR" className="w-48 h-48 object-contain" />}
                  </div>
                  <div className="text-xs text-[#516075]">
                    Instant walk-in registration &amp; HMAC staff attendance verification
                  </div>
                </div>

                <div className="p-6 rounded-3xl bg-[#070E1A] text-white border-2 border-[#D7B158]/45 flex flex-col items-center text-center justify-between">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#D7B158]">
                    2. Isolated Client Portal QR
                  </div>
                  <div className="my-4 p-4 rounded-2xl bg-white shadow-sm">
                    {portalQr && <img src={portalQr} alt="Client Portal QR" className="w-44 h-44 object-contain" />}
                  </div>
                  <div className="text-xs text-white/85">
                    Upload KYC documents securely &amp; track your 12-stage bank progress live
                  </div>
                </div>
              </div>

              {/* Wi-Fi & Office Desk Info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-2xl bg-[#EDF7F4] border border-[#C5E4DA] space-y-1">
                  <div className="font-bold text-[#0E6954] flex items-center gap-1.5">
                    <Wifi className="w-4 h-4" /> Guest &amp; Office Wi-Fi
                  </div>
                  <div className="font-mono font-extrabold text-sm">Betterway_Mortgage</div>
                  <div className="text-[#516075]">Ask Reception Desk for guest passphrase</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#DEDAD0] space-y-1">
                  <div className="font-bold text-[#070E1A] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0E6954]" /> Advisory Hours
                  </div>
                  <div className="font-semibold">{UAE_OFFICE_HOURS_DISPLAY}</div>
                  <div className="text-[#516075]">{BW_COMPANY_PHONE}</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#DEDAD0] space-y-1">
                  <div className="font-bold text-[#070E1A] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#0E6954]" /> Direct Advisory
                  </div>
                  <div className="font-semibold text-[#0E6954]">{BW_COMPANY_PRIMARY_WEBSITE}</div>
                  <div className="text-[#516075]">{BW_COMPANY_EMAIL}</div>
                </div>
              </div>
            </div>

            {/* Footer Band */}
            <div className="bg-[#FAF9F6] border-t border-[#DEDAD0] px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#516075]">
              <span>{BW_COMPANY_ADDRESS}</span>
              <span className="font-mono font-bold text-[#070E1A]">DET {BW_DET_LICENCE} · DUL {BW_DUL_NUMBER}</span>
            </div>
            <div
              className="h-3 w-full"
              style={{ background: 'linear-gradient(135deg,#0E6954 0%,#0E6954 32%,#D7B158 32%,#D7B158 34%,#070E1A 34%,#070E1A 100%)' }}
            />
          </section>
        )}

        {/* BACK SIDE: Corporate Credentials DET 1193921, DUL CC5804, 24-Bank Partner Overview */}
        {showBack && (
          <section
            data-testid="poster-back"
            className="bw-poster-sheet max-w-[210mm] mx-auto bg-white rounded-3xl border border-[#D7B158]/40 shadow-xl overflow-hidden flex flex-col justify-between"
            style={{ minHeight: '280mm', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            <div className="bg-[#0E6954] text-white px-8 py-6 border-b-4 border-[#D7B158] flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#ECD9A2]">
                  BACK SIDE · CORPORATE CREDENTIALS &amp; 24-BANK PANEL
                </div>
                <h2 className="text-2xl font-extrabold mt-0.5">{BW_COMPANY_NAME}</h2>
                <div className="text-xs opacity-90">
                  Dubai Department of Economy &amp; Tourism (DET) Licence #{BW_DET_LICENCE} · Dubai Unified Licence (DUL) {BW_DUL_NUMBER}
                </div>
              </div>
              <img src="/brand/betterway-icon.svg" alt="" className="w-12 h-12 object-contain" />
            </div>

            <div className="px-8 py-6 flex-1 space-y-6 text-xs">
              {/* Regulatory Pillar Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-[#070E1A] text-white border border-[#D7B158]/40">
                  <div className="text-[10px] font-bold uppercase text-[#D7B158]">Trade Licence</div>
                  <div className="text-xl font-extrabold font-mono mt-1">DET {BW_DET_LICENCE}</div>
                  <div className="text-[11px] opacity-80">DUL Unified ID: {BW_DUL_NUMBER}</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#EDF7F4] border border-[#C5E4DA]">
                  <div className="text-[10px] font-bold uppercase text-[#0E6954]">Client Fee Policy</div>
                  <div className="text-xl font-extrabold text-[#0E6954] mt-1">{BW_FEE_POLICY}</div>
                  <div className="text-[11px] text-[#516075]">Remunerated directly by partner UAE banks</div>
                </div>
                <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#DEDAD0]">
                  <div className="text-[10px] font-bold uppercase text-[#8A6518]">CBUAE Governance</div>
                  <div className="text-xl font-extrabold text-[#070E1A] mt-1">50% DBR · 85% LTV</div>
                  <div className="text-[11px] text-[#516075]">Salaried, Self-Employed &amp; Non-Resident</div>
                </div>
              </div>

              {/* 24-Bank Partner Overview */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-[#D7B158] pb-1.5">
                  <div className="font-extrabold text-sm text-[#070E1A] flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-[#0E6954]" />
                    24 UAE Conventional &amp; Islamic Banking Partners
                  </div>
                  <span className="text-[11px] font-semibold text-[#0E6954]">Direct Sales Agency (DSA) Panel</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {UAE_BANKS.map((b) => (
                    <div
                      key={b.id}
                      className="px-3 py-2 rounded-xl bg-[#FAF9F6] border border-[#DEDAD0] flex items-center justify-between gap-2"
                    >
                      <span className="font-bold text-[11px] truncate">{b.name}</span>
                      <span className="text-[10px] font-mono text-[#0E6954] shrink-0">{b.type}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Betterway ONE Mobile App Download Block */}
              <div className="p-4 rounded-2xl bg-[#F6F4EF] border border-[#DEDAD0] flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {appQr && <img src={appQr} alt="Download Betterway ONE QR" className="w-20 h-20 rounded-xl bg-white p-1.5 border border-black/10" />}
                  <div className="space-y-1">
                    <div className="font-extrabold text-sm flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 text-[#0E6954]" />
                      Betterway ONE Staff &amp; Advisory Suite
                    </div>
                    <div className="text-[#516075]">
                      Scan to install the official mobile companion app or scan desktop sign-in QR via <span className="font-mono">/qr-approve</span>.
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-[#0E6954] font-bold">
                  {BW_COMPANY_PRIMARY_WEBSITE}
                  <div className="text-[#516075] font-normal">{BW_COMPANY_PHONE}</div>
                </div>
              </div>
            </div>

            <div
              className="h-3 w-full"
              style={{ background: 'linear-gradient(135deg,#070E1A 0%,#070E1A 34%,#D7B158 34%,#D7B158 36%,#0E6954 36%,#0E6954 100%)' }}
            />
          </section>
        )}
      </div>
    </div>
  );
}
