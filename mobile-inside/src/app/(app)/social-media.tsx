import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Button, Card, Empty, Field, Header, Pill, Screen, SectionTitle, Segmented, Txt, tap } from '@/components/ui';
import { apiGet, apiPost } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { Brand, font, radius, space, useTheme } from '@/lib/theme';

type SocialPlatform =
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube_shorts'
  | 'facebook'
  | 'x'
  | 'whatsapp_status';

interface PlatformItem {
  id: SocialPlatform;
  short: string;
  label: string;
}

const PLATFORMS: PlatformItem[] = [
  { id: 'instagram', short: 'IG', label: 'Instagram' },
  { id: 'linkedin', short: 'LI', label: 'LinkedIn' },
  { id: 'tiktok', short: 'TT', label: 'TikTok' },
  { id: 'youtube_shorts', short: 'YT', label: 'YouTube' },
  { id: 'facebook', short: 'FB', label: 'Facebook' },
  { id: 'x', short: 'X', label: 'X' },
  { id: 'whatsapp_status', short: 'WA', label: 'WhatsApp' },
];

const CONTENT_TYPES = ['video', 'reel', 'photo', 'testimonial', 'script'] as const;

interface PostState {
  status: 'pending' | 'posted';
  postUrl: string | null;
  notes: string;
}

interface SocialCampaign {
  id: number;
  title: string;
  caption: string;
  hashtags: string;
  platforms: SocialPlatform[];
  mediaUrl: string | null;
  dueDate: string | null;
  priority: string;
  status: string;
  completionPct: number;
  myPosts: Record<string, PostState>;
}

interface SocialSubmission {
  id: number;
  userName: string;
  title: string;
  contentType: string;
  targetPlatforms: SocialPlatform[];
  captionIdea: string;
  mediaUrl: string | null;
  status: string;
  reviewerNotes: string;
}

interface SocialOverview {
  ok: boolean;
  canManage: boolean;
  summary: {
    activeCampaigns: number;
    myPostedCount: number;
    myRequiredSlots: number;
    myPendingPosts: number;
    myCompletionPct: number;
  };
  campaigns: SocialCampaign[];
  submissions: SocialSubmission[];
}

function platformShort(id: string): string {
  return PLATFORMS.find((p) => p.id === id)?.short ?? id.toUpperCase().slice(0, 2);
}

function platformLabel(id: string): string {
  return PLATFORMS.find((p) => p.id === id)?.label ?? id;
}

