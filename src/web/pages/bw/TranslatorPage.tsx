import React, { useState } from 'react';
import { Languages } from 'lucide-react';
import { apiPost } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../../ui/kit';

export function TranslatorPage() {
  const toast = useToast();
  const [direction, setDirection] = useState<'en-ar' | 'ar-en'>('en-ar');
  const [source, setSource] = useState('Final Offer Letter and Mortgage Pre-Approval Subject to Property Valuation');
  const [output, setOutput] = useState('خطاب العرض النهائي والموافقة المبدئية على الرهن العقاري بشرط تقييم العقار');

  async function translate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiPost<{ translatedText?: string; piiRedactions?: number }>('/api/utilities/translate', {
        text: source,
        targetLang: direction === 'en-ar' ? 'ar' : 'en',
      });
      if (res?.translatedText) setOutput(res.translatedText);
      toast.success(`PDPL-safe translation ready (${res?.piiRedactions ?? 0} PII redacted)`);
    } catch (err) {
      toast.error(err);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Bilingual Brokerage" title="English ↔ Arabic Mortgage Translator" subtitle="PDPL-shielded UAE legal, DLD, CBUAE & Islamic Murabaha terminology helper." />
      <SectionCard title="Translate Advisory Text" actions={<Languages className="w-4 h-4 text-[#0E6954]" />}>
        <form onSubmit={translate} className="space-y-3 text-xs">
          <div className="flex gap-2">
            <button type="button" onClick={() => setDirection('en-ar')} className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${direction === 'en-ar' ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>English → العربية</button>
            <button type="button" onClick={() => setDirection('ar-en')} className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${direction === 'ar-en' ? 'bg-[#0E6954] text-white' : 'bg-[var(--bwos-surface-2,#F6F4EF)]'}`}>العربية → English</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <textarea rows={5} value={source} onChange={(e) => setSource(e.target.value)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
            <textarea rows={5} dir={direction === 'en-ar' ? 'rtl' : 'ltr'} value={output} onChange={(e) => setOutput(e.target.value)} className="p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]" />
          </div>
          <ActionButton type="submit" variant="primary">Translate</ActionButton>
        </form>
      </SectionCard>
    </div>
  );
}
