import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Icon } from './icon';
import { Avatar } from './ui';

/** A photo with a small camera on it: press it to change the photo. Without the right it is only the photo. */
export function EditableAvatar({ userId, ...avatar }: { userId: string; name?: string; initials?: string; url?: string | null; size: number; online?: boolean }) {
  const t = useTheme();
  const { user, hasPerm } = useAuth();
  const mine = userId === user?.id;
  if (!mine && !hasPerm('governance.hr_360_dossiers')) return <Avatar {...avatar} />;
  const dot = Math.max(22, avatar.size * 0.36);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={mine ? 'Change my photo' : `Change the photo of ${avatar.name ?? 'this person'}`}
      hitSlop={6}
      onPress={() => router.push({ pathname: '/photo', params: { user: mine ? 'me' : userId } })}>
      <Avatar {...avatar} />
      <View style={{ position: 'absolute', left: avatar.size - dot * 0.8, top: avatar.size - dot * 0.8, width: dot, height: dot, borderRadius: dot, borderWidth: 2, borderColor: t.surface, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="camera" size={dot * 0.55} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}
