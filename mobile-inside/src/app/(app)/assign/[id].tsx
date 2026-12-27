import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { BwLive } from '../../../../modules/bw-live';
import { Avatar, Button, Card, Chips, Field, Header, ListRow, Loading, SearchBar, SectionTitle, Segmented, Txt } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { space, useTheme } from '@/lib/theme';
import type { TeamMember, VaultLead } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Mode = 'masked' | 'unmasked';

export default function AssignLeadScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { boot } = useAuth();

  useFocusEffect(
    useCallback(() => {
      BwLive.acquireScreenSecure();
      return () => {
        BwLive.releaseScreenSecure();
      };
    }, []),
  );

  const vault = useApi<{ ok?: boolean; isOwner?: boolean; leads: VaultLead[] }>('/api/crm-vault/leads');
  const team = useApi<{ ok?: boolean; members: TeamMember[] }>('/api/team');
  const lead = (vault.data?.leads ?? []).find((r) => String(r.id) === String(id));

  const [userId, setUserId] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('masked');
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    client_name: '',
    phone: '',
    email: '',
    community_area: '',
    mortgage_purpose: 'Residential Purchase',
    loan_band: '',
    source: 'Betterway Inside',
    advisor_brief: '',
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const staff = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (team.data?.members ?? [])
      .filter((p) => !s || `${p.name} ${p.designation ?? ''}`.toLowerCase().includes(s))
      .slice(0, 40);
  }, [team.data, q]);

  if (vault.loading || team.loading) return <Loading />;

  const submit = async () => {
    setBusy(true);
    try {
      if (isNew) {
        if (!form.client_name.trim() || form.phone.trim().length < 6) {
          throw new Error('Client name and phone number are required.');
        }
        await apiPost('/api/crm-vault/leads', {
          ...form,
          share_mode: mode,
          assigned_user_id: userId,
        });
      } else {
        if (!userId) throw new Error('Choose an advisor to assign this lead.');
        await apiPost(`/api/crm-vault/leads/${id}/assign`, {
          user_id: userId,
          advisor_brief: note.trim() || undefined,
          share_mode: mode,
        });
      }
      void vault.reload();
      router.back();
    } catch (e) {
      Alert.alert('Not saved', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const recall = () =>
    Alert.alert('Recall this Vault lead?', 'The advisor will lose access immediately.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Recall',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiPost(`/api/crm-vault/leads/${id}/assign`, { user_id: null });
            void vault.reload();
            router.back();
          } catch (e) {
            Alert.alert('Could not recall', errorText(e));
          }
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header
        title={isNew ? 'New Vault lead' : lead ? lead.vaultRef : 'Assign Vault lead'}
        subtitle={isNew ? 'Client Privacy Vault' : lead?.assignedUserId ? `Assigned · Advisor #${lead.assignedUserId}` : 'In Vault (unassigned)'}
        onBack={() => router.back()}
      />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: 60 }}>
        {isNew ? (
          <Card style={{ gap: space.lg }}>
            <Field label="Client name" value={form.client_name} onChangeText={set('client_name')} />
            <Field label="Phone" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="+971 5x xxx xxxx" />
            <Field label="Email (optional)" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
            <Chips
              label="Mortgage purpose"
              options={boot?.mortgage_purposes ?? ['Residential Purchase', 'Buyout / Refinance', 'Equity Release']}
              value={form.mortgage_purpose}
              onChange={set('mortgage_purpose')}
            />
            <Field label="Community / area" value={form.community_area} onChangeText={set('community_area')} placeholder="Dubai Hills, Marina, JVC…" />
            <Field label="Loan band" value={form.loan_band} onChangeText={set('loan_band')} placeholder="AED 1.5M – 2.5M" />
            <Field
              label="Advisor brief"
              value={form.advisor_brief}
              onChangeText={set('advisor_brief')}
              multiline
              style={{ minHeight: 80, textAlignVertical: 'top' }}
            />
          </Card>
        ) : lead ? (
          <Card style={{ gap: 6 }}>
            <Txt variant="label">{[lead.communityArea, lead.mortgagePurpose].filter(Boolean).join(' · ')}</Txt>
            <Txt variant="muted">{[lead.loanBand, lead.source].filter(Boolean).join(' · ') || 'No band recorded'}</Txt>
            <Txt variant="small">Status: {lead.status} · Phone: {lead.phone}</Txt>
          </Card>
        ) : null}

        {isNew || userId ? (
          <>
            <SectionTitle>Client contact details</SectionTitle>
            <Segmented<Mode>
              value={mode}
              onChange={setMode}
              options={[
                { value: 'masked', label: 'Hidden' },
                { value: 'unmasked', label: 'Shared' },
              ]}
            />
            <Txt variant="muted">
              {mode === 'masked'
                ? 'The advisor sees the brief and can add remarks. Only an Owner can open the number and call the client.'
                : 'The advisor sees the client name and number, and can call or message them.'}
            </Txt>
          </>
        ) : null}

        <SectionTitle>{isNew ? 'Assign to advisor (optional)' : 'Assign to advisor'}</SectionTitle>
        <SearchBar value={q} onChangeText={setQ} placeholder="Search Betterway team" />
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {staff.map((p) => (
            <ListRow
              key={p.id}
              title={p.name}
              subtitle={p.designation || 'Betterway Mortgages'}
              bold={userId === p.id}
              left={<Avatar name={p.name} userId={p.id} size={40} tone={userId === p.id ? t.success : undefined} />}
              right={userId === p.id ? <Txt color={t.success}>Selected</Txt> : null}
              onPress={() => setUserId(userId === p.id ? null : p.id)}
            />
          ))}
        </Card>
        {!isNew ? (
          <Field
            label="Advisor brief update (optional)"
            value={note}
            onChangeText={setNote}
            multiline
            style={{ minHeight: 72, textAlignVertical: 'top' }}
          />
        ) : null}
        <Button label={isNew ? 'Save to Vault' : 'Assign lead'} icon="check" loading={busy} onPress={() => void submit()} />
        {!isNew && lead?.assignedUserId ? <Button label="Recall to Vault" tone="secondary" onPress={recall} /> : null}
      </ScrollView>
    </View>
  );
}
