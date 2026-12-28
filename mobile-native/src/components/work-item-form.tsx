import { View } from 'react-native';

import { Chip, Field, Row, Txt } from '@/components/ui';
import { fieldLabel, KIND_FIELDS, WORK_KIND_META, WORK_KINDS, type WorkKind, type WorkValues } from '@/lib/staff-day';
import { space } from '@/lib/theme';

/** Kind picker and the details asked for that kind: shared by Daily work (what was done) and the next-day plan. */
export function WorkItemForm({
  kind,
  onKind,
  values,
  onChange,
  counts,
  withOutcome,
  notesLabel = 'Notes',
}: {
  kind: WorkKind;
  onKind: (k: WorkKind) => void;
  values: WorkValues;
  onChange: (v: WorkValues) => void;
  counts?: Record<string, number>;
  withOutcome?: boolean;
  notesLabel?: string;
}) {
  const set = (k: keyof WorkValues) => (v: string) => onChange({ ...values, [k]: v });
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <Txt variant="field">Section</Txt>
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {WORK_KINDS.map((k) => (
            <Chip key={k} label={WORK_KIND_META[k].label} selected={kind === k} count={counts ? counts[k] ?? 0 : undefined} onPress={() => onKind(k)} />
          ))}
        </Row>
        <Txt variant="caption" tone="faint">
          {WORK_KIND_META[kind].hint}
        </Txt>
      </View>
      <Field label="How many" value={values.qty} onChangeText={(v) => set('qty')(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="Leave empty for one" maxLength={3} />
      {KIND_FIELDS[kind].map((n) => (
        <Field
          key={n}
          label={fieldLabel(kind, n)}
          value={values[n]}
          onChangeText={set(n)}
          keyboardType={n === 'contactPhone' ? 'phone-pad' : 'default'}
          autoCapitalize={n === 'caseRef' ? 'characters' : 'sentences'}
          maxLength={n === 'contactPhone' ? 40 : 140}
        />
      ))}
      {withOutcome ? <Field label="Result" value={values.outcome} onChangeText={set('outcome')} placeholder={Number(values.qty) > 1 ? 'e.g. 6 interested, 9 want a call back' : 'e.g. Docs promised by Thursday'} maxLength={300} /> : null}
      <Field label={notesLabel} value={values.notes} onChangeText={set('notes')} multiline maxLength={2000} />
    </View>
  );
}
