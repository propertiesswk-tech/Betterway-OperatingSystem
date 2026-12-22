import React, { useState } from 'react';
import { Languages } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function TranslatorPage() {
  const toast = useToast();
  const [direction, setDirection] = useState<'en-ar' | 'ar-en'>('en-ar');
  const [source, setSource] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);

  async function translate(e: React.FormEvent) {
    e.preventDefault();
    if (!source.trim() || busy) return;
    setBusy(true);
    try {
      const res = await apiPost<{ translatedText?: string; hiddenNumbers?: number }>('/api/utilities/translate', {
        text: source,
        targetLang: direction === 'en-ar' ? 'ar' : 'en',
      });
      if (res?.translatedText) setOutput(res.translatedText);
      toast.success('Translated. Read it before you send it');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Tools" title="English and Arabic translator" subtitle="For messages and letters. Phone, ID, passport and account numbers are hidden before the text is translated, then put back. For official use, ask a legal translator." />
      <SectionCard title="Translate text" actions={<Languages className="w-4 h-4 text-[#0E6954]" />}>
        <form onSubmit={translate} className="space-y-3 text-xs">
          <div className="flex gap-2">
            <button type="button" onClick={() => setDirection('en-ar')} className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${direction === 'en-ar' ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>English → العربية</button>
            <button type="button" onClick={() => setDirection('ar-en')} className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${direction === 'ar-en' ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>العربية → English</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <textarea rows={9} maxLength={6000} required aria-label="Text to translate" placeholder="Type or paste the text" dir={direction === 'ar-en' ? 'rtl' : 'ltr'} value={source} onChange={(e) => setSource(e.target.value)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            <textarea rows={9} aria-label="Translation" placeholder="The translation appears here" dir={direction === 'en-ar' ? 'rtl' : 'ltr'} value={output} onChange={(e) => setOutput(e.target.value)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <ActionButton type="submit" variant="primary" disabled={busy || !source.trim()}>{busy ? 'Translating…' : 'Translate'}</ActionButton>
        </form>
      </SectionCard>
    </div>
  );
}
