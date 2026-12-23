import { Linking, Platform } from 'react-native';

import { apiPost } from './api';

/** A number that can be dialled; empty when the vault shows it hidden (•••• 1234). */
export function openNumber(phone?: string | null): string {
  const p = String(phone ?? '').trim();
  return p && !/[•*x]/i.test(p) && p.replace(/\D/g, '').length >= 7 ? p : '';
}

/** International digits for a wa.me link; a local 05x number becomes 9715x. */
export function waDigits(phone: string): string {
  const d = phone.replace(/\D/g, '').replace(/^00/, '');
  return /^05\d{8}$/.test(d) ? `971${d.slice(1)}` : d;
}

/** Records the call in Betterway, then opens this phone's dialler. The call uses the phone's own line. */
export async function callClient(target: { to?: string; vaultId?: string | number; contactName?: string }): Promise<void> {
  const r = await apiPost<{ dial: string }>('/api/v1/pbx/call', target);
  await Linking.openURL(`tel:${r.dial.replace(/[^\d+*#]/g, '')}`);
}

export async function openWhatsApp(phone: string, text: string): Promise<void> {
  await Linking.openURL(`https://wa.me/${waDigits(phone)}?text=${encodeURIComponent(text)}`);
}

export async function openSms(phone: string, text: string): Promise<void> {
  await Linking.openURL(`sms:${phone.replace(/[^\d+]/g, '')}${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(text)}`);
}
