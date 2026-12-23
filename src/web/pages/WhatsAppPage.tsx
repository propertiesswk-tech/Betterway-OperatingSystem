import React, { useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { waLink } from '../lib/pbxLive';
import { useToast } from '../lib/toast';
import { ActionButton, PageHeader, SectionCard } from '../ui/kit';

export function WhatsAppPage() {
  const toast = useToast();
  const [phone, setPhone] = useState('+971 50 ');
  const [template, setTemplate] = useState('PRE_APPROVAL_CHECKLIST');
  const [body, setBody] = useState(
    'Dear Client, thank you for speaking with Betterway Mortgages. Please share your Emirates ID, Passport, and 6-month bank statements via your encrypted Client Portal.',
  );

  function openWhatsApp(e: React.FormEvent) {
    e.preventDefault();
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 9) {
      toast.warn('Enter a valid UAE or international mobile number.');
      return;
    }
    window.open(waLink(phone, body), '_blank', 'noopener,noreferrer');
    toast.success('Opened WhatsApp conversation');
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Company Operations"
        title="WhatsApp Messages"
        subtitle="Ready messages for documents, valuations and offer letters. They open in WhatsApp, where you press send."
      />
      <SectionCard title="Compose Borrower WhatsApp Message">
        <form onSubmit={openWhatsApp} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+971 50 000 0000"
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            />
            <select
              value={template}
              onChange={(e) => {
                setTemplate(e.target.value);
                if (e.target.value === 'VALUATION_BOOKED') {
                  setBody('Betterway Mortgages Update: Your bank property valuation is scheduled. Our Case Coordinator will confirm exact inspection timing shortly.');
                } else if (e.target.value === 'FOL_ISSUED') {
                  setBody('Congratulations! Your Final Offer Letter (FOL) has been issued by the bank. Let us schedule your bank signing appointment.');
                }
              }}
              className="h-10 px-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
            >
              <option value="PRE_APPROVAL_CHECKLIST">Pre-Approval KYC Checklist</option>
              <option value="VALUATION_BOOKED">Valuation Scheduled</option>
              <option value="FOL_ISSUED">Final Offer Letter Issued</option>
            </select>
          </div>
          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full p-3 rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
          />
          <ActionButton type="submit" variant="primary" icon={<MessageCircle className="w-4 h-4" />}>
            <Send className="w-3.5 h-3.5" />
            Launch WhatsApp
          </ActionButton>
        </form>
      </SectionCard>
    </div>
  );
}
