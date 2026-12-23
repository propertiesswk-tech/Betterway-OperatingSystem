import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  BadgeCheck,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FlipHorizontal2,
  Image as ImageIcon,
  Linkedin,
  Mail,
  Plus,
  UserSquare2,
  Video,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import { BW_STAFF_ACCOUNTS } from '@shared/bw-staff-access';
import {
  CARD_FINISHES,
  generateBusinessCardBackSvg,
  generateBusinessCardFrontSvg,
  generateCorporateEmailSignatureHtml,
  generateLinkedInBannerSvg,
  generateStaffVCard,
  generateVideoBackdropSvg,
  getStaffVcardApiUrl,
  rasterizeSvgToPngBlob,
  type CardFinishId,
  type DigitalCardStaffProfile,
} from '@shared/assets/staff-digital-assets';
import { useMeta } from '../../lib/meta';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function DigitalCardsPage() {
  const toast = useToast();
  const [cards, setCards] = useState<Array<Record<string, unknown>>>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>(BW_STAFF_ACCOUNTS[0].slug);
  const [finish, setFinish] = useState<CardFinishId>('nfc-metal');
  const [viewMode, setViewMode] = useState<'side-by-side' | 'flip'>('side-by-side');
  const [flipped, setFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedSig, setCopiedSig] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const canIssue = useMeta().hasPerm('governance.hr_360_dossiers');
  // Issue new card form
  const [fullName, setFullName] = useState('');
  const [designation, setDesignation] = useState('Mortgage Advisor');
  const [slug, setSlug] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+971 55 155 4680');

  async function load() {
    try {
      const res = await apiGet<{ cards?: Array<Record<string, unknown>> }>('/api/digital-cards');
      setCards(Array.isArray(res?.cards) ? res.cards : []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Live directory driven from DB digital_cards (propagated whenever Owners edit staff accounts), falling back to default seats
  const staffDirectory = useMemo<DigitalCardStaffProfile[]>(() => {
    const map = new Map<string, DigitalCardStaffProfile>();
    const canonicalBySlug = new Map(BW_STAFF_ACCOUNTS.map((s) => [s.slug, s]));
    for (const c of cards) {
      const s = String(c.slug || '').trim();
      if (!s) continue;
      const canon = canonicalBySlug.get(s);
      map.set(s, {
        slug: s,
        name: String(c.full_name || canon?.name || 'Betterway Advisor'),
        nameAr: c.name_ar ? String(c.name_ar) : canon?.nameAr,
        designation: String(c.designation || canon?.designation || 'Mortgage Advisor'),
        department: c.department ? String(c.department) : canon?.department || 'Advisory',
        empCode: canon?.empCode,
        email: String(c.email || canon?.email || 'info@betterwaymortgages.ae'),
        phone: String(c.phone || canon?.phone || '+971 55 155 4680'),
        linkedin: c.linkedin_url ? String(c.linkedin_url) : canon?.linkedin,
        bio: c.bio ? String(c.bio) : canon?.bio,
      });
    }
    if (map.size === 0) {
      for (const s of BW_STAFF_ACCOUNTS) {
        map.set(s.slug, {
          slug: s.slug,
          name: s.name,
          nameAr: s.nameAr,
          designation: s.designation,
          department: s.department,
          empCode: s.empCode,
          email: s.email,
          phone: s.phone,
          linkedin: s.linkedin,
          bio: s.bio,
        });
      }
    }
    return Array.from(map.values());
  }, [cards]);

  const activeStaff = useMemo(
    () => staffDirectory.find((s) => s.slug === selectedSlug) || staffDirectory[0],
    [staffDirectory, selectedSlug],
  );

  // Generate real scannable QR pointing to live /api/v1/public/vcard/:slug
  useEffect(() => {
    if (!activeStaff) return;
    let cancelled = false;
    const vcardUrl = getStaffVcardApiUrl(activeStaff.slug);
    QRCode.toDataURL(vcardUrl, {
      width: 260,
      margin: 1,
      color: { dark: '#070E1A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeStaff]);

  const frontSvg = useMemo(
    () => (activeStaff ? generateBusinessCardFrontSvg(activeStaff, finish) : ''),
    [activeStaff, finish],
  );
  const backSvg = useMemo(
    () => (activeStaff ? generateBusinessCardBackSvg(activeStaff, qrDataUrl, finish) : ''),
    [activeStaff, qrDataUrl, finish],
  );
  const emailSigHtml = useMemo(
    () => (activeStaff ? generateCorporateEmailSignatureHtml(activeStaff) : ''),
    [activeStaff],
  );
  const linkedInSvg = useMemo(
    () => (activeStaff ? generateLinkedInBannerSvg(activeStaff, finish) : ''),
    [activeStaff, finish],
  );
  const videoBackdropSvg = useMemo(
    () => (activeStaff ? generateVideoBackdropSvg(activeStaff, finish) : ''),
    [activeStaff, finish],
  );

  async function downloadSvgAsset(svg: string, filename: string) {
    triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
    toast.success(`Downloaded ${filename}`);
  }

  async function downloadPngAsset(key: string, svg: string, width: number, height: number, filename: string) {
    setBusyKey(key);
    try {
      const blob = await rasterizeSvgToPngBlob(svg, width, height);
      triggerDownload(blob, filename);
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PNG export failed');
    } finally {
      setBusyKey(null);
    }
  }

  function downloadVcf() {
    if (!activeStaff) return;
    const vcf = generateStaffVCard(activeStaff);
    triggerDownload(new Blob([vcf], { type: 'text/vcard;charset=utf-8' }), `${activeStaff.slug}.vcf`);
    toast.success(`Downloaded ${activeStaff.slug}.vcf`);
  }

  async function copyEmailSignature() {
    if (!emailSigHtml) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBlob = new Blob([emailSigHtml], { type: 'text/html' });
        const textBlob = new Blob([emailSigHtml], { type: 'text/plain' });
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })]);
      } else {
        await navigator.clipboard.writeText(emailSigHtml);
      }
      setCopiedSig(true);
      toast.success('HTML Email Signature copied (paste directly into Outlook / Gmail)');
      window.setTimeout(() => setCopiedSig(false), 2200);
    } catch {
      toast.error('Clipboard copy unavailable in this browser');
    }
  }

  async function createCard(e: React.FormEvent) {
    e.preventDefault();
    try {
      const nextSlug = slug.trim() || fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      await apiPost('/api/digital-cards', {
        full_name: fullName.trim(),
        designation: designation.trim(),
        slug: nextSlug,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      setFullName('');
      setSlug('');
      setEmail('');
      toast.success('Digital business card issued');
      await load();
      setSelectedSlug(nextSlug);
    } catch (err) {
      toast.error(err);
    }
  }

  const svgToDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Digital cards"
        title="Digital Business Cards & Corporate Brand Assets"
        subtitle="NFC Metal & Executive Cotton front/back print cards with live vCard QR, .vcf download, HTML email signature, LinkedIn banner & Zoom/Teams backdrop."
        actions={
          activeStaff && (
            <div className="flex flex-wrap gap-2">
              <Link to={`/onboarding-kits?email=${encodeURIComponent(activeStaff.email)}&tab=assets`}>
                <ActionButton variant="gold" size="sm" icon={<BookOpen className="w-3.5 h-3.5" />}>
                  Open Onboarding &amp; Digital Kit →
                </ActionButton>
              </Link>
              <ActionButton variant="primary" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={downloadVcf}>
                Download .vcf vCard
              </ActionButton>
              <Link to={`/card/${encodeURIComponent(activeStaff.slug)}`}>
                <ActionButton variant="secondary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
                  Open /card/{activeStaff.slug}
                </ActionButton>
              </Link>
            </div>
          )
        }
      />

      {/* Staff Selector & Finish Controls */}
      <SectionCard
        title="Select Staff Member & Card Finish"
        subtitle="Dynamic assets generated for any active Betterway team member"
        actions={<UserSquare2 className="w-4 h-4 text-[#0E6954]" />}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs items-end">
          <div className="lg:col-span-5">
            <label className="block font-semibold mb-1">Active Staff Directory ({staffDirectory.length})</label>
            <select
              value={activeStaff?.slug || ''}
              onChange={(e) => setSelectedSlug(e.target.value)}
              data-testid="digital-card-staff-select"
              className="w-full h-10 px-3 rounded-xl font-semibold bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              {staffDirectory.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name} — {s.designation} ({s.empCode || s.slug})
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-5">
            <label className="block font-semibold mb-1">Card Material Finish (2)</label>
            <div className="grid grid-cols-2 gap-2">
              {(['nfc-metal', 'executive-cotton'] as const).map((fid) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => setFinish(fid)}
                  className={`px-3 py-2 rounded-xl border text-left cursor-pointer ${
                    finish === fid
                      ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                      : 'bg-[var(--bwos-surface-2,#F6F4EF)] border-[var(--bwos-border,rgba(7,14,26,0.12))]'
                  }`}
                >
                  <div className="font-bold text-[11px] truncate">
                    {fid === 'nfc-metal' ? 'NFC Metal (Navy & Gold)' : 'Executive Cotton (Alabaster)'}
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div className="lg:col-span-2">
            <ActionButton
              variant="secondary"
              size="sm"
              className="w-full"
              icon={<FlipHorizontal2 className="w-3.5 h-3.5" />}
              onClick={() => setViewMode((m) => (m === 'side-by-side' ? 'flip' : 'side-by-side'))}
            >
              {viewMode === 'side-by-side' ? 'Flip View' : 'Side-by-Side'}
            </ActionButton>
          </div>
        </div>
      </SectionCard>

      {/* Interactive Front & Back CR80 Card Studio */}
      {activeStaff && (
        <SectionCard
          title={`${CARD_FINISHES[finish].name} — ${activeStaff.name}`}
          subtitle={'Ready to print (card size). The code opens the contact card.'}
          actions={
            viewMode === 'flip' ? (
              <ActionButton variant="gold" size="sm" icon={<FlipHorizontal2 className="w-3.5 h-3.5" />} onClick={() => setFlipped((f) => !f)}>
                {flipped ? 'Show Front' : 'Flip to Back (QR)'}
              </ActionButton>
            ) : undefined
          }
        >
          {viewMode === 'side-by-side' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#0E6954]">Front Face</div>
                <img
                  src={svgToDataUri(frontSvg)}
                  alt={`${activeStaff.name} Card Front`}
                  className="w-full rounded-2xl shadow-lg border border-black/10"
                />
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    variant="primary"
                    size="sm"
                    loading={busyKey === 'front-png'}
                    icon={<ImageIcon className="w-3.5 h-3.5" />}
                    onClick={() => downloadPngAsset('front-png', frontSvg, 1050, 662, `${activeStaff.slug}-${finish}-front.png`)}
                  >
                    Download Front PNG
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => downloadSvgAsset(frontSvg, `${activeStaff.slug}-${finish}-front.svg`)}
                  >
                    Front SVG
                  </ActionButton>
                </div>
              </div>
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#0E6954]">Back Face (Scannable vCard QR)</div>
                <img
                  src={svgToDataUri(backSvg)}
                  alt={`${activeStaff.name} Card Back`}
                  className="w-full rounded-2xl shadow-lg border border-black/10"
                />
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    variant="primary"
                    size="sm"
                    loading={busyKey === 'back-png'}
                    icon={<ImageIcon className="w-3.5 h-3.5" />}
                    onClick={() => downloadPngAsset('back-png', backSvg, 1050, 662, `${activeStaff.slug}-${finish}-back.png`)}
                  >
                    Download Back PNG
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => downloadSvgAsset(backSvg, `${activeStaff.slug}-${finish}-back.svg`)}
                  >
                    Back SVG
                  </ActionButton>
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-xl mx-auto space-y-3 text-center">
              <img
                src={svgToDataUri(flipped ? backSvg : frontSvg)}
                alt={`${activeStaff.name} Card ${flipped ? 'Back' : 'Front'}`}
                onClick={() => setFlipped((f) => !f)}
                className="w-full rounded-2xl shadow-xl border border-black/10 cursor-pointer"
              />
              <div className="text-xs text-[var(--bwos-muted,#516075)]">Click card to flip between Front &amp; QR Back</div>
            </div>
          )}
        </SectionCard>
      )}

      {/* Email Signature + LinkedIn Banner + Zoom/Teams Video Backdrop */}
      {activeStaff && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <SectionCard
            title="Corporate HTML Email Signature"
            subtitle="Live rendered preview for Outlook, Gmail & Apple Mail"
            actions={
              <ActionButton
                variant="primary"
                size="sm"
                icon={copiedSig ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={copyEmailSignature}
              >
                {copiedSig ? 'Copied HTML' : 'Copy HTML Signature'}
              </ActionButton>
            }
          >
            <div className="p-4 rounded-xl bg-white border border-slate-200 overflow-x-auto">
              <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(emailSigHtml) }} />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--bwos-muted,#516075)]">
              <Mail className="w-3.5 h-3.5 text-[#0E6954]" />
              Includes direct click-to-call, Digital Card link &amp; instant vCard download link.
            </div>
          </SectionCard>

          <div className="space-y-5">
            <SectionCard
              title="LinkedIn Corporate Cover Banner (1584×396)"
              subtitle="Right-aligned typography clears LinkedIn profile photo"
              actions={
                <ActionButton
                  variant="gold"
                  size="sm"
                  loading={busyKey === 'linkedin'}
                  icon={<Linkedin className="w-3.5 h-3.5" />}
                  onClick={() =>
                    downloadPngAsset('linkedin', linkedInSvg, 1584, 396, `${activeStaff.slug}-linkedin-banner.png`)
                  }
                >
                  Download PNG
                </ActionButton>
              }
            >
              <img src={svgToDataUri(linkedInSvg)} alt="LinkedIn Banner Preview" className="w-full rounded-xl border border-black/10" />
            </SectionCard>

            <SectionCard
              title="Zoom / Microsoft Teams Video Backdrop (1920×1080)"
              subtitle="Clean framing positioned clear of speaker head & shoulders"
              actions={
                <ActionButton
                  variant="gold"
                  size="sm"
                  loading={busyKey === 'video'}
                  icon={<Video className="w-3.5 h-3.5" />}
                  onClick={() =>
                    downloadPngAsset('video', videoBackdropSvg, 1920, 1080, `${activeStaff.slug}-video-backdrop.png`)
                  }
                >
                  Download PNG
                </ActionButton>
              }
            >
              <img src={svgToDataUri(videoBackdropSvg)} alt="Video Backdrop Preview" className="w-full rounded-xl border border-black/10" />
            </SectionCard>
          </div>
        </div>
      )}

      {canIssue && (
      <SectionCard title="Issue New Staff Digital Card" actions={<BadgeCheck className="w-4 h-4 text-[#D7B158]" />}>
        <form onSubmit={createCard} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Staff Full Name" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Work Email" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="url-slug (auto)" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
            Issue Card
          </ActionButton>
        </form>
      </SectionCard>
      )}
    </div>
  );
}
