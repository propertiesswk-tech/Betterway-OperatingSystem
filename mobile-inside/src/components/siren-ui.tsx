import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { initials } from '@/lib/format';
import { font } from '@/lib/theme';
import { Icon, type IconName } from './icon';
import { Avatar, tap } from './ui';

const DUBAI_OFFSET_MS = 4 * 3600_000;

function getDubaiClockTiles(nowMs = Date.now()): [string, string, string] {
  const d = new Date(nowMs + DUBAI_OFFSET_MS);
  const h = String(d.getUTCHours());
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  return [h, mins[0] ?? '0', mins[1] ?? '0'];
}

function FilterSlidersGlyph({ color = '#0E6954' }: { color?: string }) {
  return (
    <View style={{ width: 17, height: 14, justifyContent: 'space-between' }}>
      <View style={{ height: 2, backgroundColor: color, borderRadius: 2, justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            left: 3,
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
      </View>
      <View style={{ height: 2, backgroundColor: color, borderRadius: 2, justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            right: 3,
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
      </View>
      <View style={{ height: 2, backgroundColor: color, borderRadius: 2, justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            left: 7,
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
      </View>
    </View>
  );
}

export function SirenSectionHeader({
  title,
  actionLabel,
  onPressAction,
}: {
  title: string;
  actionLabel?: string;
  onPressAction?: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        paddingTop: 18,
        paddingBottom: 10,
      }}
    >
      <Text style={{ fontFamily: font.bold, fontSize: 18, color: '#070E1A' }}>{title}</Text>
      {actionLabel && onPressAction ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => {
            tap();
            onPressAction();
          }}
        >
          <Text style={{ fontFamily: font.semibold, fontSize: 13.5, color: '#0E6954' }}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 1. Top context bar: 46px ring-framed Avatar + 2-line context block + 44px elevated circular action button. */
export function SirenTopBar({
  avatarName,
  avatarUser,
  avatarTone,
  online = true,
  onPressAvatar,
  eyebrow,
  statusText,
  statusIcon = 'wifi',
  statusOnline = true,
  onPressContext,
  rightIcon = 'bell',
  rightLabel = 'Action',
  unreadCount = 0,
  onPressRight,
}: {
  avatarName: string;
  avatarUser?: number;
  avatarTone?: string;
  online?: boolean;
  onPressAvatar?: () => void;
  eyebrow: string;
  statusText: string;
  statusIcon?: IconName;
  statusOnline?: boolean;
  onPressContext?: () => void;
  rightIcon?: IconName;
  rightLabel?: string;
  unreadCount?: number;
  onPressRight?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top + 10,
        paddingBottom: 10,
        paddingHorizontal: 18,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open profile"
        disabled={!onPressAvatar}
        onPress={() => {
          if (!onPressAvatar) return;
          tap();
          onPressAvatar();
        }}
        style={({ pressed }) => ({
          width: 46,
          height: 46,
          borderRadius: 23,
          borderWidth: 2,
          borderColor: '#D7B158',
          backgroundColor: '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.82 : 1,
          shadowColor: '#070E1A',
          shadowOpacity: 0.08,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 3,
        })}
      >
        <Avatar name={avatarName} userId={avatarUser} size={38} online={online} tone={avatarTone} />
      </Pressable>

      <Pressable
        disabled={!onPressContext}
        onPress={() => {
          if (!onPressContext) return;
          tap();
          onPressContext();
        }}
        style={{ flex: 1, minWidth: 0, gap: 2 }}
      >
        <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12.5, color: '#5A6676' }}>
          {eyebrow}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name={statusIcon} size={14} color={statusOnline ? '#0E6954' : '#B45309'} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.bold, fontSize: 15, color: '#070E1A' }}>
            {statusText}
          </Text>
        </View>
      </Pressable>

      {onPressRight ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={rightLabel}
          hitSlop={8}
          onPress={() => {
            tap();
            onPressRight();
          }}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: pressed ? '#F2F6F4' : '#FFFFFF',
            borderWidth: 1,
            borderColor: '#E6ECE9',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#070E1A',
            shadowOpacity: 0.07,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
            elevation: 3,
          })}
        >
          <Icon name={rightIcon} size={20} color="#070E1A" />
          {unreadCount > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: 8,
                right: 9,
                width: 9,
                height: 9,
                borderRadius: 5,
                backgroundColor: '#D7B158',
                borderWidth: 1.5,
                borderColor: '#FFFFFF',
              }}
            />
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
}

