import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Row, Txt } from '@/components/ui';
import { callNumber, openNumber } from '@/lib/contact';
import { reached, type PlanItem } from '@/lib/staff-day';
import { useTheme } from '@/lib/theme';

/** A client's number under a line of work: one press calls it, when it can be dialled. */
export function LinePhone({ phone, name }: { phone: string; name: string }) {
  const t = useTheme();
  if (!phone) return null;
  const open = openNumber(phone);
  if (!open)
    return (
      <Txt variant="caption" tone="muted">
        {phone}
      </Txt>
    );
  return (
    <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={`Call ${name || phone}`} onPress={() => void callNumber(open, name)} style={{ alignSelf: 'flex-start' }}>
      <Row style={{ gap: 5 }}>
        <Icon name="call" size={12} color={t.primary} />
        <Txt variant="caption" tone="primary">
          {phone}
        </Txt>
      </Row>
    </Pressable>
  );
}

/** How far a number in the plan has come. It fills by itself with every call or other work of that kind. */
export function NumberReached({ item }: { item: PlanItem }) {
  const t = useTheme();
  if (!item.qty) return null;
  return (
    <Row style={{ gap: 8 }}>
      <View style={{ flex: 1, maxWidth: 160, height: 6, borderRadius: 3, backgroundColor: t.border, overflow: 'hidden' }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: t.primary, width: `${Math.min(100, ((item.doneQty ?? 0) / item.qty) * 100)}%` }} />
      </View>
      <Txt variant="caption">{reached(item)}</Txt>
    </Row>
  );
}
