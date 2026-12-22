import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Button, Card, Chip, Divider, ErrorBanner, Field, ListRow, Row, SectionHeader, Skeleton, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { changedValues, showValue, toStored, type DeskDef, type DeskField, type DeskRow } from '@/lib/desks';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** Filled in by the server when left out. */
const SERVER_DEFAULTS = new Set(['me', 'today', 'now']);
const KEYBOARD = { money: 'decimal-pad', number: 'decimal-pad', percent: 'decimal-pad', int: 'number-pad', phone: 'phone-pad', email: 'email-address', url: 'url' } as const;
const NUMERIC = new Set(['money', 'number', 'percent', 'int']);

/** The OS form for one record, new or existing, from the same field list. */
export default function RecordEdit() {
  const t = useTheme();
  const { entity, id } = useLocalSearchParams<{ entity: string; id?: string }>();
  const key = encodeURIComponent(entity);
  const def = useApi<{ desk: DeskDef }>(`/desks/${key}`);
  const rec = useApi<DeskRow>(id ? `/api/e/${key}/${encodeURIComponent(id)}` : null);
  // The record as it was when this form opened: a refresh in the background never replaces what is being typed.
  const [opened, setOpened] = useState<DeskRow | null>(null);
  if (id && !opened && rec.data) setOpened(rec.data);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const desk = def.data?.desk;
  const error = def.error ?? rec.error;
  const ready = desk && (!id || opened);

  const start = (f: DeskField): unknown => (opened ? opened[f.name] : SERVER_DEFAULTS.has(String(f.default)) ? '' : (f.default ?? ''));
  const value = (f: DeskField) => (f.name in edits ? edits[f.name] : start(f));
  const set = (name: string, v: unknown) => setEdits((p) => ({ ...p, [name]: v }));
  // Structured data is edited in the OS, where each part has its own fields; masked values are not this person's to change.
  const fields = (desk?.fields ?? []).filter((f) => !f.readonly && f.type !== 'json' && !opened?.maskedFields?.includes(f.name));
  const sections = [...new Set(fields.map((f) => f.section))];

  const save = async () => {
    if (!desk) return;
    const typed = Object.fromEntries(fields.map((f) => [f.name, typeof value(f) === 'string' ? toStored(f, value(f) as string) : value(f)]));
    const missing = fields.filter((f) => f.required && f.type !== 'bool' && !SERVER_DEFAULTS.has(String(f.default)) && (typed[f.name] === null || typed[f.name] === undefined));
    if (missing.length) {
      warn();
      return Alert.alert('Still to fill in', missing.map((f) => f.label).join(', '));
    }
    const body = opened ? changedValues(opened, typed) : Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null && v !== undefined));
    if (opened && !Object.keys(body).length) return router.back();
    setBusy(true);
    try {
      const res = await api<{ id?: number; row?: { id: number }; pendingOwnerApproval?: boolean }>(id ? `/api/e/${key}/${encodeURIComponent(id)}` : `/api/e/${key}`, { method: id ? 'PATCH' : 'POST', body });
      success();
      if (res.pendingOwnerApproval) {
        return Alert.alert('Sent to the Owner', 'This change shows once an Owner approves it.', [{ text: 'OK', onPress: () => router.back() }]);
      }
      const newId = res.id ?? res.row?.id;
      if (id || !newId) router.back();
      else router.replace({ pathname: '/records/[entity]/[id]', params: { entity, id: String(newId) } });
    } catch (err) {
      warn();
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = (f: DeskField) => {
    const unit = f.type === 'money' && !/AED/.test(f.label) ? ' (AED)' : f.type === 'percent' && !f.label.includes('%') ? ' (%)' : '';
    const byServer = !id && SERVER_DEFAULTS.has(String(f.default));
    const label = `${f.label}${unit}${f.required && !byServer ? ' *' : ''}`;
    const v = value(f);
    if (f.type === 'bool') {
      return (
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong" style={{ flex: 1 }}>{f.label}</Txt>
          <Switch accessibilityLabel={f.label} value={v === true || v === 1 || v === '1'} onValueChange={(on) => set(f.name, on ? 1 : 0)} trackColor={{ false: t.border, true: t.primary }} thumbColor="#ffffff" />
        </Row>
      );
    }
    if (f.type === 'select') {
      return (
        <View style={{ gap: 6 }}>
          <Txt variant="field">{label}</Txt>
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {f.options.map((o) => (
              <Chip key={o.value} label={o.label} selected={String(v ?? '') === o.value} onPress={() => set(f.name, !f.required && String(v ?? '') === o.value ? '' : o.value)} />
            ))}
          </Row>
        </View>
      );
    }
    if (f.type === 'ref' && f.ref) {
      const shown = labels[f.name] ?? (opened && !(f.name in edits) ? showValue(f, opened) : '');
      return (
        <RefPicker
          label={label}
          entity={f.ref}
          empty={byServer ? 'Me' : 'Choose…'}
          shown={v ? shown || `#${String(v)}` : ''}
          onPick={(item) => {
            set(f.name, item ? item.id : '');
            setLabels((p) => ({ ...p, [f.name]: item?.label ?? '' }));
          }}
        />
      );
    }
    return (
      <Field
        label={label}
        value={v === null || v === undefined ? '' : String(v)}
        onChangeText={(s) => set(f.name, s)}
        multiline={f.type === 'textarea'}
        keyboardType={KEYBOARD[f.type as keyof typeof KEYBOARD]}
        autoCapitalize={f.type === 'email' || f.type === 'url' ? 'none' : undefined}
        placeholder={byServer ? (f.default === 'today' ? 'Today' : 'Now') : f.type === 'date' ? 'YYYY-MM-DD' : f.type === 'datetime' ? 'YYYY-MM-DDTHH:MM' : NUMERIC.has(f.type) ? '0' : undefined}
      />
    );
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.md, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: desk ? `${id ? 'Edit' : 'New'} ${desk.label.toLowerCase()}` : '' }} />
      {error ? <ErrorBanner message={error.message} onRetry={() => { void def.reload(); void rec.reload(); }} /> : null}
      {!ready && !error ? [0, 1, 2].map((i) => <Skeleton key={i} height={72} />) : null}
      {ready
        ? sections.map((s) => (
            <View key={s || 'main'} style={{ gap: space.md }}>
              {s ? <SectionHeader title={s} /> : null}
              {fields
                .filter((f) => f.section === s)
                .map((f) => (
                  <View key={f.name} style={{ gap: 4 }}>
                    {input(f)}
                    {f.help ? <Txt variant="caption" tone="faint">{f.help}</Txt> : null}
                  </View>
                ))}
            </View>
          ))
        : null}
      {ready ? <Button title={busy ? 'Saving…' : 'Save'} icon="check" onPress={() => void save()} disabled={busy} /> : null}
    </KeyboardScroll>
  );
}