/** 2. Frosted emerald-mist hero container with 3-tile Dubai digital clock and floating pure-white pill search bar. */
export function SirenReminderHero({
  icon = 'clock',
  title,
  subtitle,
  clockTiles,
  searchValue,
  onChangeSearch,
  searchPlaceholder = 'Search chats, colleagues, Vault refs…',
  onPressSearch,
  onPressFilter,
  filterIcon,
  filterLabel = 'Quick filter',
  style,
}: {
  icon?: IconName;
  title: string;
  subtitle: string;
  clockTiles?: [string, string, string];
  searchValue?: string;
  onChangeSearch?: (v: string) => void;
  searchPlaceholder?: string;
  onPressSearch?: () => void;
  onPressFilter?: () => void;
  filterIcon?: IconName;
  filterLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [liveTiles, setLiveTiles] = useState<[string, string, string]>(() => getDubaiClockTiles());

  useEffect(() => {
    if (clockTiles) return;
    const tick = () => {
      if (AppState.currentState === 'active') {
        setLiveTiles(getDubaiClockTiles());
      }
    };
    const interval = setInterval(tick, 60_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setLiveTiles(getDubaiClockTiles());
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [clockTiles]);

  const [hTile, m1Tile, m2Tile] = clockTiles ?? liveTiles;

  return (
    <LinearGradient
      colors={['#DFEFEA', '#EDF5F2', '#F7F6F1']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        {
          marginHorizontal: 18,
          borderRadius: 26,
          borderWidth: 1.5,
          borderColor: '#FFFFFF',
          padding: 16,
          gap: 14,
          shadowColor: '#070E1A',
          shadowOpacity: 0.06,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 3,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            backgroundColor: '#FFFFFF',
            borderWidth: 1,
            borderColor: '#E4EFEA',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} size={20} color="#0E6954" />
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 15, color: '#070E1A' }}>
            {title}
          </Text>
          <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12.5, color: '#526273' }}>
            {subtitle}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={styles.digitTile}>
            <Text style={styles.digitText}>{hTile}</Text>
          </View>
          <Text style={{ fontFamily: font.heavy, fontSize: 15, color: '#0E6954', marginHorizontal: 1 }}>:</Text>
          <View style={styles.digitTile}>
            <Text style={styles.digitText}>{m1Tile}</Text>
          </View>
          <View style={styles.digitTile}>
            <Text style={styles.digitText}>{m2Tile}</Text>
          </View>
        </View>
      </View>

      <View
        style={{
          height: 52,
          borderRadius: 18,
          backgroundColor: '#FFFFFF',
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: 14,
          paddingRight: 7,
          gap: 10,
          borderWidth: 1,
          borderColor: '#EBF1EE',
          shadowColor: '#070E1A',
          shadowOpacity: 0.05,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 2,
        }}
      >
        <Icon name="search" size={18} color="#737D8C" />
        {onChangeSearch ? (
          <TextInput
            value={searchValue ?? ''}
            onChangeText={onChangeSearch}
            placeholder={searchPlaceholder}
            placeholderTextColor="#7E8997"
            style={{
              flex: 1,
              fontFamily: font.medium,
              fontSize: 14.5,
              color: '#070E1A',
              paddingVertical: 8,
            }}
          />
        ) : (
          <Pressable
            onPress={() => {
              if (!onPressSearch) return;
              tap();
              onPressSearch();
            }}
            style={{ flex: 1, justifyContent: 'center', paddingVertical: 8 }}
          >
            <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 14.5, color: '#7E8997' }}>
              {searchPlaceholder}
            </Text>
          </Pressable>
        )}
        {onPressFilter ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={filterLabel}
            hitSlop={6}
            onPress={() => {
              tap();
              onPressFilter();
            }}
            style={({ pressed }) => ({
              width: 38,
              height: 38,
              borderRadius: 13,
              backgroundColor: pressed ? '#D0EAE2' : '#E3F2EE',
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            {filterIcon ? <Icon name={filterIcon} size={18} color="#0E6954" /> : <FilterSlidersGlyph color="#0E6954" />}
          </Pressable>
        ) : null}
      </View>
    </LinearGradient>
  );
}

