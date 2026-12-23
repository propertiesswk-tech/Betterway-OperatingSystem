import { useState } from 'react';
import { View } from 'react-native';

import { useJob } from '@/components/page';
import { Button, Card, Chip, Field, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { WORK_KIND_META, WORK_KINDS, type WorkKind } from '@/lib/staff-day';
import { space } from '@/lib/theme';

/** Many entries in one go, one client per line, for today's work or for a day's plan. */
export function ManyLines({ target, date, onSaved }: { target: 'work' | 'plan'; date?: string; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<WorkKind>('CALL');
  const [text, setText] = useState('');
  const [busy, run] = useJob();
  const n = text.split(/\r?\n/).filter((l) => l.trim()).length;
  if (!open) return <Button title="Add many at once" icon="plus" kind="secondary" onPress={() => setOpen(true)} />;
  const save = async () => {
    const ok = await run(async () => {
      await api('/daily-work/lines', { body: { target, kind, text, ...(target === 'plan' && date ? { date } : {}) } });
      await onSaved();
    });
    if (ok) {
      setText('');
      setOpen(false);
    }
  };
  return (
    <Card style={{ gap: space.md }}>
      <View>
        <Txt variant="bodyStrong">{target === 'work' ? 'Add many entries to today' : 'Add many to the plan'}</Txt>
        <Txt variant="caption" tone="muted">
          One client per line. Name, phone, result and notes are sorted for you.
        </Txt>
      </View>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {WORK_KINDS.map((k) => (
          <Chip key={k} label={WORK_KIND_META[k].label} selected={k === kind} onPress={() => setKind(k)} />
        ))}
      </Row>
      <Field label="Clients" value={text} onChangeText={setText} multiline maxLength={12_000} placeholder={'Ahmed 050 123 4567 interested\nMariam 055 987 6543 no answer'} style={{ minHeight: 150 }} />
      <Row>
        <Button title="Cancel" kind="secondary" onPress={() => setOpen(false)} style={{ flex: 1 }} />
        <Button title={n ? `Add ${n} ${n === 1 ? 'line' : 'lines'}` : 'Add'} loading={busy} disabled={!n || n > 100} onPress={() => void save()} style={{ flex: 1 }} />
      </Row>
      {n > 100 ? (
        <Txt variant="caption" tone="danger">
          Up to 100 lines at a time.
        </Txt>
      ) : null}
    </Card>
  );
}
