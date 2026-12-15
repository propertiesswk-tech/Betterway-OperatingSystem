import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Inbox,
  Megaphone,
  Percent,
  Plus,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { StaffPhoto } from '../../components/ui/staff-photo';
import {
  AnimatedTabRail,
  CorporateActionButton,
  CorporatePageTransition,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

type StudioTab = 'banners' | 'rates' | 'forms_hmac' | 'social_seo' | 'team_sync' | 'integration';

interface StudioOverview {
  site: string;
  company: string;
  detLicence: string;
  dulNumber: string;
  banners: Array<Record<string, any>>;
  offers: Array<Record<string, any>>;
  campaigns: Array<Record<string, any>>;
  intakeLeads: Array<Record<string, any>>;
  eibor?: { oneMonth?: number; threeMonth?: number; sixMonth?: number; oneYear?: number; asOfDate?: string };
  studioSettings: {
    whatsappNumber?: string;
    whatsappGreeting?: string;
    instagramUrl?: string;
    linkedinUrl?: string;
    youtubeUrl?: string;
    seoTitle?: string;
    seoDescription?: string;
    seoKeywords?: string;
    publicTeamSlugs?: string[];
    announcementBar?: string;
    updatedAt?: string;
  };
  teamRoster: Array<{
    slug: string;
    name: string;
    designation: string;
    department: string;
    email: string;
    phone: string;
  }>;
  integrationStatus: {
    cmsEndpoint: string;
    ratesEndpoint: string;
    leadIntakeEndpoint: string;
    applicationIntakeEndpoint: string;
    vcardBaseEndpoint: string;
    hmacConfigured: boolean;
    publishedOffersCount: number;
    activeBannersCount: number;
  };
}

export function WebsiteStudioPage() {
  const toast = useToast();
  const [tab, setTab] = useState<StudioTab>('banners');
  const [overview, setOverview] = useState<StudioOverview | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Banner form
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('AED 0 Client Broker Fee · Compare 24 UAE Panel Banks');
  const [bannerCta, setBannerCta] = useState('Check CBUAE Eligibility');
  const [bannerPlacement, setBannerPlacement] = useState('Hero');

  // Offer form
  const [offerTitle, setOfferTitle] = useState('');
  const [offerBank, setOfferBank] = useState('Emirates NBD');
  const [offerSegment, setOfferSegment] = useState('UAE Resident (Salaried)');
  const [offerRate, setOfferRate] = useState('3.89');
  const [offerFixedYears, setOfferFixedYears] = useState('3');
  const [offerLtv, setOfferLtv] = useState('80');

  // Editable settings state
  const [settingsDraft, setSettingsDraft] = useState<StudioOverview['studioSettings']>({});

  const load = useCallback(async () => {
    try {
      const res = await apiGet<StudioOverview>('/api/website/studio-overview');
      if (res) {
        setOverview(res);
        setSettingsDraft(res.studioSettings || {});
      }
    } catch {
      // ignore cleanly
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function addBanner(e: React.FormEvent) {
    e.preventDefault();
    if (!bannerTitle.trim()) return;
    try {
      await apiPost('/api/website/banners', {
        code: `BNR-${Date.now().toString().slice(-6)}`,
        title: bannerTitle.trim(),
        subtitle: bannerSubtitle.trim(),
        cta_label: bannerCta.trim(),
        cta_href: '/calculators',
        placement: bannerPlacement,
        active: true,
      });
      setBannerTitle('');
      toast.success('Hero banner added to betterwaymortgages.ae');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function createOffer(e: React.FormEvent) {
    e.preventDefault();
    if (!offerTitle.trim()) return;
    try {
      const slug = `${offerTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
      await apiPost('/api/website/offers', {
        slug,
        title: offerTitle.trim(),
        bank_name: offerBank.trim(),
        segment: offerSegment,
        rate_pct: Number(offerRate) || 3.89,
        fixed_years: Number(offerFixedYears) || 3,
        max_ltv_pct: Number(offerLtv) || 80,
        status: 'Published',
        published: true,
      });
      setOfferTitle('');
      toast.success('Live website mortgage offer published');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function publishOffer(id: number) {
    try {
      await apiPost(`/api/website/offers/${id}/publish`, {});
      toast.success('Offer pushed live to website showcase');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  async function saveStudioSettings(patch?: Partial<StudioOverview['studioSettings']>) {
    setSavingSettings(true);
    try {
      const next = { ...settingsDraft, ...(patch || {}) };
      const res = await apiPut<{ studioSettings?: StudioOverview['studioSettings'] }>('/api/website/studio-settings', next);
      if (res?.studioSettings) setSettingsDraft(res.studioSettings);
      toast.success('Website Studio configuration saved & synced');
      load();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingSettings(false);
    }
  }

  function togglePublicTeamSlug(slug: string) {
    const cur = new Set(settingsDraft.publicTeamSlugs || []);
    if (cur.has(slug)) cur.delete(slug);
    else cur.add(slug);
    saveStudioSettings({ publicTeamSlugs: Array.from(cur) });
  }

  const banners = overview?.banners || [];
  const offers = overview?.offers || [];
  const intakeLeads = overview?.intakeLeads || [];
  const teamRoster = overview?.teamRoster || [];
  const publicTeamSet = new Set(settingsDraft.publicTeamSlugs || []);

  return (
    <CorporatePageTransition className="space-y-5">
      <PageHeader
        eyebrow="Public Digital Presence · betterwaymortgages.ae"
        title="Betterway 6-Tab Website CMS Studio"
        subtitle="Manage Hero Banners, Live Rate Showcases, HMAC Form Intake Monitor, WhatsApp/SEO Metadata, Public Team Directory Sync & Live API Status."
        actions={
          <a
            href="/api/v1/public/website/content"
            target="_blank"
            rel="noreferrer"
            className="h-9 px-3.5 rounded-xl bg-[#070E1A] text-[#ECD9A2] text-xs font-bold inline-flex items-center gap-1.5"
          >
            Inspect Live CMS JSON <ExternalLink className="w-3.5 h-3.5" />
          </a>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile label="Active Hero Banners" value={banners.length} hint="Hero & Rates Strip" tone="navy" />
        <MetricTile label="Live Rate Showcases" value={offers.length} hint={`3M EIBOR ${overview?.eibor?.threeMonth ?? 4.18}%`} tone="emerald" />
        <MetricTile label="Inbound Website Leads" value={intakeLeads.length} hint="HMAC intake ledger" tone="gold" />
        <MetricTile
          label="Public Team Synced"
          value={`${publicTeamSet.size || teamRoster.length} / ${teamRoster.length}`}
          hint="vCard + Advisor Bio"
          tone="default"
        />
      </div>

      <AnimatedTabRail
        layoutIdPrefix="website-studio-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'banners', label: '1. Hero Banners', icon: <ImageIcon className="w-3.5 h-3.5" />, count: banners.length },
          { id: 'rates', label: '2. Live Rates Showcase', icon: <Percent className="w-3.5 h-3.5" />, count: offers.length },
          { id: 'forms_hmac', label: '3. Forms & HMAC Intake', icon: <Inbox className="w-3.5 h-3.5" />, count: intakeLeads.length },
          { id: 'social_seo', label: '4. Social, WA & SEO', icon: <Megaphone className="w-3.5 h-3.5" /> },
          { id: 'team_sync', label: '5. Public Team Sync', icon: <Users className="w-3.5 h-3.5" />, count: teamRoster.length },
          { id: 'integration', label: '6. Live Status & Preview', icon: <Activity className="w-3.5 h-3.5" /> },
        ]}
      />

      {/* Tab 1: Hero Banners & Announcements */}
      {tab === 'banners' && (
        <div className="space-y-4">
          <SectionCard
            title="Top Announcement Ribbon"
            actions={
              <CorporateActionButton variant="primary" size="sm" loading={savingSettings} icon={<Save className="w-3.5 h-3.5" />} onClick={() => saveStudioSettings()}>
                Save Ribbon
              </CorporateActionButton>
            }
          >
            <input
              value={settingsDraft.announcementBar || ''}
              onChange={(e) => setSettingsDraft((s) => ({ ...s, announcementBar: e.target.value }))}
              placeholder="Announcement bar text shown at top of betterwaymortgages.ae"
              className="w-full h-10 px-3 rounded-xl text-xs bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
          </SectionCard>

          <SectionCard title="Publish New Hero / Campaign Banner">
            <form onSubmit={addBanner} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <input
                required
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                placeholder="Hero Headline *"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={bannerSubtitle}
                onChange={(e) => setBannerSubtitle(e.target.value)}
                placeholder="Subtitle"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={bannerCta}
                onChange={(e) => setBannerCta(e.target.value)}
                placeholder="CTA Label"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <select
                value={bannerPlacement}
                onChange={(e) => setBannerPlacement(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="Hero">Hero</option>
                <option value="Rates Strip">Rates Strip</option>
                <option value="Portal Notice">Portal Notice</option>
                <option value="Academy">Academy</option>
              </select>
              <CorporateActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                Add Banner
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Active Website Banners (${banners.length})`}>
            <div className="space-y-2 text-xs">
              {banners.map((b, i) => (
                <div key={String(b.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      <span className="font-mono text-[#0E6954] mr-2">{String(b.code || '')}</span>
                      {String(b.title || 'Banner')}
                    </div>
                    <div className="text-[11px] opacity-75">
                      {String(b.subtitle || '')} · CTA: {String(b.cta_label || 'Check Eligibility')}
                    </div>
                  </div>
                  <StatusPill label={String(b.placement || 'Hero')} tone="emerald" />
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 2: Live Website Mortgage Rates Showcase */}
      {tab === 'rates' && (
        <div className="space-y-4">
          <SectionCard title="Publish Featured Mortgage Rate Card">
            <form onSubmit={createOffer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <input
                required
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                placeholder="Offer Headline *"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <input
                value={offerBank}
                onChange={(e) => setOfferBank(e.target.value)}
                placeholder="Featured Bank"
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <select
                value={offerSegment}
                onChange={(e) => setOfferSegment(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              >
                <option value="UAE Resident (Salaried)">UAE Resident (Salaried)</option>
                <option value="UAE National">UAE National</option>
                <option value="Self-Employed">Self-Employed</option>
                <option value="Non-Resident">Non-Resident</option>
                <option value="Buyout / Refinance">Buyout / Refinance</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={offerRate}
                onChange={(e) => setOfferRate(e.target.value)}
                placeholder="Rate %"
                className="h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  value={offerFixedYears}
                  onChange={(e) => setOfferFixedYears(e.target.value)}
                  placeholder="Yrs"
                  className="h-10 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
                <input
                  type="number"
                  value={offerLtv}
                  onChange={(e) => setOfferLtv(e.target.value)}
                  placeholder="LTV%"
                  className="h-10 px-2 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                />
              </div>
              <CorporateActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
                Publish Rate
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard title={`Published Website Rate Showcases (${offers.length})`} actions={<Globe className="w-4 h-4 text-[#0E6954]" />}>
            <div className="space-y-2 text-xs">
              {offers.map((o, i) => (
                <div key={String(o.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-bold">
                      {String(o.title || 'Offer')} · <span className="opacity-75">{String(o.bank_name || 'UAE Panel')}</span>
                    </div>
                    <div className="text-[11px] font-mono text-[#0E6954]">
                      {Number(o.rate_pct || 0).toFixed(2)}% Fixed ({String(o.fixed_years || 3)}Y) • Max LTV {String(o.max_ltv_pct || 80)}% • {String(o.segment || '')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={o.status || 'Published'} />
                    {o.status !== 'Published' && (
                      <CorporateActionButton variant="gold" size="sm" onClick={() => publishOffer(Number(o.id))}>
                        Publish Live
                      </CorporateActionButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* Tab 3: Website Forms & HMAC Intake Sync Monitor */}
      {tab === 'forms_hmac' && (
        <SectionCard
          title="Website Forms & HMAC-SHA256 Intake Sync Monitor"
          subtitle="Verified intake endpoints signing website calculator & pre-approval submissions directly into permanent BW-REF leads"
          actions={
            <StatusPill
              label={overview?.integrationStatus?.hmacConfigured ? 'HMAC Secret Armed' : 'Dev HMAC Mode'}
              tone={overview?.integrationStatus?.hmacConfigured ? 'emerald' : 'gold'}
            />
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
              <div className="font-bold text-[#0E6954]">Lead Capture Webhook</div>
              <div className="font-mono text-[11px] mt-0.5">POST /api/v1/intake/lead</div>
              <div className="text-[10.5px] opacity-70 mt-1">Headers: X-Betterway-Signature · X-Betterway-Timestamp</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)]">
              <div className="font-bold text-[#0E6954]">Full Online Mortgage Application Webhook</div>
              <div className="font-mono text-[11px] mt-0.5">POST /api/v1/intake/application</div>
              <div className="text-[10.5px] opacity-70 mt-1">Auto-mints BW-REF, opens Case Login & sends Client Portal token</div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            {intakeLeads.slice(0, 15).map((l) => (
              <div key={String(l.id)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">
                    <span className="font-mono text-[#0E6954] mr-2">{String(l.permanent_ref || l.lead_no || `LEAD-${l.id}`)}</span>
                    {String(l.company || l.contact_name || 'Website Lead')}
                  </div>
                  <div className="text-[11px] opacity-75">
                    Source: {String(l.source || 'Website')} • {String(l.phone || '')} • {fmtDateTime(l.created_at)}
                  </div>
                </div>
                <StatusBadge status={l.status || 'New'} />
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Tab 4: Social Media, WhatsApp Widget & SEO Metadata */}
      {tab === 'social_seo' && (
        <SectionCard
          title="Social Media Channels, WhatsApp Floating Widget & SEO Metadata"
          actions={
            <CorporateActionButton variant="primary" size="sm" loading={savingSettings} icon={<Save className="w-3.5 h-3.5" />} onClick={() => saveStudioSettings()}>
              Save Social & SEO
            </CorporateActionButton>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold mb-1">WhatsApp Floating Widget Number</label>
              <input
                value={settingsDraft.whatsappNumber || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, whatsappNumber: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl font-mono bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">WhatsApp Default Pre-Filled Greeting</label>
              <input
                value={settingsDraft.whatsappGreeting || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, whatsappGreeting: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Instagram Profile URL</label>
              <input
                value={settingsDraft.instagramUrl || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, instagramUrl: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">LinkedIn Company URL</label>
              <input
                value={settingsDraft.linkedinUrl || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, linkedinUrl: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">SEO Meta Title</label>
              <input
                value={settingsDraft.seoTitle || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, seoTitle: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">SEO Meta Description</label>
              <textarea
                rows={3}
                value={settingsDraft.seoDescription || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, seoDescription: e.target.value }))}
                className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">SEO Focus Keywords</label>
              <input
                value={settingsDraft.seoKeywords || ''}
                onChange={(e) => setSettingsDraft((s) => ({ ...s, seoKeywords: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
              />
            </div>
          </div>
        </SectionCard>
      )}

      {/* Tab 5: Public Team Directory Sync */}
      {tab === 'team_sync' && (
        <SectionCard
          title="Public Team Directory Sync (betterwaymortgages.ae/team)"
          subtitle="Toggle which licensed Betterway team members appear on the public corporate directory & vCard endpoint"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {teamRoster.map((member) => {
              const published = publicTeamSet.size === 0 || publicTeamSet.has(member.slug);
              return (
                <SpotlightSurface
                  key={member.slug}
                  className="p-3.5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <StaffPhoto name={member.name} email={member.email} size={42} />
                    <div className="min-w-0">
                      <div className="font-bold truncate">{member.name}</div>
                      <div className="text-[11px] opacity-75 truncate">{member.designation}</div>
                      <div className="font-mono text-[10px] text-[#0E6954] truncate">/card/{member.slug}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePublicTeamSlug(member.slug)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      published ? 'bg-[#0E6954] text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {published ? 'Synced' : 'Hidden'}
                  </button>
                </SpotlightSurface>
              );
            })}
          </div>
        </SectionCard>
      )}

      {/* Tab 6: Live Integration Status & Preview */}
      {tab === 'integration' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title="Public API & Website Bridge Endpoints" actions={<ShieldCheck className="w-4 h-4 text-[#0E6954]" />}>
            <div className="space-y-2 text-xs">
              {[
                { label: 'Public Website CMS Bundle', url: overview?.integrationStatus.cmsEndpoint || '/api/v1/public/website/content' },
                { label: 'Public Live EIBOR & Bank Rates', url: overview?.integrationStatus.ratesEndpoint || '/api/v1/public/rates' },
                { label: 'HMAC Signed Lead Intake', url: overview?.integrationStatus.leadIntakeEndpoint || '/api/v1/intake/lead' },
                { label: 'Full Application Intake', url: overview?.integrationStatus.applicationIntakeEndpoint || '/api/v1/intake/application' },
                { label: 'Public vCard Download', url: overview?.integrationStatus.vcardBaseEndpoint || '/api/v1/public/vcard/:slug' },
              ].map((ep) => (
                <div key={ep.label} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">{ep.label}</div>
                    <div className="font-mono text-[11px] opacity-75">{ep.url}</div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[#0E6954] font-bold text-[11px]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Online
                  </span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SpotlightSurface className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[#070E1A] text-white p-5 space-y-3">
            <div className="text-[10.5px] font-bold uppercase tracking-widest text-[#D7B158]">
              Live Hero Preview · {overview?.site || 'betterwaymortgages.ae'}
            </div>
            <div className="text-[11px] px-3 py-1.5 rounded-lg bg-[#0E6954]/40 text-[#8ADBC4] font-semibold">
              {settingsDraft.announcementBar || 'AED 0 Client Broker Fee · DET 1193921 · DUL CC5804'}
            </div>
            <h3 className="text-lg font-bold leading-snug">
              {banners[0]?.title ? String(banners[0].title) : 'UAE Home Finance Engineered Around CBUAE Rules — Zero Client Broker Fee.'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {settingsDraft.seoDescription ||
                'Compare 24 UAE panel banks with transparent live EIBOR benchmarks and dedicated DIFC mortgage advisors.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <StatusPill label={`DET ${overview?.detLicence || '1193921'}`} tone="gold" />
              <StatusPill label={`DUL ${overview?.dulNumber || 'CC5804'}`} tone="emerald" />
              <StatusPill label={`${offers.length} Live Offers`} tone="navy" />
            </div>
          </SpotlightSurface>
        </div>
      )}
    </CorporatePageTransition>
  );
}