/** 3. Horizontal pill chips with Sovereign Emerald gradient on active pill and pure-white inactive pills. */
export function SirenFilterPills<T extends string>({
  options,
  value,
  onChange,
  contentContainerStyle,
}: {
  options: readonly { value: T; label: string; count?: number; icon?: IconName }[];
  value: T;
  onChange: (v: T) => void;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[{ paddingHorizontal: 18, paddingVertical: 4, gap: 10 }, contentContainerStyle]}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        if (active) {
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              onPress={() => {
                tap();
                onChange(opt.value);
              }}
              style={{
                borderRadius: 999,
                shadowColor: '#0E6954',
                shadowOpacity: 0.28,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 4 },
                elevation: 3,
              }}
            >
              <LinearGradient
                colors={['#1BA37E', '#0E6954']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 999,
                }}
              >
                {opt.icon ? <Icon name={opt.icon} size={14} color="#FFFFFF" /> : null}
                <Text style={{ fontFamily: font.bold, fontSize: 13.5, color: '#FFFFFF' }}>{opt.label}</Text>
                {opt.count ? (
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 1,
                      borderRadius: 999,
                      backgroundColor: 'rgba(255,255,255,0.22)',
                    }}
                  >
                    <Text style={{ fontFamily: font.bold, fontSize: 11.5, color: '#FFFFFF', fontVariant: ['tabular-nums'] }}>
                      {opt.count}
                    </Text>
                  </View>
                ) : null}
              </LinearGradient>
            </Pressable>
          );
        }
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            onPress={() => {
              tap();
              onChange(opt.value);
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 999,
              backgroundColor: pressed ? '#F2F6F4' : '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E3E8E5',
            })}
          >
            {opt.icon ? <Icon name={opt.icon} size={14} color="#0E6954" /> : null}
            <Text style={{ fontFamily: font.semibold, fontSize: 13.5, color: '#334155' }}>{opt.label}</Text>
            {opt.count ? (
              <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, backgroundColor: '#EEF3F1' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 11.5, color: '#0E6954', fontVariant: ['tabular-nums'] }}>
                  {opt.count}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** 4. Horizontal featured card (276px wide): diagonal Emerald gradient when featured, pure-white peeking card otherwise. */
