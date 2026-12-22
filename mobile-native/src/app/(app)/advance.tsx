import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SirenDetailHeader, SirenFilterPills } from '@/components/siren-ui';
import { KeyboardScroll } from '@/components/keyboard-scroll';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Field, Row, success, Txt, warn } from '@/components/ui';
import { api } from '@/lib/api';
import { nextStageOf, STAGES, stageOf } from '@/lib/stages';
import { space, useTheme } from '@/lib/theme';
import type { MortgageCase } from '@/lib/types';
import { useApi } from '@/lib/use-api';

export default function Advance() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, mutate } = useApi<{ cases: MortgageCase[] }>('/pipeline/cases', { areas: ['cases'] });
  const c = data?.cases.find((x) => x.id === id);

  const curStage = c ? stageOf(c.stage_code) : STAGES[0]!;
  const defaultNext = c ? nextStageOf(c.stage_code) : null;
  const [targetCode, setTargetCode] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [exceptionApproved, setExceptionApproved] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <SirenDetailHeader title="Move Pipeline Stage" verified={false} />
        <View style={{ flex: 1, padding: space.xl, justifyContent: 'center' }}>
          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
          <EmptyState icon="pipeline" title={data ? 'Case not found' : 'Loading case…'} />
        </View>
      </View>
    );
  }

  const chosenCode = targetCode ?? defaultNext?.code ?? STAGES[Math.max(0, curStage.order - 2)]?.code ?? curStage.code;
  const target = stageOf(chosenCode);
  const isForward = target.order > curStage.order;
  const needsDbrException = curStage.order <= 2 && target.order >= 3 && Number(c.dbr_pct) > 50;

  const submit = async () => {
    if (chosenCode === c.stage_code) {
      return Alert.alert('Same stage selected', 'Choose a new stage to move this mortgage file.');
    }
    if (note.trim().length < 4) {
      warn();
      return Alert.alert(
        isForward ? 'Exit evidence required' : 'Reason required',
        isForward
          ? `Document the completed exit evidence: ${target.requiredEvidence}`
          : 'Add a short reason for returning this file to an earlier stage.',
      );
    }
    setBusy(true);
    try {
      const res = await api<{ mortgageCase?: MortgageCase; case?: MortgageCase }>(
        `/pipeline/cases/${c.id}/advance`,
        {
          body: {
            nextStage: chosenCode,
            stage_code: chosenCode,
            evidenceNote: note.trim(),
            exceptionApproved,
          },
        },
      );
      const updated = res.mortgageCase ?? res.case;
      if (updated) {
        mutate((prev) => prev && { ...prev, cases: prev.cases.map((x) => (x.id === c.id ? { ...x, ...updated } : x)) });
      }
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
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <SirenDetailHeader title={c.case_code} verified />
      <KeyboardScroll
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, space.xl) + 28,
          gap: space.md,
        }}
        keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: space.xl }}>
          <Txt variant="label" tone="faint">
            {c.borrower_name}
          </Txt>
          <Txt variant="h2" style={{ marginTop: 2 }}>
            {curStage.shortLabel} → {target.shortLabel}
          </Txt>
        </View>

        <SirenFilterPills
          items={STAGES.filter((s) => s.code !== c.stage_code).map((s) => ({
            key: s.code,
            label: s.shortLabel,
          }))}
          selectedKey={chosenCode}
          onSelect={setTargetCode}
          contentContainerStyle={{ paddingHorizontal: space.xl }}
        />

        <View style={{ paddingHorizontal: space.xl, gap: space.md }}>
          <Card>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Txt variant="label" tone="faint">
                {isForward ? 'REQUIRED STAGE EXIT EVIDENCE' : 'STAGE RETURN REASON'}
              </Txt>
              {target.slaHours > 0 ? <Badge label={`SLA ${target.slaHours}h · ${target.ownerDesk}`} tone="info" /> : null}
            </Row>
            <Txt variant="bodyStrong">{target.requiredEvidence}</Txt>
          </Card>

          {needsDbrException ? (
            <Card>
              <View style={{ gap: 8 }}>
                <Badge label={`CBUAE 50% DBR Alert (${Number(c.dbr_pct).toFixed(1)}%)`} tone="danger" />
                <Txt variant="caption" tone="muted">
                  Borrower stressed DBR exceeds 50%. Confirm liability settlement / co-borrower credit exception to proceed past Eligibility.
                </Txt>
                <Chip
                  label={exceptionApproved ? '✓ Credit Exception Documented' : 'Confirm Credit Committee Exception'}
                  selected={exceptionApproved}
                  onPress={() => setExceptionApproved((v) => !v)}
                />
              </View>
            </Card>
          ) : null}

          <Field
            label={isForward ? 'Completed Evidence & Reference' : 'Reason for Stage Return'}
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="e.g. Written AIP received from ENBD (ref 44821), valid 60 days; valuation fee link shared."
            maxLength={2000}
            autoFocus
          />

          <Button
            title={`${isForward ? 'Advance' : 'Move'} to ${target.shortLabel}`}
            icon="arrow"
            loading={busy}
            onPress={() => void submit()}
          />
        </View>
      </KeyboardScroll>
    </View>
  );
}
