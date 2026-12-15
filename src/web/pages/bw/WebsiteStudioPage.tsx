import React, { useEffect, useState } from 'react';
import { Globe, Plus } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard, StatusBadge } from '../../ui/kit';

export function WebsiteStudioPage() {
  const toast = useToast();
  const [offers, setOffers] = useState<Array<Record<string, unknown>>>([]);
  const [headline, setHeadline] = useState('');
  const [rateText, setRateText] = useState('3.89% Fixed 3Y');

  async function load() {
    try {
      const res = await apiGet<{ offers?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> }>('/api/website/offers');
      setOffers(res?.offers || res?.rows || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createOffer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/website/offers', { title: headline.trim(), rate_label: rateText.trim(), status: 'PUBLISHED' });
      setHeadline('');
      toast.success('Website mortgage offer published');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Public Digital Presence" title="Betterway Website CMS Studio" subtitle="Publish live UAE rate showcases, featured lender offers & banners to betterwaymortgages.ae." />
      <SectionCard title="Publish New Headline Rate Offer">
        <form onSubmit={createOffer} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input required value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Offer Headline (e.g. UAE National Villa Exclusive)" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={rateText} onChange={(e) => setRateText(e.target.value)} placeholder="Rate Tag (e.g. 3.89% Fixed)" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>Publish Offer</ActionButton>
        </form>
      </SectionCard>
      <SectionCard title={`Published Offers (${offers.length})`} actions={<Globe className="w-4 h-4 text-[#0E6954]" />}>
        <div className="space-y-2 text-xs">
          {offers.map((o, i) => (
            <div key={String(o.id || i)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] flex justify-between items-center">
              <div>
                <div className="font-bold">{String(o.title || 'Offer')}</div>
                <div className="text-[11px] font-mono text-[#0E6954]">{String(o.rate_label || '')}</div>
              </div>
              <StatusBadge status={o.status || 'PUBLISHED'} />
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