export function SirenFeaturedCard({
  featured = false,
  icon,
  orgTitle,
  orgSubtitle = 'Betterway OS',
  badgeLabel = 'Live',
  pinIcon = 'flag',
  headline,
  subtitle,
  avatars = [],
  extraCount,
  ctaLabel = 'Open ↗',
  onPress,
}: {
  featured?: boolean;
  icon: IconName;
  orgTitle: string;
  orgSubtitle?: string;
  badgeLabel?: string;
  pinIcon?: IconName;
  headline: string;
  subtitle: string;
  avatars?: readonly string[];
  extraCount?: number;
  ctaLabel?: string;
  onPress: () => void;
}) {
  const shownAvatars = avatars.slice(0, 3);
  const overflowCount = extraCount ?? (avatars.length > 3 ? avatars.length - 3 : 0);

  const innerContent = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            backgroundColor: featured ? '#FFFFFF' : '#E8F4F0',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} size={20} color="#0E6954" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text
            numberOfLines={1}
            style={{ fontFamily: font.bold, fontSize: 13.5, color: featured ? '#FFFFFF' : '#070E1A' }}
          >
            {orgTitle}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: font.medium,
                fontSize: 11.5,
                color: featured ? 'rgba(255,255,255,0.82)' : '#64748B',
              }}
            >
              {orgSubtitle}
            </Text>
            <Text
              style={{
                fontFamily: font.bold,
                fontSize: 11,
                color: featured ? '#D7B158' : '#0E6954',
              }}
            >
              ✓ {badgeLabel}
            </Text>
          </View>
        </View>
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: featured ? 'rgba(255,255,255,0.16)' : '#F4F7F5',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={pinIcon} size={15} color="#D7B158" />
        </View>
      </View>

      <View style={{ gap: 4, marginTop: 14, marginBottom: 16 }}>
        <Text
          numberOfLines={2}
          style={{
            fontFamily: font.bold,
            fontSize: 18,
            lineHeight: 23,
            color: featured ? '#FFFFFF' : '#070E1A',
          }}
        >
          {headline}
        </Text>
        <Text
          numberOfLines={2}
          style={{
            fontFamily: font.medium,
            fontSize: 13,
            lineHeight: 18,
            color: featured ? 'rgba(255,255,255,0.82)' : '#5A6676',
          }}
        >
          {subtitle}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {(shownAvatars.length ? shownAvatars : ['BW', 'OS']).map((nm, idx) => (
            <View
              key={`${nm}-${idx}`}
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                marginLeft: idx === 0 ? 0 : -8,
                backgroundColor: idx % 2 === 0 ? '#070E1A' : '#D7B158',
                borderWidth: 2,
                borderColor: featured ? '#0E6954' : '#FFFFFF',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: font.bold, fontSize: 10, color: '#FFFFFF' }}>{initials(nm)}</Text>
            </View>
          ))}
          {overflowCount > 0 ? (
            <View
              style={{
                height: 28,
                paddingHorizontal: 8,
                borderRadius: 14,
                marginLeft: -6,
                backgroundColor: featured ? 'rgba(255,255,255,0.22)' : '#E8F4F0',
                borderWidth: 2,
                borderColor: featured ? '#0E6954' : '#FFFFFF',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontFamily: font.bold,
                  fontSize: 10.5,
                  color: featured ? '#FFFFFF' : '#0E6954',
                  fontVariant: ['tabular-nums'],
                }}
              >
                +{overflowCount}
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={{
            paddingHorizontal: 13,
            paddingVertical: 7,
            borderRadius: 999,
            backgroundColor: featured ? 'rgba(255,255,255,0.18)' : '#E8F4F0',
          }}
        >
          <Text style={{ fontFamily: font.bold, fontSize: 13, color: featured ? '#FFFFFF' : '#0E6954' }}>
            {ctaLabel}
          </Text>
        </View>
      </View>
    </>
  );

  if (featured) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          tap();
          onPress();
        }}
        style={({ pressed }) => ({
          width: 276,
          borderRadius: 26,
          opacity: pressed ? 0.92 : 1,
          shadowColor: '#0E6954',
          shadowOpacity: 0.28,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
          elevation: 5,
        })}
      >
        <LinearGradient
          colors={['#1CA580', '#0E6954', '#094A3B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            borderRadius: 26,
            padding: 18,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.25)',
            justifyContent: 'space-between',
          }}
        >
          {innerContent}
        </LinearGradient>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({
        width: 276,
        borderRadius: 26,
        padding: 18,
        backgroundColor: pressed ? '#F7FAF8' : '#FFFFFF',
        borderWidth: 1,
        borderColor: '#E6EBE8',
        justifyContent: 'space-between',
        shadowColor: '#070E1A',
        shadowOpacity: 0.06,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 2,
      })}
    >
      {innerContent}
    </Pressable>
  );
}

