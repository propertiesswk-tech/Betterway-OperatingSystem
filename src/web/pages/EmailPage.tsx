import React, { useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

export function EmailPage() {
  const toast = useToast();
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('Betterway Mortgages — Bank Submission Packet');
  const [body, setBody] = useState('Dear Relationship Manager,\n\nPlease find the enclosed borrower application and supporting CBUAE eligibility summary.');

  function launchMail(e: React.FormEvent) {
    e.preventDefault();
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    toast.info('Opened corporate mail composer');
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Lender Correspondence" title="Email Desk" subtitle="Compose RM escalations, FOL follow-ups & borrower summaries." />
      <SectionCard title="Draft Corporate Email">
        <form onSubmit={launchMail} className="space-y-3 text-xs">
          <input
            type="email"
            required
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="rm@bank.ae or client@email.com"
            className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <textarea
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" icon={<Mail className="w-4 h-4" />}>
            <Send className="w-3.5 h-3.5" />
            Open Mail Client
          </ActionButton>
        </form>
      </SectionCard>
    </div>
  );
}
