import { useState } from 'react';
import { Alert, View } from 'react-native';

import { useJob } from '@/components/page';
import { Tick } from '@/components/tick';
import { Button, Card, Divider, Field, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { byDepartment, type GivePerson, type GiveResult, type WorkKind } from '@/lib/shared/give-out';
import { space } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

/** The Owners, HR and the office admin give work to anyone, managers to their own people. Nobody else has the choice. */
export const useGivesWork = () => {
  const { hasPerm } = useAuth();
  return hasPerm(['crm.calling_lists_manage', 'crm.leads_view_all']);
};

/** Everyone by department, the viewer first. Tap to choose. */
export function PeopleList<P extends GivePerson>({ people, me, chosen, onTap, about }: { people: readonly P[]; me: number; chosen: readonly number[]; onTap: (p: P) => void; about?: (p: P) => string }) {
  const [find, setFind] = useState('');
  const wanted = find.trim().toLowerCase();
  const groups = byDepartment(people.filter((p) => `${p.name} ${p.job} ${p.department}`.toLowerCase().includes(wanted)), me);
  return (
    <View style={{ gap: space.md }}>
      {people.length > 8 ? <Field label="Find a name or department" value={find} onChangeText={setFind} autoCorrect={false} returnKeyType="search" /> : null}
      {groups.map((g) => (
        <View key={g.department} style={{ gap: space.xs }}>
          <Txt variant="field">{g.department}</Txt>
          <Card padded={false}>
            {g.people.map((p, i) => (
              <View key={p.id}>
                {i ? <Divider /> : null}
                <Tick on={chosen.includes(p.id)} leader={false} title={p.name} subtitle={[p.job, about?.(p)].filter(Boolean).join(' · ') || g.department} onPress={() => onTap(p)} />
              </View>
            ))}
          </Card>
        </View>
      ))}
      {groups.length ? null : <Txt tone="muted">Nobody by that name.</Txt>}
    </View>
  );
}

/** A line that shows who has it, with the list of names behind "Change". */
export function WhoTakes({ label, name, value, busy, onChange }: { label: string; name: string; value: number | null; busy?: boolean; onChange: (p: GivePerson) => void }) {
  const gives = useGivesWork();
  const [open, setOpen] = useState(false);
  const res = useApi<{ me: number; people: GivePerson[] }>(gives ? '/assign-work/people' : null);
  return (
    <View style={{ gap: space.md }}>
      <Row style={{ justifyContent: 'space-between', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Txt variant="caption" tone="muted">
            {label}
          </Txt>
          <Txt variant="bodyStrong">{name || 'Nobody yet'}</Txt>
        </View>
        {gives ? <Button small kind="secondary" loading={busy} title={open ? 'Close' : name ? 'Give to someone else' : 'Choose'} onPress={() => setOpen((x) => !x)} /> : null}
      </Row>
      {open && res.data ? (
        <PeopleList
          people={res.data.people}
          me={res.data.me}
          chosen={value ? [value] : []}
          onTap={(p) => {
            setOpen(false);
            onChange(p);
          }}
        />
      ) : null}
    </View>
  );
}

/** Who has this lead or number; choosing a name gives it to them and tells them. */
export function GiveTo({ kind, id, client, holder, holderName, onGiven }: { kind: WorkKind; id: number; client: string; holder: number | null; holderName: string; onGiven: () => void }) {
  const [busy, run] = useJob();
  const give = (p: GivePerson) =>
    run(async () => {
      const r = await api<GiveResult>('/assign-work', { body: { kind, ids: [id], userIds: [p.id] } });
      if (!r.changed) Alert.alert('Not moved', `${client} is closed, is already with ${p.name}, or is with someone outside your team.`);
      onGiven();
    }, 'Not given');
  return <WhoTakes label="Who takes it forward" name={holderName} value={holder} busy={busy} onChange={(p) => void give(p)} />;
}