/** 5. Pure-white elevated squircle activity card with 42px tinted medallion, verified subtitle, and up to 3 metadata pills. */
export function SirenActivityCard({
  icon,
  avatarName,
  tone = '#0E6954',
  orgTitle,
  verifiedText,
  metaRight,
  badgeIcon = 'shield',
  badgeTone = '#D7B158',
  headline,
  subtitle,
  pills = [],
  unread = false,
  onPress,
  onLongPress,
  style,
}: {
  icon?: IconName;
  avatarName?: string;
  tone?: string;
  orgTitle: string;
  verifiedText?: string;
  metaRight?: string;
  badgeIcon?: IconName;
  badgeTone?: string;
  headline: string;
  subtitle?: string;
  pills?: readonly string[];
  unread?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const shownPills = pills.filter(Boolean).slice(0, 3);
  return (
    <Pressable
      disabled={!onPress && !onLongPress}
      onPress={() => {
        if (!onPress) return;
        tap();
        onPress();
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        {
          backgroundColor: pressed ? '#F8FBF9' : '#FFFFFF',
          borderRadius: 24,
          padding: 18,
          borderWidth: 1,
          borderColor: unread ? '#B5DDD2' : '#E6EBE8',
          gap: 12,
          shadowColor: '#070E1A',
          shadowOpacity: 0.05,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 5 },
          elevation: 2,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 14,
            backgroundColor: `${tone}16`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {icon ? (
            <Icon name={icon} size={20} color={tone} />
          ) : (
            <Text style={{ fontFamily: font.bold, fontSize: 14, color: tone }}>{initials(avatarName || headline)}</Text>
          )}
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 13.5, color: '#334155' }}>
            {orgTitle}
          </Text>
          {verifiedText ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontFamily: font.bold, fontSize: 11.5, color: '#0E6954' }}>✓</Text>
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: font.medium, fontSize: 12, color: '#64748B' }}>
                {verifiedText}
              </Text>
            </View>
          ) : null}
        </View>

        {metaRight ? (
          <Text style={{ fontFamily: font.medium, fontSize: 11.5, color: unread ? '#0E6954' : '#737D8C' }}>
            {metaRight}
          </Text>
        ) : null}

        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: '#F4F7F5',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={badgeIcon} size={15} color={badgeTone} />
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: unread ? font.heavy : font.bold,
            fontSize: 17,
            lineHeight: 22,
            color: '#070E1A',
          }}
        >
          {headline}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={{ fontFamily: font.regular, fontSize: 13.5, lineHeight: 19, color: '#526273' }}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {shownPills.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {shownPills.map((p, idx) => (
            <View
              key={`${p}-${idx}`}
              style={{
                backgroundColor: '#F2F6F4',
                borderRadius: 999,
                paddingHorizontal: 11,
                paddingVertical: 5,
                borderWidth: 1,
                borderColor: '#E5ECE9',
              }}
            >
              <Text numberOfLines={1} style={{ fontFamily: font.semibold, fontSize: 12, color: '#334155' }}>
                {p}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

export interface SirenDockTab {
  key: string;
  label: string;
  icon: IconName;
  badge?: number;
}

/** 6. Custom 5-slot curved floating bottom navigation bar with raised glowing center action orb. */
export function SirenFloatingDock({
  leftTabs,
  rightTabs,
  activeKey,
  onSelectTab,
  orbIcon = 'dialpad',
  orbLabel = 'Betterway Quick Connect',
  onPressOrb,
}: {
  leftTabs: readonly SirenDockTab[];
  rightTabs: readonly SirenDockTab[];
  activeKey: string;
  onSelectTab: (key: string) => void;
  orbIcon?: IconName;
  orbLabel?: string;
  onPressOrb: () => void;
}) {
  const insets = useSafeAreaInsets();

  const renderSlot = (tab: SirenDockTab, slotId: string) => {
    const active = activeKey === tab.key;
    const badge = tab.badge ?? 0;
    return (
      <Pressable
        key={slotId}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={tab.label}
        hitSlop={6}
        onPress={() => {
          tap();
          onSelectTab(tab.key);
        }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 4, gap: 3 }}
      >
        <View style={{ width: 32, height: 26, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={tab.icon} size={22} color={active ? '#0E6954' : '#7B8798'} />
          {badge > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: -4,
                right: -10,
                minWidth: 18,
                height: 18,
                borderRadius: 9,
                paddingHorizontal: 4,
                backgroundColor: '#DC2626',
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1.5,
                borderColor: '#FFFFFF',
              }}
            >
              <Text style={{ fontFamily: font.bold, fontSize: 9.5, color: '#FFFFFF', fontVariant: ['tabular-nums'] }}>
                {badge > 99 ? '99+' : badge}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: active ? font.bold : font.medium,
            fontSize: 11.5,
            color: active ? '#0E6954' : '#7B8798',
          }}
        >
          {tab.label}
        </Text>
        <View
          style={{
            width: 16,
            height: 3,
            borderRadius: 2,
            backgroundColor: active ? '#0E6954' : 'transparent',
          }}
        />
      </Pressable>
    );
  };

  return (
    <View
      style={{
        backgroundColor: '#FFFFFF',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderTopWidth: 1,
        borderColor: '#E5ECE9',
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, 10),
        paddingHorizontal: 10,
        flexDirection: 'row',
        alignItems: 'center',
        shadowColor: '#070E1A',
        shadowOpacity: 0.09,
        shadowRadius: 20,
        shadowOffset: { width: 0, height: -6 },
        elevation: 14,
      }}
    >
      {leftTabs.map((t, idx) => renderSlot(t, `left-${idx}-${t.key}`))}

      <View style={{ width: 76, alignItems: 'center', justifyContent: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={orbLabel}
          onPress={() => {
            tap();
            onPressOrb();
          }}
          style={({ pressed }) => ({
            marginTop: -22,
            width: 68,
            height: 68,
            borderRadius: 34,
            backgroundColor: 'rgba(27, 163, 126, 0.15)',
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ scale: pressed ? 0.95 : 1 }],
          })}
        >
          <LinearGradient
            colors={['#1DA882', '#0E6954']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              borderWidth: 1.5,
              borderColor: '#D7B158',
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#0E6954',
              shadowOpacity: 0.36,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            }}
          >
            <Icon name={orbIcon} size={24} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>
      </View>

      {rightTabs.map((t, idx) => renderSlot(t, `right-${idx}-${t.key}`))}
    </View>
  );
}

