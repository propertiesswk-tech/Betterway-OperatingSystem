import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

// Mirrors ENQUIRY_CHANNELS in src/shared/mortgage/workflow.ts.
const SOURCES = ['WhatsApp', 'Phone Call', 'Referral', 'Website', 'Walk-in (Oud Metha)', 'Bayut', 'Property Finder', 'Social Media', 'Brokerage Partner Relay'];
const PROFILES = [
  ['salaried', 'Salaried'],
  ['self_employed_full', 'Self-employed'],
  ['self_employed_low_doc', 'Low-doc'],
  ['non_resident', 'Non-resident'],
] as const;

export default function NewLead() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [price, setPrice] = useState('');
  const [income, setIncome] = useState('');
  const [source, setSource] = useState('WhatsApp');
  const [profile, setProfile] = useState<(typeof PROFILES)[number][0]>('salaried');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || undefined;

  const save = async () => {
    if (!name.trim() || phone.replace(/\D/g, '').length < 7) {
      warn();
      return Alert.alert('Name and phone needed', 'Add the client name and a valid phone number.');
    }
    setBusy(true);
    try {
      await api('/crm/leads', {
        body: {
          contactName: name.trim(),
          contactPhone: phone.trim(),
          sourceChannel: source,
          borrowerProfile: profile,
          propertyPriceAed: num(price),
          monthlyIncomeAed: num(income),
          notes: notes.trim(),
          sourcePage: 'betterway-mobile-app',
        },
      });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not save enquiry', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, paddingBottom: Math.max(insets.bottom, space.xl) + space.xl, gap: space.lg }}
      keyboardShouldPersistTaps="handled">
      <Txt variant="title">New enquiry</Txt>
      <Field label="Client name" value={name} onChangeText={setName} autoFocus textContentType="name" maxLength={160} />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+971 5x xxx xxxx" textContentType="telephoneNumber" maxLength={40} />
      <View style={{ gap: space.sm }}>
        <Txt variant="field">
          Source
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {SOURCES.map((s) => (
            <Chip key={s} label={s} selected={source === s} onPress={() => setSource(s)} />
          ))}
        </Row>
      </View>
      <View style={{ gap: space.sm }}>
        <Txt variant="field">
          Employment
        </Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {PROFILES.map(([v, l]) => (
            <Chip key={v} label={l} selected={profile === v} onPress={() => setProfile(v)} />
          ))}
        </Row>
      </View>
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Property price (AED)" value={price} onChangeText={setPrice} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1, minWidth: 135 }}>
          <Field label="Monthly income" value={income} onChangeText={setIncome} keyboardType="number-pad" />
        </View>
      </Row>
      <Field label="Notes" value={notes} onChangeText={setNotes} multiline maxLength={2000} />
      <Button title="Save enquiry" loading={busy} onPress={save} />
      <Txt variant="caption" tone="faint" style={{ textAlign: 'center' }}>
        Logged to the CRM with PDPL consent tracking. Phone numbers stay masked for non-owners.
      </Txt>
    </KeyboardScroll>
  );
}
