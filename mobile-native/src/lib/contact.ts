import { Alert, Linking } from 'react-native';

import { api } from './api';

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
  const r = await api<{ dial: string }>('/pbx/call', { body: target });
  await Linking.openURL(`tel:${r.dial.replace(/[^\d+*#]/g, '')}`);
}

/** For a plain "Call" button: the phone dials also when the call could not be recorded. */
export async function callNumber(phone: string, contactName = ''): Promise<void> {
  try {
    await callClient({ to: phone, contactName: contactName || undefined });
  } catch {
    await Linking.openURL(`tel:${phone.replace(/[^\d+*#]/g, '')}`);
  }
}

export async function openWhatsApp(phone: string, text: string): Promise<void> {
  await Linking.openURL(`https://wa.me/${waDigits(phone)}?text=${encodeURIComponent(text)}`);
}

/** Calls or messages a number of the call sheet. The server checks the UAE marketing rules (hours, do not call, call limits) first. */
export async function startContact(id: number, channel: 'call' | 'message'): Promise<void> {
  try {
    const { dial } = await api<{ dial: string }>(`/cold-calling/${id}/start`, { body: { channel } });
    await Linking.openURL(channel === 'call' ? `tel:${dial.replace(/[^\d+*#]/g, '')}` : `https://wa.me/${waDigits(dial)}`);
  } catch (err) {
    Alert.alert(channel === 'call' ? 'Do not call now' : 'Do not message now', (err as Error).message);
  }
}