/** 7. Right-mockup frosted emerald-mist detail header with circular Back button, verified pill, and circular action button. */
export function SirenDetailHeader({
  title,
  verifiedLabel = 'Protected',
  onBack,
  rightIcon = 'note',
  rightLabel = 'Action',
  onPressRight,
}: {
  title: string;
  verifiedLabel?: string;
  onBack: () => void;
  rightIcon?: IconName;
  rightLabel?: string;
  onPressRight?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={['#DCEEE8', '#ECF4F1', '#F1EFE9']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        paddingTop: insets.top + 10,
        paddingBottom: 54,
        paddingHorizontal: 18,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={10}
          onPress={() => {
            tap();
            onBack();
          }}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: pressed ? '#F2F6F4' : '#FFFFFF',
            borderWidth: 1,
            borderColor: '#E5ECE9',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#070E1A',
            shadowOpacity: 0.07,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 3 },
            elevation: 2,
          })}
        >
          <Icon name="back" size={20} color="#070E1A" />
        </Pressable>

        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <Text numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 15.5, color: '#070E1A' }}>
            {title}
          </Text>
          {verifiedLabel ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#FFFFFF',
                borderRadius: 999,
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderWidth: 1,
                borderColor: '#E2ECE8',
              }}
            >
              <Icon name="checkCircle" size={12} color="#0E6954" />
              <Text style={{ fontFamily: font.semibold, fontSize: 11, color: '#0E6954' }}>{verifiedLabel}</Text>
            </View>
          ) : null}
        </View>

        {onPressRight ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={rightLabel}
            hitSlop={10}
            onPress={() => {
              tap();
              onPressRight();
            }}
            style={({ pressed }) => ({
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: pressed ? '#F2F6F4' : '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E5ECE9',
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#070E1A',
              shadowOpacity: 0.07,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 3 },
              elevation: 2,
            })}
          >
            <Icon name={rightIcon} size={19} color="#0E6954" />
          </Pressable>
        ) : (
          <View style={{ width: 40, height: 40 }} />
        )}
      </View>
    </LinearGradient>
  );
}

