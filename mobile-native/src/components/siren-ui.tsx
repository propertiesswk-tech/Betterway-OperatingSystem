import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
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

import { fontFor, space } from '@/lib/theme';
import { Icon, type IconName } from './icon';
import { Avatar, tap } from './ui';

// ---------------------------------------------------------------------------
// Pure-RN Geometric Micro-Glyphs (zero unverified AndroidSymbol names)
// ---------------------------------------------------------------------------

function FilterSlidersGlyph({ color = '#0E6954' }: { color?: string }) {
  return (
    <View style={{ width: 18, height: 14, justifyContent: 'space-between', paddingVertical: 1 }}>
      <View style={{ height: 2, backgroundColor: color, borderRadius: 1, justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            left: 3,
            width: 5,
            height: 5,
            borderRadius: 2.5,
            backgroundColor: color,
          }}
        />
      </View>
      <View style={{ height: 2, backgroundColor: color, borderRadius: 1, justifyContent: 'center' }}>
        <View
          style={{
            position: 'absolute',
            right: 3,
            width: 5,
            height: 5,
            borderRadius: 2.5,
            backgroundColor: color,
          }}
        />
      </View>
    </View>
  );
}

function BookmarkRibbonGlyph({ color = '#D7B158', active = true }: { color?: string; active?: boolean }) {
  const fill = active ? color : '#94A3B8';
  return (
    <View style={{ width: 12, height: 15, alignItems: 'center' }}>
      <View
        style={{
          width: 11,
          height: 11,
          backgroundColor: fill,
          borderTopLeftRadius: 2.5,
          borderTopRightRadius: 2.5,
        }}
      />
      <View style={{ flexDirection: 'row', width: 11, justifyContent: 'space-between', marginTop: -1 }}>
        <View
          style={{
            width: 0,
            height: 0,
            borderTopWidth: 5,
            borderTopColor: fill,
            borderRightWidth: 5.5,
            borderRightColor: 'transparent',
          }}
        />
        <View
          style={{
            width: 0,
            height: 0,
            borderTopWidth: 5,
            borderTopColor: fill,
            borderLeftWidth: 5.5,
            borderLeftColor: 'transparent',
          }}
        />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Live Dubai GST Countdown Helper (CBUAE 12:15 Fixing / 18:00 Daily Desk Close)
// ---------------------------------------------------------------------------

export interface SirenCountdownDigits {
  hours: string;
  minTens: string;
  minOnes: string;
  milestoneLabel: string;
}

export function computeDubaiMilestoneCountdown(nowMs = Date.now()): SirenCountdownDigits {
  // Dubai is UTC+4 year-round (no DST)
  const dubaiDate = new Date(nowMs + 4 * 3600_000);
  const h = dubaiDate.getUTCHours();
  const m = dubaiDate.getUTCMinutes();
  const currentMins = h * 60 + m;

  // Milestones in Dubai minutes from midnight:
  // 12:15 (735) CBUAE EIBOR fixing, 18:00 (1080) Daily Desk Close, next day 09:00 (1440 + 540 = 1980) Desk Open
  let targetMins = 735;
  let milestoneLabel = 'Until 12:15 GST CBUAE fixing';
  if (currentMins >= 735 && currentMins < 1080) {
    targetMins = 1080;
    milestoneLabel = 'Until 18:00 GST daily close';
  } else if (currentMins >= 1080) {
    targetMins = 1440 + 540;
    milestoneLabel = 'Until 09:00 GST morning desk';
  }

  const diff = Math.max(0, targetMins - currentMins);
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  const mm = String(mins).padStart(2, '0');
  return {
    hours: String(hrs).padStart(2, '0'),
    minTens: mm[0] ?? '0',
    minOnes: mm[1] ?? '0',
    milestoneLabel,
  };
}

// ---------------------------------------------------------------------------
// 1. SirenTopBar
// ---------------------------------------------------------------------------

export interface SirenTopBarProps {
  avatarName?: string;
  avatarInitials?: string;
  avatarUrl?: string | null;
  online?: boolean;
  onPressAvatar?: () => void;
  eyebrow?: string;
  locationLabel: string;
  /** Icon before the main line; null shows the line alone (e.g. a greeting). */
  locationIcon?: IconName | null;
  onPressLocation?: () => void;
  unreadCount?: number;
  onPressBell?: () => void;
}

export function SirenTopBar({
  avatarName,
  avatarInitials,
  avatarUrl,
  online,
  onPressAvatar,
  eyebrow = 'My Office ▾',
  locationLabel,
  locationIcon = 'pin',
  onPressLocation,
  unreadCount = 0,
  onPressBell,
}: SirenTopBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
      <Pressable
        onPress={() => {
          tap();
          if (onPressAvatar) onPressAvatar();
          else router.push('/profile');
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Open profile"
        style={({ pressed }) => [styles.avatarRing, pressed && { opacity: 0.85, transform: [{ scale: 0.96 }] }]}>
        <Avatar name={avatarName} initials={avatarInitials} url={avatarUrl} size={40} online={online} />
      </Pressable>

      <Pressable
        disabled={!onPressLocation}
        onPress={() => {
          if (!onPressLocation) return;
          tap();
          onPressLocation();
        }}
        accessibilityRole={onPressLocation ? 'button' : 'text'}
        style={({ pressed }) => [{ flex: 1, minWidth: 0 }, pressed && onPressLocation && { opacity: 0.78 }]}>
        <Text style={styles.topEyebrow} numberOfLines={1}>
          {eyebrow}
        </Text>
        <View style={styles.topLocationRow}>
          {locationIcon ? <Icon name={locationIcon} size={15} color="#0E6954" /> : null}
          <Text style={styles.topLocationText} numberOfLines={1}>
            {locationLabel}
          </Text>
        </View>
      </Pressable>

      <Pressable
        onPress={() => {
          tap();
          if (onPressBell) onPressBell();
          else router.push('/notifications');
        }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Notifications, ${unreadCount} unread`}
        style={({ pressed }) => [styles.bellCircle, pressed && { opacity: 0.85, transform: [{ scale: 0.95 }] }]}>
        <Icon name="bell" size={20} color={unreadCount > 0 ? '#070E1A' : '#334155'} />
        {unreadCount > 0 ? (
          <View style={styles.bellBadge}>
            <Text style={styles.bellBadgeText}>{unreadCount > 99 ? '99+' : String(unreadCount)}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// 2. SirenReminderHero
// ---------------------------------------------------------------------------

export interface SirenReminderHeroProps {
  icon?: IconName;
  title: string;
  subtitle?: string;
  onPressReminder?: () => void;
  countdown?: { hours: string; minTens: string; minOnes: string };
  searchPlaceholder?: string;
  onPressSearch?: () => void;
  searchValue?: string;
  onChangeSearch?: (value: string) => void;
  onPressFilter?: () => void;
  filterIcon?: IconName;
  filterAccessibilityLabel?: string;
}

export function SirenReminderHero({
  icon = 'clock',
  title,
  subtitle,
  onPressReminder,
  countdown,
  searchPlaceholder = 'Search clients, cases, BW-REF...',
  onPressSearch,
  searchValue,
  onChangeSearch,
  onPressFilter,
  filterIcon,
  filterAccessibilityLabel = 'Quick tools and filters',
}: SirenReminderHeroProps) {
  const [liveClock, setLiveClock] = useState<SirenCountdownDigits>(() => computeDubaiMilestoneCountdown());

  useEffect(() => {
    if (countdown) return;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        setLiveClock(computeDubaiMilestoneCountdown());
      }
    }, 30_000);
    return () => clearInterval(id);
  }, [countdown]);

  const digits = countdown ?? liveClock;
  const resolvedSubtitle = subtitle ?? liveClock.milestoneLabel;

  return (
    <LinearGradient
      colors={['#DFEFEA', '#EDF5F2', '#F7F6F1']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.heroShell}>
      <Pressable
        disabled={!onPressReminder}
        onPress={() => {
          if (!onPressReminder) return;
          tap();
          onPressReminder();
        }}
        style={({ pressed }) => [styles.heroUpperRow, pressed && onPressReminder && { opacity: 0.85 }]}>
        <View style={styles.heroIconCircle}>
          <Icon name={icon} size={20} color="#0E6954" />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.heroTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.heroSubtitle} numberOfLines={2}>
            {resolvedSubtitle}
          </Text>
        </View>

        <View style={styles.clockRow} accessibilityLabel={`Timer ${digits.hours}:${digits.minTens}${digits.minOnes}`}>
          <View style={[styles.clockTile, digits.hours.length > 1 && { width: 32 }]}>
            <Text style={styles.clockDigit}>{digits.hours}</Text>
          </View>
          <Text style={styles.clockColon}>:</Text>
          <View style={styles.clockTile}>
            <Text style={styles.clockDigit}>{digits.minTens}</Text>
          </View>
          <View style={styles.clockTile}>
            <Text style={styles.clockDigit}>{digits.minOnes}</Text>
          </View>
        </View>
      </Pressable>

      <View style={styles.searchPill}>
        <Icon name="search" size={18} color="#47534F" />
        {onChangeSearch ? (
          <TextInput
            value={searchValue ?? ''}
            onChangeText={onChangeSearch}
            placeholder={searchPlaceholder}
            placeholderTextColor="#7A8682"
            accessibilityLabel={searchPlaceholder}
            style={styles.searchInput}
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
        ) : (
          <Pressable
            onPress={() => {
              tap();
              if (onPressSearch) onPressSearch();
              else router.push('/search');
            }}
            accessibilityRole="search"
            accessibilityLabel={searchPlaceholder}
            style={{ flex: 1, height: '100%', justifyContent: 'center' }}>
            <Text style={styles.searchPlaceholder} numberOfLines={1}>
              {searchValue || searchPlaceholder}
            </Text>
          </Pressable>
        )}

        <Pressable
          onPress={() => {
            tap();
            if (onPressFilter) onPressFilter();
            else router.push('/utilities');
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={filterAccessibilityLabel}
          style={({ pressed }) => [styles.filterTile, pressed && { opacity: 0.82, transform: [{ scale: 0.95 }] }]}>
          {filterIcon ? <Icon name={filterIcon} size={17} color="#0E6954" /> : <FilterSlidersGlyph color="#0E6954" />}
        </Pressable>
      </View>
    </LinearGradient>
  );
}

// ---------------------------------------------------------------------------
// 3. SirenFilterPills
// ---------------------------------------------------------------------------

export interface SirenFilterPillItem {
  key: string;
  label: string;
  count?: number;
}

export function SirenFilterPills({
  items,
  selectedKey,
  onSelect,
  contentContainerStyle,
}: {
  items: readonly SirenFilterPillItem[];
  selectedKey: string;
  onSelect: (key: string) => void;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.pillsRow, contentContainerStyle]}>
      {items.map((item) => {
        const active = item.key === selectedKey;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tap();
              onSelect(item.key);
            }}
            style={({ pressed }) => [pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] }]}>
            {active ? (
              <LinearGradient
                colors={['#1BA37E', '#0E6954']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.pillActive}>
                <Text style={styles.pillTextActive} numberOfLines={1}>
                  {item.label}
                </Text>
                {item.count !== undefined ? (
                  <View style={styles.pillCountActive}>
                    <Text style={styles.pillCountTextActive}>{item.count}</Text>
                  </View>
                ) : null}
              </LinearGradient>
            ) : (
              <View style={styles.pillInactive}>
                <Text style={styles.pillTextInactive} numberOfLines={1}>
                  {item.label}
                </Text>
                {item.count !== undefined ? (
                  <View style={styles.pillCountInactive}>
                    <Text style={styles.pillCountTextInactive}>{item.count}</Text>
                  </View>
                ) : null}
              </View>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// 4. SirenFeaturedCard
// ---------------------------------------------------------------------------

export interface SirenAvatarPeer {
  id?: string;
  name?: string;
  initials?: string;
  avatarUrl?: string | null;
}

export interface SirenFeaturedCardProps {
  featured?: boolean;
  fullWidth?: boolean;
  icon?: IconName;
  orgName: string;
  verifiedLabel?: string;
  headline: string;
  metricSubtitle: string;
  avatars?: readonly SirenAvatarPeer[];
  extraAvatarCount?: number;
  ctaLabel?: string;
  bookmarked?: boolean;
  onPress: () => void;
}

export function SirenFeaturedCard({
  featured = false,
  fullWidth = false,
  icon = 'bank',
  orgName,
  verifiedLabel = 'Verified',
  headline,
  metricSubtitle,
  avatars = [],
  extraAvatarCount,
  ctaLabel = 'Open',
  bookmarked = true,
  onPress,
}: SirenFeaturedCardProps) {
  const shownAvatars = avatars.slice(0, 3);
  const overflow = extraAvatarCount ?? Math.max(0, avatars.length - 3);

  const inner = (
    <>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.medallion42, { backgroundColor: featured ? '#FFFFFF' : '#E6F3EF' }]}>
          <Icon name={icon} size={20} color="#0E6954" />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.featuredOrg, { color: featured ? '#FFFFFF' : '#070E1A' }]} numberOfLines={1}>
            {orgName}
          </Text>
          <View style={styles.verifiedRow}>
            <Text style={[styles.verifiedSub, { color: featured ? '#CBECE2' : '#5F6B66' }]} numberOfLines={1}>
              {verifiedLabel}
            </Text>
            <Icon name="checkCircle" size={13} color={featured ? '#D7B158' : '#0E6954'} />
          </View>
        </View>

        <View
          style={[
            styles.bookmarkCircle,
            { backgroundColor: featured ? 'rgba(255,255,255,0.16)' : '#F4F7F5' },
          ]}>
          <BookmarkRibbonGlyph color="#D7B158" active={bookmarked} />
        </View>
      </View>

      <View style={{ marginTop: 16, gap: 4 }}>
        <Text
          style={[styles.featuredHeadline, { color: featured ? '#FFFFFF' : '#070E1A' }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}>
          {headline}
        </Text>
        <Text
          style={[styles.featuredMetric, { color: featured ? '#D6EFE7' : '#47534F' }]}
          numberOfLines={2}>
          {metricSubtitle}
        </Text>
      </View>

      <View style={styles.featuredFooter}>
        <View style={styles.avatarStack}>
          {shownAvatars.map((peer, idx) => (
            <View
              key={peer.id ?? `${peer.name ?? 'p'}-${idx}`}
              style={[
                styles.stackedAvatarWrap,
                {
                  marginLeft: idx === 0 ? 0 : -8,
                  borderColor: featured ? '#0E6954' : '#FFFFFF',
                },
              ]}>
              <Avatar name={peer.name} initials={peer.initials} url={peer.avatarUrl} size={26} />
            </View>
          ))}
          {overflow > 0 ? (
            <View
              style={[
                styles.avatarOverflowPill,
                {
                  marginLeft: shownAvatars.length > 0 ? -6 : 0,
                  backgroundColor: featured ? 'rgba(255,255,255,0.22)' : '#E8F3EF',
                  borderColor: featured ? '#0E6954' : '#FFFFFF',
                },
              ]}>
              <Text style={[styles.avatarOverflowText, { color: featured ? '#FFFFFF' : '#0E6954' }]}>
                +{overflow}
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.openCtaPill,
            featured
              ? { backgroundColor: 'rgba(255,255,255,0.18)', borderColor: 'rgba(255,255,255,0.28)' }
              : { backgroundColor: '#EDF6F3', borderColor: '#D6EAE3' },
          ]}>
          <Text style={[styles.openCtaText, { color: featured ? '#FFFFFF' : '#0E6954' }]}>
            {ctaLabel} ↗
          </Text>
        </View>
      </View>
    </>
  );

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        fullWidth ? { width: '100%' } : { width: 276 },
        pressed && { opacity: 0.9, transform: [{ scale: 0.985 }] },
      ]}>
      {featured ? (
        <LinearGradient
          colors={['#1CA580', '#0E6954', '#094A3B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.featuredGradientCard}>
          {inner}
        </LinearGradient>
      ) : (
        <View style={styles.featuredWhiteCard}>{inner}</View>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// 5. SirenActivityCard
// ---------------------------------------------------------------------------

export interface SirenActivityCardProps {
  icon?: IconName;
  accentColor?: string;
  eyebrow: string;
  verified?: boolean;
  headline: string;
  subtitle: string;
  tags?: readonly string[];
  bookmarked?: boolean;
  rightLabel?: string;
  onPress?: () => void;
}

export function SirenActivityCard({
  icon = 'pipeline',
  accentColor = '#0E6954',
  eyebrow,
  verified = true,
  headline,
  subtitle,
  tags = [],
  bookmarked = false,
  rightLabel,
  onPress,
}: SirenActivityCardProps) {
  const pillTags = tags.filter(Boolean).slice(0, 3);
  const content = (
    <View style={styles.activityCard}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.squircle42, { backgroundColor: `${accentColor}16` }]}>
          <Icon name={icon} size={20} color={accentColor} />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.verifiedRow}>
            <Text style={styles.activityEyebrow} numberOfLines={1}>
              {eyebrow}
            </Text>
            {verified ? <Icon name="checkCircle" size={13} color="#0E6954" /> : null}
          </View>
          {rightLabel ? (
            <Text style={styles.activityTimestamp} numberOfLines={1}>
              {rightLabel}
            </Text>
          ) : null}
        </View>

        <View style={[styles.bookmarkCircle, { backgroundColor: '#F5F8F6' }]}>
          <BookmarkRibbonGlyph color="#D7B158" active={bookmarked} />
        </View>
      </View>

      <View style={{ marginTop: 12, gap: 3 }}>
        <Text style={styles.activityHeadline} numberOfLines={1}>
          {headline}
        </Text>
        <Text style={styles.activitySubtitle} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>

      {pillTags.length > 0 ? (
        <View style={styles.activityTagsRow}>
          {pillTags.map((tag, idx) => (
            <View key={`${tag}-${idx}`} style={styles.softMetaPill}>
              <Text style={styles.softMetaPillText} numberOfLines={1}>
                {tag}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [pressed && { opacity: 0.88, transform: [{ scale: 0.988 }] }]}>
      {content}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// 6. SirenFloatingDock (5-Slot Curved Dock + Raised Glowing Center Action Orb)
// ---------------------------------------------------------------------------

export interface SirenDockItem {
  key: string;
  label: string;
  icon: IconName;
  badge?: number;
}

export interface SirenFloatingDockProps {
  leftTabs: readonly SirenDockItem[];
  rightTabs: readonly SirenDockItem[];
  activeKey: string;
  onSelectTab: (key: string) => void;
  orbIcon?: IconName;
  orbLabel?: string;
  onPressOrb: () => void;
}

export function SirenFloatingDock({
  leftTabs,
  rightTabs,
  activeKey,
  onSelectTab,
  orbIcon = 'qr',
  orbLabel = 'Open Quick Scanner and Tools',
  onPressOrb,
}: SirenFloatingDockProps) {
  const insets = useSafeAreaInsets();

  const renderSlot = (tab: SirenDockItem) => {
    const active = activeKey === tab.key;
    const badge = tab.badge ?? 0;
    return (
      <Pressable
        key={tab.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={badge > 0 ? `${tab.label}, ${badge} pending` : tab.label}
        onPress={() => {
          tap();
          onSelectTab(tab.key);
        }}
        style={styles.dockSlot}>
        <View style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={tab.icon} size={22} color={active ? '#0E6954' : '#71807B'} />
          {badge > 0 ? (
            <View style={styles.dockBadge}>
              <Text style={styles.dockBadgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.dockLabel,
            {
              color: active ? '#0E6954' : '#71807B',
              fontFamily: fontFor(active ? 700 : 500),
            },
          ]}>
          {tab.label}
        </Text>
        {active ? <View style={styles.dockActiveDot} /> : <View style={{ height: 4 }} />}
      </Pressable>
    );
  };

  return (
    <View style={[styles.dockBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {leftTabs.map(renderSlot)}

      <View style={styles.orbSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={orbLabel}
          onPress={() => {
            tap();
            onPressOrb();
          }}
          style={({ pressed }) => [styles.orbHalo, pressed && { transform: [{ scale: 0.94 }] }]}>
          <LinearGradient
            colors={['#1DA882', '#0E6954']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.orbCore}>
            <Icon name={orbIcon} size={25} color="#FFFFFF" />
          </LinearGradient>
        </Pressable>
      </View>

      {rightTabs.map(renderSlot)}
    </View>
  );
}

// ---------------------------------------------------------------------------
// 7. SirenDetailHeader (Right-Mockup Frosted Top Backdrop)
// ---------------------------------------------------------------------------

export interface SirenDetailHeaderProps {
  title: string;
  verified?: boolean;
  onBack?: () => void;
  rightIcon?: IconName;
  bookmarked?: boolean;
  onPressRight?: () => void;
  rightAccessibilityLabel?: string;
}

export function SirenDetailHeader({
  title,
  verified = true,
  onBack,
  rightIcon,
  bookmarked = true,
  onPressRight,
  rightAccessibilityLabel = 'Quick action',
}: SirenDetailHeaderProps) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={['#DCEEE8', '#ECF4F1', '#F1EFE9']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.detailHeaderBackdrop, { paddingTop: insets.top + 10 }]}>
      <View style={styles.detailHeaderRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={() => {
            tap();
            if (onBack) onBack();
            else if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
          style={({ pressed }) => [styles.detailCircleBtn, pressed && { opacity: 0.82, transform: [{ scale: 0.95 }] }]}>
          <Icon name="back" size={19} color="#070E1A" />
        </Pressable>

        <View style={styles.detailHeaderTitleWrap}>
          <Text style={styles.detailHeaderTitle} numberOfLines={1}>
            {title}
          </Text>
          {verified ? <Icon name="checkCircle" size={15} color="#0E6954" /> : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={rightAccessibilityLabel}
          disabled={!onPressRight}
          hitSlop={8}
          onPress={() => {
            if (!onPressRight) return;
            tap();
            onPressRight();
          }}
          style={({ pressed }) => [
            styles.detailCircleBtn,
            pressed && onPressRight && { opacity: 0.82, transform: [{ scale: 0.95 }] },
          ]}>
          {rightIcon ? (
            <Icon name={rightIcon} size={18} color="#0E6954" />
          ) : (
            <BookmarkRibbonGlyph color="#D7B158" active={bookmarked} />
          )}
        </Pressable>
      </View>
    </LinearGradient>
  );
}

// ---------------------------------------------------------------------------
// 8. SirenMedallionSheet (Right-Mockup 32px Top-Rounded White Sheet)
// ---------------------------------------------------------------------------

export interface SirenSheetTab {
  key: string;
  label: string;
  icon?: IconName;
}

export interface SirenMedallionSheetProps {
  medallion?: ReactNode;
  icon?: IconName;
  iconColor?: string;
  title: string;
  subtitle?: string;
  tags?: readonly string[];
  tabs?: readonly [SirenSheetTab, SirenSheetTab];
  activeTab?: string;
  onChangeTab?: (key: string) => void;
  children?: ReactNode;
}

export function SirenMedallionSheet({
  medallion,
  icon = 'bank',
  iconColor = '#0E6954',
  title,
  subtitle,
  tags = [],
  tabs,
  activeTab,
  onChangeTab,
  children,
}: SirenMedallionSheetProps) {
  const pillTags = tags.filter(Boolean).slice(0, 3);
  return (
    <View style={styles.medallionSheet}>
      <View style={styles.medallionOuter}>
        {medallion ?? (
          <View style={[styles.medallionInnerIcon, { backgroundColor: `${iconColor}16` }]}>
            <Icon name={icon} size={28} color={iconColor} />
          </View>
        )}
      </View>

      <Text style={styles.sheetTitle} numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.sheetSubtitle} numberOfLines={2}>
          {subtitle}
        </Text>
      ) : null}

      {pillTags.length > 0 ? (
        <View style={styles.sheetTagsRow}>
          {pillTags.map((tag, idx) => (
            <View key={`${tag}-${idx}`} style={styles.softMetaPill}>
              <Text style={styles.softMetaPillText} numberOfLines={1}>
                {tag}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {tabs && activeTab && onChangeTab ? (
        <View accessibilityRole="tablist" style={styles.sheetSegmentTrack}>
          {tabs.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  tap();
                  onChangeTab(tab.key);
                }}
                style={[styles.sheetSegmentBtn, active && styles.sheetSegmentBtnActive]}>
                {tab.icon ? (
                  <Icon name={tab.icon} size={15} color={active ? '#0E6954' : '#64748B'} />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.sheetSegmentText,
                    {
                      color: active ? '#070E1A' : '#64748B',
                      fontFamily: fontFor(active ? 700 : 600),
                    },
                  ]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={{ marginTop: 18, gap: 14 }}>{children}</View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// 9. SirenAttributeStrip (3-Column Key-Attribute Strip Card)
// ---------------------------------------------------------------------------

export interface SirenAttributeItem {
  icon: IconName;
  iconColor?: string;
  value: string;
  label: string;
  valueTone?: 'default' | 'danger' | 'success';
}

export function SirenAttributeStrip({ items }: { items: readonly SirenAttributeItem[] }) {
  return (
    <View style={styles.attributeStrip}>
      {items.slice(0, 3).map((item, idx) => {
        const tint = item.iconColor ?? '#0E6954';
        const valueColor =
          item.valueTone === 'danger' ? '#B91C1C' : item.valueTone === 'success' ? '#0E6954' : '#070E1A';
        return (
          <View key={`${item.label}-${idx}`} style={styles.attributeColWrap}>
            {idx > 0 ? <View style={styles.attributeDivider} /> : null}
            <View style={styles.attributeCol}>
              <View style={[styles.attributeIconCircle, { backgroundColor: `${tint}16` }]}>
                <Icon name={item.icon} size={16} color={tint} />
              </View>
              <Text
                style={[styles.attributeValue, { color: valueColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.76}>
                {item.value}
              </Text>
              <Text style={styles.attributeLabel} numberOfLines={1}>
                {item.label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// 10. SirenBentoPair (2-Column Side-by-Side Bento Metric Cards)
// ---------------------------------------------------------------------------

export interface SirenBentoTile {
  icon: IconName;
  iconColor?: string;
  label: string;
  value: string;
  hint?: string;
  onPress?: () => void;
}

export function SirenBentoPair({ left, right }: { left: SirenBentoTile; right: SirenBentoTile }) {
  const renderTile = (tile: SirenBentoTile) => {
    const tint = tile.iconColor ?? '#0E6954';
    const body = (
      <View style={styles.bentoCard}>
        <View style={[styles.bentoIconWrap, { backgroundColor: `${tint}15` }]}>
          <Icon name={tile.icon} size={17} color={tint} />
        </View>
        <Text style={styles.bentoLabel} numberOfLines={1}>
          {tile.label}
        </Text>
        <Text style={styles.bentoValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
          {tile.value}
        </Text>
        {tile.hint ? (
          <Text style={styles.bentoHint} numberOfLines={1}>
            {tile.hint}
          </Text>
        ) : null}
      </View>
    );
    if (!tile.onPress) return <View style={{ flex: 1 }}>{body}</View>;
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          tap();
          tile.onPress?.();
        }}
        style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.86, transform: [{ scale: 0.98 }] }]}>
        {body}
      </Pressable>
    );
  };

  return (
    <View style={styles.bentoRow}>
      {renderTile(left)}
      {renderTile(right)}
    </View>
  );
}

// ---------------------------------------------------------------------------
// 11. SirenActionCapsule (Bottom Emerald Gradient Capsule CTA Bar)
// ---------------------------------------------------------------------------

export interface SirenActionCapsuleProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
}

const CHEVRON_OPACITIES = [0.3, 0.46, 0.64, 0.82, 1.0] as const;

export function SirenActionCapsule({
  label,
  onPress,
  icon,
  loading = false,
  disabled = false,
}: SirenActionCapsuleProps) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        { opacity: off ? 0.58 : pressed ? 0.9 : 1 },
        pressed && !off && { transform: [{ scale: 0.988 }] },
      ]}>
      <LinearGradient
        colors={['#1BA37E', '#0E6954']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.capsuleOuter}>
        <View style={styles.capsuleWhitePill}>
          {loading ? (
            <ActivityIndicator color="#070E1A" size="small" />
          ) : (
            <>
              {icon ? <Icon name={icon} size={17} color="#070E1A" /> : null}
              <Text
                style={styles.capsulePillText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}>
                {label}
              </Text>
            </>
          )}
        </View>

        <View style={styles.capsuleChevrons} pointerEvents="none">
          {CHEVRON_OPACITIES.map((op, idx) => (
            <Text key={idx} style={[styles.capsuleChevronChar, { opacity: op }]}>
              ›
            </Text>
          ))}
        </View>
      </LinearGradient>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.xl,
    paddingBottom: 12,
    gap: 12,
  },
  avatarRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    padding: 1.5,
    borderWidth: 1.5,
    borderColor: '#1BA37E',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E6954',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  topEyebrow: {
    fontFamily: fontFor(600),
    fontSize: 12,
    lineHeight: 16,
    color: '#5F6B66',
  },
  topLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  topLocationText: {
    fontFamily: fontFor(700),
    fontSize: 14.5,
    lineHeight: 19,
    color: '#070E1A',
    flexShrink: 1,
  },
  bellCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EAE7',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 19,
    height: 19,
    borderRadius: 9.5,
    paddingHorizontal: 4,
    backgroundColor: '#E11D48',
    borderWidth: 2,
    borderColor: '#F1EFE9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    color: '#FFFFFF',
    fontFamily: fontFor(800),
    fontSize: 9.5,
    lineHeight: 11,
  },
  heroShell: {
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    padding: 16,
    shadowColor: '#0E6954',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  heroUpperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  heroTitle: {
    fontFamily: fontFor(700),
    fontSize: 15,
    lineHeight: 20,
    color: '#070E1A',
  },
  heroSubtitle: {
    fontFamily: fontFor(500),
    fontSize: 12.5,
    lineHeight: 17,
    color: '#47534F',
    marginTop: 1,
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  clockTile: {
    width: 28,
    height: 34,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2ECE8',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  clockDigit: {
    fontFamily: fontFor(800),
    fontSize: 14,
    color: '#070E1A',
    fontVariant: ['tabular-nums'],
  },
  clockColon: {
    fontFamily: fontFor(800),
    fontSize: 15,
    color: '#0E6954',
    marginHorizontal: 1,
  },
  searchPill: {
    marginTop: 14,
    height: 52,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    paddingLeft: 14,
    paddingRight: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#EDF2EF',
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: fontFor(500),
    fontSize: 14.5,
    color: '#070E1A',
  },
  searchPlaceholder: {
    fontFamily: fontFor(500),
    fontSize: 14.5,
    color: '#6E7A75',
  },
  filterTile: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: '#E3F2EE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 4,
  },
  pillActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 999,
    shadowColor: '#0E6954',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  pillTextActive: {
    fontFamily: fontFor(700),
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  pillCountActive: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  pillCountTextActive: {
    fontFamily: fontFor(700),
    fontSize: 11.5,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  pillInactive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E3E8E5',
  },
  pillTextInactive: {
    fontFamily: fontFor(600),
    fontSize: 13.5,
    color: '#334155',
  },
  pillCountInactive: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: '#EFF4F2',
  },
  pillCountTextInactive: {
    fontFamily: fontFor(700),
    fontSize: 11.5,
    color: '#47534F',
    fontVariant: ['tabular-nums'],
  },
  featuredGradientCard: {
    borderRadius: 26,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    shadowColor: '#094A3B',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  featuredWhiteCard: {
    borderRadius: 26,
    padding: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6EBE8',
    shadowColor: '#070E1A',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  medallion42: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squircle42: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredOrg: {
    fontFamily: fontFor(700),
    fontSize: 14,
    lineHeight: 18,
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  verifiedSub: {
    fontFamily: fontFor(500),
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },
  bookmarkCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredHeadline: {
    fontFamily: fontFor(800),
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  featuredMetric: {
    fontFamily: fontFor(500),
    fontSize: 12.5,
    lineHeight: 17,
  },
  featuredFooter: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  avatarStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stackedAvatarWrap: {
    borderRadius: 15,
    borderWidth: 2,
    overflow: 'hidden',
  },
  avatarOverflowPill: {
    height: 28,
    minWidth: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarOverflowText: {
    fontFamily: fontFor(700),
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  openCtaPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  openCtaText: {
    fontFamily: fontFor(700),
    fontSize: 12.5,
  },
  activityCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E6EBE8',
    shadowColor: '#070E1A',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },
  activityEyebrow: {
    fontFamily: fontFor(700),
    fontSize: 13,
    color: '#47534F',
    flexShrink: 1,
  },
  activityTimestamp: {
    fontFamily: fontFor(500),
    fontSize: 11.5,
    color: '#7A8682',
    marginTop: 1,
  },
  activityHeadline: {
    fontFamily: fontFor(700),
    fontSize: 17,
    lineHeight: 22,
    color: '#070E1A',
    letterSpacing: -0.2,
  },
  activitySubtitle: {
    fontFamily: fontFor(500),
    fontSize: 13.5,
    lineHeight: 19,
    color: '#47534F',
    fontVariant: ['tabular-nums'],
  },
  activityTagsRow: {
    marginTop: 13,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  softMetaPill: {
    backgroundColor: '#F2F6F4',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#E3ECE8',
    maxWidth: '100%',
  },
  softMetaPillText: {
    fontFamily: fontFor(600),
    fontSize: 12,
    color: '#234239',
  },
  dockBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderColor: '#E7ECE9',
    shadowColor: '#070E1A',
    shadowOpacity: 0.09,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -6 },
    elevation: 16,
  },
  dockSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  dockLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  dockActiveDot: {
    width: 5,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#0E6954',
  },
  dockBadge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    paddingHorizontal: 4,
    backgroundColor: '#E11D48',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockBadgeText: {
    color: '#FFFFFF',
    fontFamily: fontFor(800),
    fontSize: 9.5,
    lineHeight: 11,
    fontVariant: ['tabular-nums'],
  },
  orbSlot: {
    width: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHalo: {
    marginTop: -24,
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(27, 163, 126, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E6954',
    shadowOpacity: 0.34,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  orbCore: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: '#D7B158',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailHeaderBackdrop: {
    paddingHorizontal: space.xl,
    paddingBottom: 52,
  },
  detailHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EAE7',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  detailHeaderTitleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  detailHeaderTitle: {
    fontFamily: fontFor(700),
    fontSize: 15.5,
    color: '#070E1A',
    flexShrink: 1,
  },
  medallionSheet: {
    marginTop: -26,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 24,
    borderWidth: 1,
    borderColor: '#E7ECE9',
    shadowColor: '#070E1A',
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
    elevation: 4,
  },
  medallionOuter: {
    alignSelf: 'center',
    marginTop: -37,
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#070E1A',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  medallionInnerIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTitle: {
    marginTop: 12,
    fontFamily: fontFor(800),
    fontSize: 21,
    lineHeight: 27,
    color: '#070E1A',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  sheetSubtitle: {
    marginTop: 4,
    fontFamily: fontFor(500),
    fontSize: 14.5,
    lineHeight: 20,
    color: '#47534F',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  sheetTagsRow: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 7,
  },
  sheetSegmentTrack: {
    marginTop: 16,
    flexDirection: 'row',
    backgroundColor: '#EEF3F1',
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  sheetSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 999,
    paddingHorizontal: 10,
  },
  sheetSegmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#070E1A',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  sheetSegmentText: {
    fontSize: 13.5,
  },
  attributeStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#F7FAF8',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  attributeColWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  attributeDivider: {
    width: 1,
    alignSelf: 'stretch',
    backgroundColor: '#E3EAE6',
  },
  attributeCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  attributeIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  attributeValue: {
    fontFamily: fontFor(800),
    fontSize: 14.5,
    lineHeight: 19,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  attributeLabel: {
    fontFamily: fontFor(500),
    fontSize: 11.5,
    lineHeight: 15,
    color: '#5F6B66',
    textAlign: 'center',
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 12,
  },
  bentoCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6ECE9',
    padding: 15,
    gap: 4,
    shadowColor: '#070E1A',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  bentoIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  bentoLabel: {
    fontFamily: fontFor(500),
    fontSize: 12,
    color: '#5F6B66',
  },
  bentoValue: {
    fontFamily: fontFor(800),
    fontSize: 16,
    lineHeight: 21,
    color: '#070E1A',
    fontVariant: ['tabular-nums'],
  },
  bentoHint: {
    fontFamily: fontFor(500),
    fontSize: 11.5,
    color: '#7A8682',
  },
  capsuleOuter: {
    height: 60,
    borderRadius: 999,
    padding: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0E6954',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  capsuleWhitePill: {
    height: 48,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 168,
    shadowColor: '#070E1A',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  capsulePillText: {
    fontFamily: fontFor(800),
    fontSize: 14.5,
    color: '#070E1A',
    flexShrink: 1,
  },
  capsuleChevrons: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 16,
    paddingLeft: 8,
    gap: 3,
  },
  capsuleChevronChar: {
    fontFamily: fontFor(800),
    fontSize: 22,
    lineHeight: 24,
    color: '#FFFFFF',
  },
});
