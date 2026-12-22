import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Alert, Linking, Platform, RefreshControl, ScrollView, View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBanner,
  Field,
  ProgressBar,
  Row,
  SectionHeader,
  Segmented,
  Txt,
  success,
} from '@/components/ui';
import { api, getAuthToken, nativeClientHeaders } from '@/lib/api';
import { getActiveApiBaseUrl } from '@/lib/config';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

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
  mediaName: string | null;
  dueDate: string | null;
  priority: string;
  status: string;
  createdByName: string;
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
  mediaName: string | null;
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

export default function SocialMediaScreen() {
  const t = useTheme();
  const overview = useApi<SocialOverview>('/api/v1/social-media/overview', { areas: ['social'] });
  const [tab, setTab] = useState<'posts' | 'submit' | 'send'>('posts');
  const [busy, setBusy] = useState(false);

  // Proof selection for marking posted
  const [selectedProof, setSelectedProof] = useState<{ campaignId: number; platform: SocialPlatform } | null>(null);
  const [postUrl, setPostUrl] = useState('');

  // Staff submission state
  const [subTitle, setSubTitle] = useState('');
  const [subType, setSubType] = useState<string>('video');
  const [subPlatforms, setSubPlatforms] = useState<SocialPlatform[]>(['instagram', 'linkedin', 'tiktok']);
  const [subCaption, setSubCaption] = useState('');
  const [subMediaUrl, setSubMediaUrl] = useState('');
  const [subMediaName, setSubMediaName] = useState('');
  const [subMediaMime, setSubMediaMime] = useState('');
  const [subMediaBytes, setSubMediaBytes] = useState(0);
  const [uploading, setUploading] = useState(false);

  // Marketing quick-send state
  const [campTitle, setCampTitle] = useState('');
  const [campCaption, setCampCaption] = useState('');
  const [campHashtags, setCampHashtags] = useState('#BetterwayMortgages #UAEMortgage #DubaiProperty');
  const [campPlatforms, setCampPlatforms] = useState<SocialPlatform[]>(PLATFORMS.map((p) => p.id));

  const data = overview.data;
  const activeCampaigns = (data?.campaigns ?? []).filter((c) => c.status === 'active');

  const togglePlat = (list: SocialPlatform[], setList: (next: SocialPlatform[]) => void, p: SocialPlatform) => {
    setList(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);
  };

  const copyCaption = async (camp: SocialCampaign) => {
    const text = [camp.caption, camp.hashtags].filter(Boolean).join('\n\n') || camp.title;
    await Clipboard.setStringAsync(text);
    success();
    Alert.alert('Copied', 'Caption and hashtags copied to your clipboard.');
  };

  const markPosted = async (campaignId: number, platform: SocialPlatform, status: 'posted' | 'pending') => {
    setBusy(true);
    try {
      await api(`/api/v1/social-media/campaigns/${campaignId}/mark-posted`, {
        method: 'POST',
        body: {
          platform,
          status,
          post_url: status === 'posted' ? postUrl.trim() : '',
        },
      });
      success();
      setSelectedProof(null);
      setPostUrl('');
      await overview.refresh();
    } catch (err) {
      Alert.alert('Update failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const pickAndUploadMedia = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['video/*', 'image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setUploading(true);
      const form = new FormData();
      if (Platform.OS === 'web' && asset.file) {
        form.append('file', asset.file, asset.name);
      } else {
        form.append('file', {
          uri: asset.uri,
          name: asset.name || 'social-upload.mp4',
          type: asset.mimeType || 'application/octet-stream',
        } as unknown as Blob);
      }
      const token = getAuthToken();
      const res = await fetch(`${getActiveApiBaseUrl()}/api/v1/social-media/upload`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          ...nativeClientHeaders(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: form,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        name?: string;
        mime?: string;
        sizeBytes?: number;
        error?: string;
      };
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'Upload failed');
      }
      setSubMediaUrl(json.url);
      setSubMediaName(json.name || asset.name || 'Media file');
      setSubMediaMime(json.mime || asset.mimeType || '');
      setSubMediaBytes(json.sizeBytes || asset.size || 0);
      success();
      Alert.alert('Uploaded', `${json.name || asset.name} attached to your submission.`);
    } catch (err) {
      Alert.alert('Upload error', (err as Error).message || 'Could not upload media.');
    } finally {
      setUploading(false);
    }
  };

  const submitContent = async () => {
    if (!subTitle.trim()) {
      Alert.alert('Title required', 'Enter a short title for your video, reel, or post idea.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/v1/social-media/submissions', {
        method: 'POST',
        body: {
          title: subTitle.trim(),
          content_type: subType,
          target_platforms: subPlatforms.length ? subPlatforms : PLATFORMS.map((p) => p.id),
          caption_idea: subCaption.trim(),
          media_url: subMediaUrl.trim() || undefined,
          media_name: subMediaName || undefined,
          media_mime: subMediaMime || undefined,
          media_size_bytes: subMediaBytes || 0,
        },
      });
      success();
      setSubTitle('');
      setSubCaption('');
      setSubMediaUrl('');
      setSubMediaName('');
      setSubMediaMime('');
      setSubMediaBytes(0);
      Alert.alert('Submitted', 'Sent to Betterway Marketing for review.');
      await overview.refresh();
    } catch (err) {
      Alert.alert('Submit failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const publishQuickCampaign = async () => {
    if (!campTitle.trim()) {
      Alert.alert('Title required', 'Enter a campaign title to distribute.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/v1/social-media/campaigns', {
        method: 'POST',
        body: {
          title: campTitle.trim(),
          caption: campCaption.trim(),
          hashtags: campHashtags.trim(),
          platforms: campPlatforms.length ? campPlatforms : PLATFORMS.map((p) => p.id),
        },
      });
      success();
      setCampTitle('');
      setCampCaption('');
      Alert.alert('Campaign Published', 'All active Betterway staff have been notified.');
      setTab('posts');
      await overview.refresh();
    } catch (err) {
      Alert.alert('Publish failed', (err as Error).message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const tabOptions: { value: 'posts' | 'submit' | 'send'; label: string }[] = [
    { value: 'posts', label: 'Posts' },
    { value: 'submit', label: 'Submit Video' },
    ...(data?.canManage ? [{ value: 'send' as const, label: 'Quick-Send' }] : []),
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.bg }}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 100, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={overview.refreshing} onRefresh={() => void overview.refresh()} tintColor={t.primary} />}
    >
      {overview.error ? <ErrorBanner message={overview.error.message} onRetry={() => void overview.refresh()} /> : null}

      <Card style={{ gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="h2">My Social Progress</Txt>
          <Badge label={`${data?.summary.myCompletionPct ?? 100}%`} tone="success" />
        </Row>
        <ProgressBar value={(data?.summary.myCompletionPct ?? 100) / 100} />
        <Txt variant="caption" tone="muted">
          {data?.summary.myPostedCount ?? 0} posted · {data?.summary.myPendingPosts ?? 0} pending across {data?.summary.activeCampaigns ?? 0} active campaigns
        </Txt>
      </Card>

      <Segmented value={tab} options={tabOptions} onChange={setTab} />

      {tab === 'posts' ? (
        activeCampaigns.length === 0 ? (
          <EmptyState
            icon="globe"
            title="No active campaigns yet"
            body="Official Betterway multi-platform post packs from Marketing will appear here."
          />
        ) : (
          <View style={{ gap: space.lg }}>
            {activeCampaigns.map((camp) => {
              const myDone = camp.platforms.filter((p) => camp.myPosts[p]?.status === 'posted').length;
              return (
                <Card key={camp.id} style={{ gap: space.md }}>
                  <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="h2">{camp.title}</Txt>
                      <Txt variant="caption" tone="muted">
                        {myDone}/{camp.platforms.length} posted · Team {camp.completionPct}%
                      </Txt>
                    </View>
                    <Badge label={camp.priority.toUpperCase()} tone={camp.priority === 'urgent' ? 'danger' : 'gold'} />
                  </Row>

                  {camp.caption ? <Txt>{camp.caption}</Txt> : null}
                  {camp.hashtags ? <Txt variant="caption" tone="primary">{camp.hashtags}</Txt> : null}

                  <Row style={{ flexWrap: 'wrap' }}>
                    <Button title="Copy Caption" kind="secondary" icon="copy" small onPress={() => void copyCaption(camp)} />
                    {camp.mediaUrl ? (
                      <Button
                        title="Open Media"
                        kind="ghost"
                        icon="download"
                        small
                        onPress={() => {
                          const abs = camp.mediaUrl!.startsWith('http')
                            ? camp.mediaUrl!
                            : `${getActiveApiBaseUrl()}${camp.mediaUrl}`;
                          void Linking.openURL(abs);
                        }}
                      />
                    ) : null}
                  </Row>

                  <Txt variant="label" tone="muted">Tap platform to mark Posted ✓</Txt>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {camp.platforms.map((plat) => {
                      const posted = camp.myPosts[plat]?.status === 'posted';
                      return (
                        <Chip
                          key={plat}
                          label={`${platformShort(plat)} ${posted ? '✓' : ''}`}
                          selected={posted}
                          onPress={() => {
                            setSelectedProof({ campaignId: camp.id, platform: plat });
                            setPostUrl(camp.myPosts[plat]?.postUrl ?? '');
                          }}
                        />
                      );
                    })}
                  </View>

                  {selectedProof && selectedProof.campaignId === camp.id ? (
                    <View style={{ gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: t.border }}>
                      <Txt variant="bodyStrong">Confirm {platformLabel(selectedProof.platform)} Post</Txt>
                      <Field
                        label="Optional Live Post URL"
                        value={postUrl}
                        onChangeText={setPostUrl}
                        placeholder="https://instagram.com/p/..."
                        autoCapitalize="none"
                        keyboardType="url"
                      />
                      <Row style={{ flexWrap: 'wrap' }}>
                        <Button
                          title="Mark Posted ✓"
                          icon="check"
                          small
                          loading={busy}
                          onPress={() => void markPosted(camp.id, selectedProof.platform, 'posted')}
                        />
                        {camp.myPosts[selectedProof.platform]?.status === 'posted' ? (
                          <Button
                            title="Undo"
                            kind="secondary"
                            small
                            loading={busy}
                            onPress={() => void markPosted(camp.id, selectedProof.platform, 'pending')}
                          />
                        ) : null}
                        <Button title="Cancel" kind="ghost" small onPress={() => setSelectedProof(null)} />
                      </Row>
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        )
      ) : null}

      {tab === 'submit' ? (
        <View style={{ gap: space.lg }}>
          <Card style={{ gap: space.md }}>
            <Txt variant="h2">Submit Video, Reel or Idea</Txt>
            <Field label="Title *" value={subTitle} onChangeText={setSubTitle} placeholder="e.g. Dubai Mortgage Rate Tip Reel" />

            <View style={{ gap: 6 }}>
              <Txt variant="field">Content Type</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {CONTENT_TYPES.map((ct) => (
                  <Chip key={ct} label={ct.toUpperCase()} selected={subType === ct} onPress={() => setSubType(ct)} />
                ))}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Txt variant="field">Target Platforms</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {PLATFORMS.map((p) => (
                  <Chip
                    key={p.id}
                    label={p.short}
                    selected={subPlatforms.includes(p.id)}
                    onPress={() => togglePlat(subPlatforms, setSubPlatforms, p.id)}
                  />
                ))}
              </View>
            </View>

            <Field
              label="Caption Idea / Notes"
              value={subCaption}
              onChangeText={setSubCaption}
              placeholder="Write hook, caption copy, or talking points..."
              multiline
            />

            <Row style={{ flexWrap: 'wrap' }}>
              <Button
                title={subMediaName ? `Attached: ${subMediaName}` : 'Upload Video / Photo'}
                kind="secondary"
                icon="paperclip"
                small
                loading={uploading}
                onPress={() => void pickAndUploadMedia()}
              />
            </Row>

            <Field
              label="Or Paste Media / Video URL"
              value={subMediaUrl}
              onChangeText={setSubMediaUrl}
              placeholder="https://..."
              autoCapitalize="none"
            />

            <Button title="Submit to Marketing" icon="send" loading={busy} onPress={() => void submitContent()} />
          </Card>

          <SectionHeader title="My Submissions" />
          {(data?.submissions ?? []).length === 0 ? (
            <EmptyState icon="video" title="No submissions yet" body="Your uploaded videos, reels and ideas will appear here." />
          ) : (
            <View style={{ gap: space.md }}>
              {(data?.submissions ?? []).map((s) => (
                <Card key={s.id} style={{ gap: 6 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>{s.title}</Txt>
                    <Badge
                      label={s.status.replace('_', ' ')}
                      tone={s.status === 'published' ? 'success' : s.status === 'revision_requested' ? 'danger' : 'gold'}
                    />
                  </Row>
                  <Txt variant="caption" tone="muted">
                    {s.contentType.toUpperCase()} · {s.targetPlatforms.map(platformShort).join(' / ')}
                  </Txt>
                  {s.reviewerNotes ? (
                    <Txt variant="caption" tone="primary">Marketing Note: {s.reviewerNotes}</Txt>
                  ) : null}
                </Card>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {tab === 'send' && data?.canManage ? (
        <Card style={{ gap: space.md }}>
          <Txt variant="h2">Marketing Quick-Send</Txt>
          <Txt variant="caption" tone="muted">Publish a multi-platform campaign and notify every active Betterway staff member.</Txt>
          <Field label="Campaign Title *" value={campTitle} onChangeText={setCampTitle} placeholder="e.g. Weekend Fixed Rate Spotlight" />
          <Field label="Caption" value={campCaption} onChangeText={setCampCaption} placeholder="Ready-to-post caption..." multiline />
          <Field label="Hashtags" value={campHashtags} onChangeText={setCampHashtags} />
          <View style={{ gap: 6 }}>
            <Txt variant="field">Target Platforms</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {PLATFORMS.map((p) => (
                <Chip
                  key={p.id}
                  label={p.short}
                  selected={campPlatforms.includes(p.id)}
                  onPress={() => togglePlat(campPlatforms, setCampPlatforms, p.id)}
                />
              ))}
            </View>
          </View>
          <Button title="Publish & Notify Staff" kind="gold" icon="send" loading={busy} onPress={() => void publishQuickCampaign()} />
        </Card>
      ) : null}
    </ScrollView>
  );
}