type LookupItem = { id: number; label: string; status?: string };

/** Chooses a linked record (a client, bank, case…) by typing part of its name. */
function RefPicker({ label, entity, shown, empty, onPick }: { label: string; entity: string; shown: string; empty: string; onPick: (item: LookupItem | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const open = text !== null;
  const { data, error } = useApi<{ items: LookupItem[] }>(open ? `/api/e/${encodeURIComponent(entity)}/lookup?limit=12&q=${encodeURIComponent(text.trim())}` : null);
  if (!open) {
    return (
      <View style={{ gap: 6 }}>
        <Txt variant="field">{label}</Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          <Button title={shown || empty} kind="secondary" small onPress={() => setText('')} />
          {shown ? <Button title="Clear" kind="ghost" small onPress={() => onPick(null)} /> : null}
        </Row>
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      <Field label={label} value={text} onChangeText={setText} placeholder="Type a name" autoFocus autoCorrect={false} />
      <Card padded={false}>
        {error ? <View style={{ padding: space.md }}><Txt tone="danger">{error.message}</Txt></View> : null}
        {data && !data.items.length ? <View style={{ padding: space.md }}><Txt tone="muted">Nothing found</Txt></View> : null}
        {(data?.items ?? []).map((it, i) => (
          <View key={it.id}>
            {i ? <Divider inset={space.lg} /> : null}
            <ListRow
              title={it.label}
              subtitle={it.status}
              chevron={false}
              onPress={() => {
                onPick(it);
                setText(null);
              }}
            />
          </View>
        ))}
      </Card>
      <Button title="Cancel" kind="ghost" small onPress={() => setText(null)} />
    </View>
  );
}
