import React from 'react';
import { MessageCircle, PhoneCall } from 'lucide-react';
import { fmtPhone } from '../lib/format';
import { startOutboundCall } from '../lib/pbxLive';
import { useToast } from '../lib/toast';
import { ActionButton } from '../ui/kit';

export function RecordPhoneHero({
  phone,
  name,
  leadId,
  partyId,
  caseId: _caseId,
}: {
  phone?: string | null;
  name?: string;
  leadId?: string;
  partyId?: string;
  caseId?: string;
}) {
  const toast = useToast();
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const waHref = digits ? `https://wa.me/${digits}` : undefined;

  async function handleCall() {
    const res = await startOutboundCall({ phone: phone!, contactName: name, leadId, partyId });
    if (res.ok) toast.info(`Dialing ${fmtPhone(phone)} (${res.mode.toUpperCase()})`);
    else toast.warn(res.message || 'Unable to launch call');
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <ActionButton variant="primary" size="sm" icon={<PhoneCall className="w-3.5 h-3.5" />} onClick={handleCall}>
        Call {fmtPhone(phone)}
      </ActionButton>
      {waHref && (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          WhatsApp
        </a>
      )}
    </div>
  );
}
