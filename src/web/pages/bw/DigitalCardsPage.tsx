import React, { useEffect, useState } from 'react';
import { PencilLine, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { BrandKit, boxClass, KitProblem, useBrandKit } from '../../components/BrandKit';
import { EditCard } from '../../components/EditCard';
import { apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, EmptyState, ModalDialog, PageHeader } from '../../ui/kit';

const EMPTY = { full_name: '', designation: 'Mortgage Advisor', email: '', phone: '' };

export function DigitalCardsPage() {
  const toast = useToast();
  const { data, error, reload } = useBrandKit();
  const [slug, setSlug] = useState('');
  const [adding, setAdding] = useState(false);
  // `?edit=1` opens the form for your own card: the link on the profile page uses it.
  const [params, setParams] = useSearchParams();
  const editing = params.get('edit') === '1';
  const setEditing = (on: boolean) => setParams(on ? { edit: '1' } : {}, { replace: true });
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  // Your own card opens first.
  useEffect(() => {
    if (data && !slug) setSlug(data.mine ?? data.people[0]?.slug ?? '');
  }, [data, slug]);
  const person = data?.people.find((p) => p.slug === slug) ?? data?.people.find((p) => p.mine);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { card } = await apiPost<{ card: { slug: string } }>('/api/digital-cards', form);
      toast.success(`The card of ${form.full_name.trim()} is ready`);
      setAdding(false);
      setForm(EMPTY);
      reload();
      setSlug(card.slug);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Cards and posts"
        title="Digital Business Cards"
        subtitle={person ? `${person.name}, ${person.title}` : 'Your card, badge, banners, posts and e-mail signature'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data && data.people.length > 1 && (
              <select aria-label="Whose card" data-testid="digital-card-staff-select" value={person?.slug ?? ''} onChange={(e) => setSlug(e.target.value)} className={`${boxClass} h-10 !w-auto max-w-[240px]`}>
                {[...data.people].sort((a, b) => Number(b.mine) - Number(a.mine)).map((p) => (
                  <option key={p.slug} value={p.slug}>{p.mine ? `${p.name} (you)` : p.name}</option>
                ))}
              </select>
            )}
            {person?.right && <ActionButton variant="primary" icon={<PencilLine className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit details and photo</ActionButton>}
            {data?.canAdd && <ActionButton icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add a card</ActionButton>}
          </div>
        }
      />
      {!data ? <KitProblem error={error} retry={reload} /> : person ? <BrandKit key={person.slug} person={person} designs={data.designs} signatureDesign={data.signature} onChanged={reload} /> : <EmptyState title="No card yet" description="Your card was switched off. Ask HR to switch it on again." />}

      {editing && person?.right && <EditCard key={person.slug} person={person} onClose={() => setEditing(false)} onSaved={reload} />}

      <ModalDialog open={adding} onClose={() => setAdding(false)} title="Add a card" subtitle="New staff get a card by themselves. Use this for somebody without an account.">
        <form onSubmit={add} className="space-y-3">
          {([['full_name', 'Full name', 'text'], ['designation', 'Job title', 'text'], ['email', 'Work e-mail', 'email'], ['phone', 'Mobile number', 'tel']] as const).map(([k, label, type]) => (
            <label key={k} className="block text-xs font-semibold">{label}
              <input required type={type} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={`${boxClass} mt-1 h-10`} />
            </label>
          ))}
          <ActionButton type="submit" variant="primary" loading={busy}>Save card</ActionButton>
        </form>
      </ModalDialog>
    </div>
  );
}
