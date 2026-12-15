import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ExternalLink, Plus } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function DigitalCardsPage() {
  const toast = useToast();
  const [cards, setCards] = useState<Array<Record<string, unknown>>>([]);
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

  async function createCard(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiPost('/api/digital-cards', {
        full_name: fullName.trim(),
        designation: designation.trim(),
        slug: slug.trim() || fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      setFullName('');
      setSlug('');
      setEmail('');
      toast.success('Digital business card issued');
      load();
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="DIFC Brand Identity" title="Digital Business Cards & vCards" subtitle="Issue official Betterway QR business cards for staff." />
      <SectionCard title="Issue New Card">
        <form onSubmit={createCard} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Staff Full Name" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input required value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="url-slug (auto)" className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          <ActionButton type="submit" variant="primary" icon={<Plus className="w-3.5 h-3.5" />}>
            Issue Card
          </ActionButton>
        </form>
      </SectionCard>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((c, i) => {
          const s = String(c.slug || 'warda');
          return (
            <SectionCard key={`${s}-${i}`} title={String(c.full_name || 'Advisor')} actions={<BadgeCheck className="w-4 h-4 text-[#D7B158]" />}>
              <div className="text-xs text-[var(--bwos-muted,#516075)] mb-1">{String(c.designation || 'Mortgage Specialist')}</div>
              <div className="text-[11px] font-mono opacity-75 mb-3">
                {String(c.phone || '')} {c.email ? `• ${String(c.email)}` : ''}
              </div>
              <Link to={`/card/${encodeURIComponent(s)}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E6954] hover:underline">
                Open Public Card /card/{s}
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </SectionCard>
          );
        })}
      </div>
    </div>
  );
}