export default function InsideSocialMediaScreen() {
  const t = useTheme();
  const [data, setData] = useState<SocialOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'posts' | 'submit' | 'send'>('posts');
  const [busy, setBusy] = useState(false);

  const [selectedProof, setSelectedProof] = useState<{ campaignId: number; platform: SocialPlatform } | null>(null);
  const [postUrl, setPostUrl] = useState('');

  // Staff submission state
  const [subTitle, setSubTitle] = useState('');
  const [subType, setSubType] = useState<string>('video');
  const [subPlatforms, setSubPlatforms] = useState<SocialPlatform[]>(['instagram', 'linkedin', 'tiktok']);
  const [subCaption, setSubCaption] = useState('');
  const [subMediaUrl, setSubMediaUrl] = useState('');

  // Marketing quick-send state
  const [campTitle, setCampTitle] = useState('');
  const [campCaption, setCampCaption] = useState('');
  const [campHashtags, setCampHashtags] = useState('#BetterwayMortgages #UAEMortgage #DubaiProperty');
  const [campPlatforms, setCampPlatforms] = useState<SocialPlatform[]>(PLATFORMS.map((p) => p.id));

  const fetchOverview = useCallback(async () => {
    try {
      const res = await apiGet<SocialOverview>('/api/v1/social-media/overview');
      setData(res);
      setError(null);
    } catch (err) {
      setError((err as Error).message || 'Unable to load Social Media Hub');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void apiGet<SocialOverview>('/api/v1/social-media/overview')
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError((err as Error).message || 'Unable to load Social Media Hub');
      });
    return () => {
      active = false;
    };
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    void fetchOverview();
  };

  const togglePlat = (list: SocialPlatform[], setList: (next: SocialPlatform[]) => void, p: SocialPlatform) => {
    setList(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);
  };

  const copyCaption = async (camp: SocialCampaign) => {
    const text = [camp.caption, camp.hashtags].filter(Boolean).join('\n\n') || camp.title;
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'Caption and hashtags copied to clipboard.');
  };

  const markPosted = async (campaignId: number, platform: SocialPlatform, status: 'posted' | 'pending') => {
    setBusy(true);
    try {
      await apiPost(`/api/v1/social-media/campaigns/${campaignId}/mark-posted`, {
        platform,
        status,
        post_url: status === 'posted' ? postUrl.trim() : '',
      });
      setSelectedProof(null);
      setPostUrl('');
      await fetchOverview();
    } catch (err) {
      Alert.alert('Update failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submitContent = async () => {
    if (!subTitle.trim()) {
      Alert.alert('Title required', 'Enter a title for your content or video submission.');
      return;
    }
    setBusy(true);
    try {
      await apiPost('/api/v1/social-media/submissions', {
        title: subTitle.trim(),
        content_type: subType,
        target_platforms: subPlatforms.length ? subPlatforms : PLATFORMS.map((p) => p.id),
        caption_idea: subCaption.trim(),
        media_url: subMediaUrl.trim() || undefined,
      });
      setSubTitle('');
      setSubCaption('');
      setSubMediaUrl('');
      Alert.alert('Submitted', 'Your content has been sent to Betterway Marketing.');
      await fetchOverview();
    } catch (err) {
      Alert.alert('Submit failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const publishQuickCampaign = async () => {
    if (!campTitle.trim()) {
      Alert.alert('Title required', 'Enter a campaign title.');
      return;
    }
    setBusy(true);
    try {
      await apiPost('/api/v1/social-media/campaigns', {
        title: campTitle.trim(),
        caption: campCaption.trim(),
        hashtags: campHashtags.trim(),
        platforms: campPlatforms.length ? campPlatforms : PLATFORMS.map((p) => p.id),
      });
      setCampTitle('');
      setCampCaption('');
      Alert.alert('Campaign Published', 'All active staff have been notified.');
      setTab('posts');
      await fetchOverview();
    } catch (err) {
      Alert.alert('Publish failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const activeCampaigns = (data?.campaigns ?? []).filter((c) => c.status === 'active');

  const tabOptions: { value: 'posts' | 'submit' | 'send'; label: string }[] = [
    { value: 'posts', label: 'Posts' },
    { value: 'submit', label: 'Submit Video' },
    ...(data?.canManage ? [{ value: 'send' as const, label: 'Quick-Send' }] : []),
  ];

  const renderChip = (label: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: radius.pill,
        backgroundColor: on ? t.brand : t.surfaceAlt,
        borderWidth: 1,
        borderColor: on ? t.brand : t.border,
      }}
    >
      <Text style={{ fontFamily: font.semibold, fontSize: 13, color: on ? '#fff' : t.text }}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <Header title="Social Media Hub" subtitle="Multi-platform posts & video desk" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, paddingBottom: 64, gap: space.lg }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.brand} />}
      >
        {error ? (
          <Card style={{ borderColor: t.danger }}>
            <Txt color={t.danger}>{error}</Txt>
          </Card>
        ) : null}

        <Card style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt variant="heading">My Social Progress</Txt>
            <Pill label={`${data?.summary.myCompletionPct ?? 100}%`} tone={t.brand} />
          </View>
          <Txt variant="small">
            {data?.summary.myPostedCount ?? 0} posted · {data?.summary.myPendingPosts ?? 0} pending across {data?.summary.activeCampaigns ?? 0} active campaigns
          </Txt>
        </Card>

        <Segmented value={tab} options={tabOptions} onChange={setTab} />

        {tab === 'posts' ? (
          activeCampaigns.length === 0 ? (
            <Empty icon="globe" title="No active campaigns yet" body="Official Betterway social media post packs will appear here." />
          ) : (
            <View style={{ gap: space.lg }}>
              {activeCampaigns.map((camp) => (
                <Card key={camp.id} style={{ gap: space.md }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="heading">{camp.title}</Txt>
                      <Txt variant="small">Team completion {camp.completionPct}%</Txt>
                    </View>
                    <Pill label={camp.priority.toUpperCase()} tone={camp.priority === 'urgent' ? t.danger : Brand.gold} />
                  </View>

                  {camp.caption ? <Txt>{camp.caption}</Txt> : null}
                  {camp.hashtags ? <Txt variant="small" color={t.brand}>{camp.hashtags}</Txt> : null}

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button label="Copy Caption" icon="copy" tone="secondary" onPress={() => void copyCaption(camp)} />
                    {camp.mediaUrl ? (
                      <Button
                        label="Open Media"
                        icon="download"
                        tone="secondary"
                        onPress={() => {
                          const abs = camp.mediaUrl!.startsWith('http')
                            ? camp.mediaUrl!
                            : `${getActiveApiBaseUrl()}${camp.mediaUrl}`;
                          void Linking.openURL(abs);
                        }}
                      />
                    ) : null}
                  </View>

                  <Txt variant="caption">Tap platform to mark Posted ✓</Txt>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {camp.platforms.map((plat) => {
                      const posted = camp.myPosts[plat]?.status === 'posted';
                      return renderChip(`${platformShort(plat)} ${posted ? '✓' : ''}`, posted, () => {
                        setSelectedProof({ campaignId: camp.id, platform: plat });
                        setPostUrl(camp.myPosts[plat]?.postUrl ?? '');
                      });
                    })}
                  </View>

                  {selectedProof && selectedProof.campaignId === camp.id ? (
                    <View style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: t.border }}>
                      <Txt variant="label">Confirm {platformLabel(selectedProof.platform)} Post</Txt>
                      <Field
                        label="Optional Post URL"
                        value={postUrl}
                        onChangeText={setPostUrl}
                        placeholder="https://instagram.com/p/..."
                        autoCapitalize="none"
                      />
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                        <Button
                          label="Mark Posted ✓"
                          icon="check"
                          loading={busy}
                          onPress={() => void markPosted(camp.id, selectedProof.platform, 'posted')}
                        />
                        {camp.myPosts[selectedProof.platform]?.status === 'posted' ? (
                          <Button
                            label="Undo"
                            tone="secondary"
                            loading={busy}
                            onPress={() => void markPosted(camp.id, selectedProof.platform, 'pending')}
                          />
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </Card>
              ))}
            </View>
          )
        ) : null}

        {tab === 'submit' ? (
          <View style={{ gap: space.lg }}>
            <Card style={{ gap: space.md }}>
              <Txt variant="heading">Submit Video, Reel or Idea</Txt>
              <Field label="Title *" value={subTitle} onChangeText={setSubTitle} placeholder="e.g. UAE Fixed Rate Reel" />

              <View style={{ gap: 6 }}>
                <Txt variant="small">Content Type</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {CONTENT_TYPES.map((ct) => renderChip(ct.toUpperCase(), subType === ct, () => setSubType(ct)))}
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Txt variant="small">Target Platforms</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {PLATFORMS.map((p) =>
                    renderChip(p.short, subPlatforms.includes(p.id), () => togglePlat(subPlatforms, setSubPlatforms, p.id)),
                  )}
                </View>
              </View>

              <Field
                label="Caption / Notes"
                value={subCaption}
                onChangeText={setSubCaption}
                placeholder="Share caption idea or talking points..."
                multiline
              />
              <Field
                label="Optional Media / Video URL"
                value={subMediaUrl}
                onChangeText={setSubMediaUrl}
                placeholder="https://..."
                autoCapitalize="none"
              />
              <Button label="Submit to Marketing" icon="send" loading={busy} onPress={() => void submitContent()} />
            </Card>

            <SectionTitle>My Submissions</SectionTitle>
            {(data?.submissions ?? []).length === 0 ? (
              <Empty icon="video" title="No submissions yet" body="Your submitted videos, reels and ideas will appear here." />
            ) : (
              <View style={{ gap: space.md }}>
                {(data?.submissions ?? []).map((s) => (
                  <Card key={s.id} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                      <Txt variant="label" style={{ flex: 1 }} numberOfLines={1}>{s.title}</Txt>
                      <Pill
                        label={s.status.replace('_', ' ')}
                        tone={s.status === 'published' ? t.success : s.status === 'revision_requested' ? t.danger : Brand.gold}
                      />
                    </View>
                    <Txt variant="small">
                      {s.contentType.toUpperCase()} · {s.targetPlatforms.map(platformShort).join(' / ')}
                    </Txt>
                    {s.reviewerNotes ? <Txt variant="small" color={t.brand}>Note: {s.reviewerNotes}</Txt> : null}
                  </Card>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {tab === 'send' && data?.canManage ? (
          <Card style={{ gap: space.md }}>
            <Txt variant="heading">Marketing Quick-Send</Txt>
            <Field label="Campaign Title *" value={campTitle} onChangeText={setCampTitle} placeholder="e.g. Q4 Fixed Rate Campaign" />
            <Field label="Caption" value={campCaption} onChangeText={setCampCaption} placeholder="Ready-to-post caption..." multiline />
            <Field label="Hashtags" value={campHashtags} onChangeText={setCampHashtags} />
            <View style={{ gap: 6 }}>
              <Txt variant="small">Target Platforms</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {PLATFORMS.map((p) =>
                  renderChip(p.short, campPlatforms.includes(p.id), () => togglePlat(campPlatforms, setCampPlatforms, p.id)),
                )}
              </View>
            </View>
            <Button label="Publish & Notify Staff" icon="send" loading={busy} onPress={() => void publishQuickCampaign()} />
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
