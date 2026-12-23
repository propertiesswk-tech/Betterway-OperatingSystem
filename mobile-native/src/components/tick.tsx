import { Pressable } from 'react-native';

import { Icon } from '@/components/icon';
import { Badge, ListRow, tap } from '@/components/ui';
import { useTheme } from '@/lib/theme';

/** One person in a list where several can be chosen. */
export function Tick({ on, leader, title, subtitle, onPress }: { on: boolean; leader: boolean; title: string; subtitle: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={title}
      onPress={() => {
        tap();
        onPress();
      }}>
      <ListRow title={title} subtitle={subtitle} left={<Icon name={on ? 'checkCircle' : 'circle'} size={22} color={on ? t.primary : t.textFaint} />} right={leader ? <Badge label="Leader" tone="gold" /> : undefined} />
    </Pressable>
  );
}