/** 8. Right-mockup 32px top-rounded white sheet with overlapping centered 74px medallion, 3 pill tags, and 2-tab pill switcher. */
export function SirenMedallionSheet<T extends string>({
  medallionIcon = 'shield',
  medallionText,
  medallionTone = '#0E6954',
  title,
  subtitle,
  tags = [],
  tabs,
  activeTab,
  onTabChange,
  children,
}: {
  medallionIcon?: IconName;
  medallionText?: string;
  medallionTone?: string;
  title: string;
  subtitle: string;
  tags?: readonly string[];
  tabs?: readonly { value: T; label: string; icon?: IconName }[];
  activeTab?: T;
  onTabChange?: (tab: T) => void;
  children?: ReactNode;
}) {
  const shownTags = tags.filter(Boolean).slice(0, 3);
  return (
    <View
      style={{
        backgroundColor: '#FFFFFF',
        borderTopLeftRadius: 32,
        borderTopRightRadius: 32,
        marginTop: -24,
        paddingHorizontal: 20,
        paddingBottom: 28,
        borderTopWidth: 1,
        borderColor: '#EBF0EE',
        shadowColor: '#070E1A',
        shadowOpacity: 0.06,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: -4 },
        elevation: 4,
      }}
    >
      <View
        style={{
          marginTop: -37,
          alignSelf: 'center',
          width: 74,
          height: 74,
          borderRadius: 37,
          backgroundColor: '#FFFFFF',
          borderWidth: 2,
          borderColor: '#D7B158',
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: '#070E1A',
          shadowOpacity: 0.1,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 5,
        }}
      >
        <View
          style={{
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: `${medallionTone}16`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {medallionText ? (
            <Text style={{ fontFamily: font.heavy, fontSize: 19, color: medallionTone }}>{initials(medallionText)}</Text>
          ) : (
            <Icon name={medallionIcon} size={27} color={medallionTone} />
          )}
        </View>
      </View>

      <Text
        numberOfLines={2}
        style={{
          fontFamily: font.heavy,
          fontSize: 21,
          lineHeight: 27,
          color: '#070E1A',
          textAlign: 'center',
          marginTop: 12,
        }}
      >
        {title}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          fontFamily: font.medium,
          fontSize: 15,
          lineHeight: 21,
          color: '#5A6676',
          textAlign: 'center',
          marginTop: 4,
        }}
      >
        {subtitle}
      </Text>

      {shownTags.length > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 8,
            marginTop: 14,
          }}
        >
          {shownTags.map((tag, idx) => (
            <View
              key={`${tag}-${idx}`}
              style={{
                backgroundColor: idx === 0 ? '#E8F4F0' : '#F2F6F4',
                borderRadius: 999,
                paddingHorizontal: 13,
                paddingVertical: 6,
                borderWidth: 1,
                borderColor: idx === 0 ? '#CBE6DD' : '#E5ECE9',
              }}
            >
              <Text
                style={{
                  fontFamily: font.semibold,
                  fontSize: 12.5,
                  color: idx === 0 ? '#0E6954' : '#334155',
                }}
              >
                {tag}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {tabs && activeTab && onTabChange ? (
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: '#EEF3F1',
            borderRadius: 999,
            padding: 4,
            gap: 4,
            marginTop: 18,
          }}
        >
          {tabs.map((tb) => {
            const on = tb.value === activeTab;
            return (
              <Pressable
                key={tb.value}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tap();
                  onTabChange(tb.value);
                }}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  paddingVertical: 11,
                  borderRadius: 999,
                  backgroundColor: on ? '#FFFFFF' : 'transparent',
                  ...(on
                    ? {
                        shadowColor: '#070E1A',
                        shadowOpacity: 0.07,
                        shadowRadius: 8,
                        shadowOffset: { width: 0, height: 2 },
                        elevation: 2,
                      }
                    : null),
                }}
              >
                {tb.icon ? <Icon name={tb.icon} size={15} color={on ? '#0E6954' : '#64748B'} /> : null}
                <Text style={{ fontFamily: font.bold, fontSize: 13.5, color: on ? '#070E1A' : '#64748B' }}>
                  {tb.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {children ? <View style={{ marginTop: 18, gap: 16 }}>{children}</View> : null}
    </View>
  );
}

/** 9. Right-mockup 3-column key-attribute strip card (#F7FAF8, borderRadius 20). */
export function SirenAttributeStrip({
  items,
}: {
  items: readonly { icon: IconName; tone?: string; value: string; label: string }[];
}) {
  return (
    <View
      style={{
        backgroundColor: '#F7FAF8',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: '#E6ECE9',
        paddingVertical: 14,
        paddingHorizontal: 8,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      {items.slice(0, 3).map((it, idx) => {
        const tone = it.tone ?? '#0E6954';
        return (
          <View
            key={`${it.label}-${idx}`}
            style={{
              flex: 1,
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 6,
              borderLeftWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
              borderLeftColor: '#DCE5E1',
            }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: `${tone}18`,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name={it.icon} size={16} color={tone} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: font.bold,
                fontSize: 13,
                color: '#070E1A',
                fontVariant: ['tabular-nums'],
                textAlign: 'center',
              }}
            >
              {it.value}
            </Text>
            <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 11.5, color: '#64748B' }}>
              {it.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** 10. Right-mockup 2-column side-by-side Bento metric cards. */
export function SirenBentoPair({
  items,
}: {
  items: readonly [
    { icon: IconName; tone?: string; label: string; value: string; subvalue?: string },
    { icon: IconName; tone?: string; label: string; value: string; subvalue?: string },
  ];
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      {items.map((it, idx) => {
        const tone = it.tone ?? '#0E6954';
        return (
          <View
            key={`${it.label}-${idx}`}
            style={{
              flex: 1,
              borderRadius: 20,
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E6ECE9',
              padding: 15,
              gap: 6,
              shadowColor: '#070E1A',
              shadowOpacity: 0.04,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 3 },
              elevation: 2,
            }}
          >
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                backgroundColor: `${tone}16`,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name={it.icon} size={17} color={tone} />
            </View>
            <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 12, color: '#64748B', marginTop: 2 }}>
              {it.label}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: font.bold,
                fontSize: 15.5,
                color: '#070E1A',
                fontVariant: ['tabular-nums'],
              }}
            >
              {it.value}
            </Text>
            {it.subvalue ? (
              <Text numberOfLines={1} style={{ fontFamily: font.medium, fontSize: 11.5, color: '#0E6954' }}>
                {it.subvalue}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** 11. Right-mockup bottom emerald gradient capsule CTA bar with white pill button and cascading › › › › › chevrons. */
export function SirenActionCapsule({
  label,
  icon = 'call',
  loading = false,
  disabled = false,
  onPress,
  style,
}: {
  label: string;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const opacities = [0.3, 0.48, 0.66, 0.84, 1.0] as const;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        {
          borderRadius: 999,
          opacity: disabled ? 0.5 : pressed ? 0.9 : 1,
          shadowColor: '#0E6954',
          shadowOpacity: 0.32,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
          elevation: 6,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={['#1BA37E', '#0E6954']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.8 }}
        style={{
          height: 60,
          borderRadius: 999,
          padding: 6,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View
          style={{
            height: 48,
            borderRadius: 999,
            backgroundColor: '#FFFFFF',
            paddingHorizontal: 20,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            shadowColor: '#070E1A',
            shadowOpacity: 0.08,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 2 },
            elevation: 2,
          }}
        >
          {loading ? <ActivityIndicator size="small" color="#0E6954" /> : <Icon name={icon} size={17} color="#0E6954" />}
          <Text numberOfLines={1} style={{ fontFamily: font.bold, fontSize: 15, color: '#070E1A' }}>
            {label}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingRight: 16 }}>
          {opacities.map((op, i) => (
            <Text
              key={i}
              style={{
                fontFamily: font.heavy,
                fontSize: 18,
                lineHeight: 20,
                color: '#FFFFFF',
                opacity: op,
              }}
            >
              ›
            </Text>
          ))}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  digitTile: {
    minWidth: 28,
    height: 34,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E3ECE8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitText: {
    fontFamily: font.heavy,
    fontSize: 14,
    color: '#070E1A',
    fontVariant: ['tabular-nums'],
  },
});
