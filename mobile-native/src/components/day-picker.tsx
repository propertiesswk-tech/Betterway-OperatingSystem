import { View } from 'react-native';

import { Chip, Field, Row, Txt } from '@/components/ui';
import { shiftDate, todayDubai } from '@/lib/format';
import { isIsoDate, longDate } from '@/lib/shared/hr-desk';
import { space } from '@/lib/theme';

/** A date with one-day and one-week steps, so nobody has to type it. */
export function DayPicker({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  const ok = isIsoDate(value);
  const move = (n: number) => {
    const next = shiftDate(ok ? value : todayDubai(), n);
    onChange(min && next < min ? min : max && next > max ? max : next);
  };
  return (
    <View style={{ gap: space.sm }}>
      <Field
        label={`${label} (YYYY-MM-DD)`}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        keyboardType="numbers-and-punctuation"
        error={ok ? undefined : 'Write the date like 2026-12-31'}
      />
      {ok ? <Txt variant="caption">{`${new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}, ${longDate(value)}`}</Txt> : null}
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label="− week" onPress={() => move(-7)} />
        <Chip label="− day" onPress={() => move(-1)} />
        <Chip label="+ day" onPress={() => move(1)} />
        <Chip label="+ week" onPress={() => move(7)} />
      </Row>
    </View>
  );
}
