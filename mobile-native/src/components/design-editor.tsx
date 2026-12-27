import { type ReactNode, useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { Choice, useJob } from '@/components/page';
import { Button, Card, Field, Row, Txt } from '@/components/ui';
import { uploadPhoto } from '@/lib/api';
import { pickPhoto } from '@/lib/pick-photo';
import { type DesignEdits, type EditableDesign, isEdited, onlyChanges, startOf } from '@/lib/shared/card-edits';
import { space, useTheme } from '@/lib/theme';

const PLACES = [
  { value: '0', label: 'Top or left' },
  { value: '0.5', label: 'Middle' },
  { value: '1', label: 'Bottom or right' },
] as const;

/** Edits one design below how it looks. Saved for the person, so the app, the OS and the files show the same. */
export function DesignEditor({ d, edits, address, missing, preview, onSave, onClose }: {
  d: EditableDesign;
  edits: DesignEdits | undefined;
  /** The address of this design on the server. */
  address: string;
  /** Parts the person has not filled in, so switching them on shows nothing yet. */
  missing: readonly string[];
  preview?: (e: DesignEdits) => ReactNode;
  /** `null` brings our own design back. */
  onSave: (e: DesignEdits | null) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTheme();
  const [value, setValue] = useState(() => startOf(d, edits));
  // The picture is drawn again when somebody stops typing, not on every letter.
  const [shown, setShown] = useState(value);
  const [busy, run] = useJob();
  const [loading, load] = useJob();
  useEffect(() => {
    const id = setTimeout(() => setShown(value), 700);
    return () => clearTimeout(id);
  }, [value]);
  const set = (v: Partial<DesignEdits>) => setValue((old) => ({ ...old, ...v }));
  const finish = async (e: DesignEdits | null) => {
    if (await run(() => onSave(e))) onClose();
  };
  const choose = () =>
    void pickPhoto('photos', false)
      .then((p) => p && load(async () => set({ picture: (await uploadPhoto<{ picture: string }>(`${address}/picture`, p)).picture, at: 0.5 })))
      .catch((e: Error) => Alert.alert('Could not open the picture', e.message));

  return (
    <Card style={{ gap: space.lg }}>
      <View>
        <Txt variant="h2">Edit: {d.name}</Txt>
        <Txt variant="caption" tone="muted">The logo, the licence and the company name always stay.</Txt>
      </View>
      {preview?.(onlyChanges(d, shown))}
      {d.headline !== null ? <Field label="Headline" value={value.headline ?? ''} maxLength={90} multiline onChangeText={(headline) => set({ headline })} /> : null}
      {d.subline !== null ? (
        <View style={{ gap: 4 }}>
          <Field label="Line below" value={value.subline ?? ''} maxLength={180} multiline onChangeText={(subline) => set({ subline })} />
          <Txt variant="caption" tone="muted">Please do not promise a rate or an approval. The bank decides.</Txt>
        </View>
      ) : null}
      {d.line > 0 ? <Field label="Extra line" value={value.line ?? ''} maxLength={d.line} placeholder="For example the languages you speak" onChangeText={(line) => set({ line })} /> : null}
      {value.points?.map((p, i) => {
        const put = (k: 0 | 1, text: string) => set({ points: value.points!.map((q, j) => (j === i ? (k === 0 ? [text, q[1]] : [q[0], text]) : q)) });
        return (
          <View key={i} style={{ gap: space.sm }}>
            <Field label={`Point ${i + 1}`} value={p[0]} maxLength={40} onChangeText={(v) => put(0, v)} />
            <Field label={`Text of point ${i + 1}`} value={p[1]} maxLength={90} multiline onChangeText={(v) => put(1, v)} />
          </View>
        );
      })}
      {d.picture ? (
        <View style={{ gap: space.sm }}>
          <Txt variant="field">Picture</Txt>
          <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
            <Button small title="Use my own picture" icon="camera" kind="secondary" loading={loading} onPress={choose} />
            {value.picture ? <Button small title="Use the Betterway picture" kind="ghost" onPress={() => set({ picture: '', at: 0.5 })} /> : null}
          </Row>
          {value.picture ? (
            <Choice label="Which part is shown" options={PLACES} value={(value.at ?? 0.5) < 0.34 ? '0' : (value.at ?? 0.5) > 0.66 ? '1' : '0.5'} onChange={(v) => set({ at: Number(v) })} />
          ) : (
            <Txt variant="caption" tone="muted">A picture you took yourself or may use.</Txt>
          )}
        </View>
      ) : null}
      {d.parts.length > 0 ? (
        <View>
          <Txt variant="field">Show on it</Txt>
          {d.parts.map((p) => (
            <Row key={p.id} style={{ minHeight: 48, justifyContent: 'space-between', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Txt>{p.label}</Txt>
                {missing.includes(p.id) ? <Txt variant="caption" tone="muted">Not filled in yet, see “Edit details and photo”</Txt> : null}
              </View>
              <Switch accessibilityLabel={p.label} value={value.show?.[p.id] ?? p.on} onValueChange={(on) => set({ show: { ...value.show, [p.id]: on } })} trackColor={{ false: t.border, true: t.primary }} thumbColor="#ffffff" />
            </Row>
          ))}
        </View>
      ) : null}
      <Row>
        <Button title="Cancel" kind="secondary" disabled={busy} onPress={onClose} style={{ flex: 1 }} />
        <Button title="Save" loading={busy} disabled={loading || (d.headline !== null && !value.headline?.trim())} onPress={() => void finish(onlyChanges(d, value))} style={{ flex: 1 }} />
      </Row>
      {isEdited(edits) ? <Button title="Back to the Betterway design" kind="ghost" disabled={busy} onPress={() => void finish(null)} /> : null}
    </Card>
  );
}
