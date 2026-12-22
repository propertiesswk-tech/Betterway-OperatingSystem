import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Field, Row, success, warn } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { space } from '@/lib/theme';

/** Approve or refuse a leave request, in the pop-up and on the leave screen. A refusal needs a reason. */
export function LeaveDecision({ leaveId, onDone }: { leaveId: number; onDone: () => void }) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'Approved' | 'Rejected' | null>(null);

  const decide = async (decision: 'Approved' | 'Rejected') => {
    setBusy(decision);
    try {
      await api(`/api/hr-desk/leave/${leaveId}/decide`, { body: { decision, note: note.trim() } });
      success();
      onDone();
    } catch (err) {
      warn();
      Alert.alert('Not saved', (err as Error).message);
      // Someone else decided it first: nothing is left to do here.
      if (err instanceof ApiError && err.status === 409) onDone();
    } finally {
      setBusy(null);
    }
  };

  if (refusing) {
    return (
      <View style={{ gap: space.sm }}>
        <Field label="Reason (the person sees this)" value={note} onChangeText={setNote} multiline maxLength={500} autoFocus />
        <Row style={{ gap: space.sm }}>
          <Button title="Back" kind="ghost" style={{ flex: 1 }} onPress={() => setRefusing(false)} />
          <Button title="Refuse leave" kind="danger" style={{ flex: 1 }} disabled={!note.trim()} loading={busy === 'Rejected'} onPress={() => void decide('Rejected')} />
        </Row>
      </View>
    );
  }
  return (
    <Row style={{ gap: space.sm }}>
      <Button title="Refuse" icon="close" kind="secondary" style={{ flex: 1 }} onPress={() => setRefusing(true)} />
      <Button title="Approve" icon="check" style={{ flex: 1 }} loading={busy === 'Approved'} onPress={() => void decide('Approved')} />
    </Row>
  );
}
