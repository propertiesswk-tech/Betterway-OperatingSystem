import { apiPost } from './api';

/** Records a client call in Betterway, then opens this device's own phone app to place it. */
export async function startOutboundCall(params: {
  phone: string;
  contactName?: string;
  leadId?: string | number;
  partyId?: string | number;
}): Promise<{ ok: boolean; message: string }> {
  const phone = params.phone.trim();
  const digits = phone.replace(/[^\d+*#]/g, '');
  if (!digits) return { ok: false, message: 'Enter a phone number.' };
  let logged = true;
  try {
    await apiPost('/api/pbx/call', {
      to: phone,
      contact_name: params.contactName,
      lead_id: params.leadId ? Number(params.leadId) : undefined,
      party_id: params.partyId ? Number(params.partyId) : undefined,
    });
  } catch {
    logged = false;
  }
  window.location.href = `tel:${digits}`;
  return {
    ok: true,
    message: logged ? 'Call recorded. Finish dialling in your phone app.' : 'Opening your phone app. The call could not be recorded, so please add a note.',
  };
}

/** International digits for a wa.me link; a local 05x number becomes 9715x. */
export function waLink(phone: string, text = ''): string {
  const d = phone.replace(/\D/g, '').replace(/^00/, '');
  const intl = /^05\d{8}$/.test(d) ? `971${d.slice(1)}` : d;
  return `https://wa.me/${intl}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
