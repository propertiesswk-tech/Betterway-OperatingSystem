import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Card, Field, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { nextStageOf, stageOf } from '@/lib/stages';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';
import type { MortgageCase } from '@/lib/types';
import { KeyboardScroll } from '@/components/keyboard-scroll';

export default function Advance() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, mutate } = useApi<{ cases: MortgageCase[] }>('/pipeline/cases');
  const c = data?.cases.find((x) => x.id === id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const next = nextStageOf(c.stage_code);
  if (!next) return null;

  const submit = async () => {
    if (!note.trim()) {
      warn();
      return Alert.alert('Evidence needed', 'Describe what was completed so the team and owners can trust the stage move.');
    }
    setBusy(true);
    try {
      const res = await api<{ mortgageCase: MortgageCase }>(`/pipeline/cases/${c.id}/advance`, { body: { nextStage: next.code, evidenceNote: note.trim() } });
      mutate((prev) => prev && { ...prev, cases: prev.cases.map((x) => (x.id === c.id ? { ...x, ...res.mortgageCase } : x)) });
      success();
      router.back();
    } catch (err) {
      warn();
      Alert.alert('Could not move stage', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, paddingTop: space.xxl, gap: space.lg }} keyboardShouldPersistTaps="handled">
      <View>
        <Txt variant="label" tone="faint">
          {c.borrower_name}
        </Txt>
        <Txt variant="title">
          {stageOf(c.stage_code).shortLabel} → {next.label}
        </Txt>
      </View>
      <Card>
        <Txt variant="label" tone="faint">
          Exit evidence for this stage
        </Txt>
        <Txt style={{ marginTop: 4 }}>{stageOf(c.stage_code).requiredEvidence}</Txt>
      </Card>
      <Field label="What was done" value={note} onChangeText={setNote} multiline placeholder="e.g. AIP received from ENBD, ref 44821, valid to 30 Jan" maxLength={2000} autoFocus />
      <Button title={`Confirm move to ${next.shortLabel}`} loading={busy} onPress={submit} />
    </KeyboardScroll>
  );
}
