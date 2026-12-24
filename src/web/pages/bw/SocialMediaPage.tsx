import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Megaphone,
  Paperclip,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { api, apiDelete, apiGet, apiPatch, apiPost, UPLOAD_TIMEOUT_MS } from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  AnimatedTabRail,
  CorporateActionButton,
  SpotlightSurface,
} from '../../components/motion/CorporatePrimitives21';
import { MetricTile, StatusPill } from '../../components/os/UiKit';
import { EmptyState, PageHeader, SectionCard } from '../../ui/kit';
import { isLiveReload, useLiveReload } from '../../lib/live';
import { usePaged } from '../../components/paging';

type SocialPlatform =
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'youtube_shorts'
  | 'facebook'
  | 'x'
  | 'whatsapp_status';

interface PlatformMeta {
  id: SocialPlatform;
  label: string;
  short: string;
}

const PLATFORM_META: readonly PlatformMeta[] = [
  { id: 'instagram', label: 'Instagram', short: 'IG' },
  { id: 'linkedin', label: 'LinkedIn', short: 'LI' },
  { id: 'tiktok', label: 'TikTok', short: 'TT' },
  { id: 'youtube_shorts', label: 'YouTube Shorts', short: 'YT' },
  { id: 'facebook', label: 'Facebook', short: 'FB' },
  { id: 'x', label: 'X', short: 'X' },
  { id: 'whatsapp_status', label: 'WhatsApp Status', short: 'WA' },
] as const;

const CONTENT_TYPES = [
  { id: 'video', label: 'Video' },
  { id: 'reel', label: 'Reel / Short' },
  { id: 'photo', label: 'Photo / Graphic' },
  { id: 'testimonial', label: 'Client Testimonial' },
  { id: 'script', label: 'Script / Idea' },
] as const;

interface PostRecord {
  status: 'pending' | 'posted';
  postUrl: string | null;
  proofFileUrl: string | null;
  notes: string;
  postedAt: string | null;
}

interface SocialCampaign {
  id: number;
  title: string;
  caption: string;
  hashtags: string;
  platforms: SocialPlatform[];
  mediaUrl: string | null;
  mediaName: string | null;
  mediaMime: string | null;
  dueDate: string | null;
  priority: string;
  status: string;
  createdByName: string;
  createdAt: string;
  platformCounts: Record<string, number>;
  totalStaffCount: number;
  totalPostedSlots: number;
  expectedTotalSlots: number;
  completionPct: number;
  myPosts: Record<string, PostRecord>;
}

interface SocialSubmission {
  id: number;
  userId: number;
  userName: string;
  title: string;
  contentType: string;
  targetPlatforms: SocialPlatform[];
  captionIdea: string;
  mediaUrl: string | null;
  mediaName: string | null;
  mediaMime: string | null;
  mediaSizeBytes: number;
  status: string;
  reviewerNotes: string;
  reviewedAt: string | null;
  createdAt: string;
}

interface ComplianceRow {
  userId: number;
  userName: string;
  email: string;
  role: string;
  postedCount: number;
  requiredCount: number;
  pendingCount: number;
  completionPct: number;
  campaigns: Record<string, Record<string, { status: 'pending' | 'posted'; postUrl: string | null; postedAt: string | null }>>;
}

interface SocialOverview {
  ok: boolean;
  platforms: SocialPlatform[];
  canManage: boolean;
  summary: {
    activeCampaigns: number;
    myPostedCount: number;
    myRequiredSlots: number;
    myPendingPosts: number;
    myCompletionPct: number;
    pendingSubmissions: number;
  };
  campaigns: SocialCampaign[];
  submissions: SocialSubmission[];
  complianceMatrix: ComplianceRow[];
}

interface UploadedMedia {
  url: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

function platformLabel(id: string): string {
  return PLATFORM_META.find((p) => p.id === id)?.label || id;
}

function platformShort(id: string): string {
  return PLATFORM_META.find((p) => p.id === id)?.short || id.toUpperCase().slice(0, 2);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isVideoMime(mime?: string | null, url?: string | null): boolean {
  if (mime && mime.toLowerCase().startsWith('video/')) return true;
  return Boolean(url && /\.(mp4|mov|webm|m4v|mpeg)$/i.test(url));
}

function isImageMime(mime?: string | null, url?: string | null): boolean {
  if (mime && mime.toLowerCase().startsWith('image/')) return true;
  return Boolean(url && /\.(png|jpg|jpeg|webp|gif)$/i.test(url));
}

function submissionTone(status: string): 'emerald' | 'gold' | 'red' | 'blue' | 'slate' {
  if (status === 'published') return 'emerald';
  if (status === 'approved') return 'blue';
  if (status === 'revision_requested') return 'red';
  return 'gold';
}

function MediaPreview({ url, mime, name }: { url: string | null; mime: string | null; name: string | null }) {
  if (!url) return null;
  if (isVideoMime(mime, url)) {
    return (
      <div className="rounded-xl overflow-hidden border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-black">
        <video src={url} controls preload="metadata" className="w-full max-h-64 object-contain" />
      </div>
    );
  }
  if (isImageMime(mime, url)) {
    return (
      <div className="rounded-xl overflow-hidden border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)]">
        <img src={url} alt={name || 'Campaign Creative'} className="w-full max-h-64 object-cover" />
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-2 rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)] px-3 py-2 text-xs font-semibold text-[#0E6954] hover:underline"
    >
      <Paperclip className="w-3.5 h-3.5" />
      <span className="truncate max-w-[240px]">{name || 'Attached picture or video'}</span>
      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
    </a>
  );
}

export function SocialMediaPage() {
  const toast = useToast();
  const push = useCallback(
    (msg: string, kind: 'success' | 'error' = 'success') => {
      if (kind === 'error') toast.error(msg);
      else toast.success(msg);
    },
    [toast],
  );
  const [tab, setTab] = useState<'queue' | 'submit' | 'command'>('queue');
  const [overview, setOverview] = useState<SocialOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Proof drawer per campaign + platform
  const [activeProof, setActiveProof] = useState<{ campaignId: number; platform: SocialPlatform } | null>(null);
  const [proofUrl, setProofUrl] = useState('');
  const [proofNotes, setProofNotes] = useState('');

  // Staff content/video submission form
  const [subTitle, setSubTitle] = useState('');
  const [subType, setSubType] = useState<string>('video');
  const [subPlatforms, setSubPlatforms] = useState<SocialPlatform[]>(['instagram', 'linkedin', 'tiktok']);
  const [subCaption, setSubCaption] = useState('');
  const [subMedia, setSubMedia] = useState<UploadedMedia | null>(null);
  const [subUploading, setSubUploading] = useState(false);
  const subFileRef = useRef<HTMLInputElement>(null);

  // Marketing campaign creation form
  const [campTitle, setCampTitle] = useState('');
  const [campCaption, setCampCaption] = useState('');
  const [campHashtags, setCampHashtags] = useState('#BetterwayMortgages #DubaiMortgage #UAERealEstate');
  const [campPlatforms, setCampPlatforms] = useState<SocialPlatform[]>(PLATFORM_META.map((p) => p.id));
  const [campDueDate, setCampDueDate] = useState('');
  const [campPriority, setCampPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [campMedia, setCampMedia] = useState<UploadedMedia | null>(null);
  const [campUploading, setCampUploading] = useState(false);
  const campFileRef = useRef<HTMLInputElement>(null);

  // Compliance matrix filter & submission review feedback
  const [matrixCampaignId, setMatrixCampaignId] = useState<string>('all');
  const [reviewNotesMap, setReviewNotesMap] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    if (!isLiveReload()) setLoading(true);
    try {
      const res = await apiGet<SocialOverview>('/api/v1/social-media/overview');
      setOverview(res);
    } catch (err: any) {
      push(err?.message || 'Unable to load Social Media', 'error');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveReload(load, ['social']);

  const uploadFile = async (file: File): Promise<UploadedMedia> => {
    const form = new FormData();
    form.append('file', file, file.name);
    const res = await api<{ ok: boolean; url: string; name: string; mime: string; sizeBytes: number }>(
      '/api/v1/social-media/upload',
      { method: 'POST', body: form, timeoutMs: UPLOAD_TIMEOUT_MS },
    );
    return { url: res.url, name: res.name, mime: res.mime, sizeBytes: res.sizeBytes };
  };

  const handleCopyCaption = async (camp: SocialCampaign) => {
    const text = [camp.caption, camp.hashtags].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text || camp.title);
      push('Caption & hashtags copied to clipboard', 'success');
    } catch {
      push('Copy failed — please select and copy manually', 'error');
    }
  };

  const openProofBar = (camp: SocialCampaign, plat: SocialPlatform) => {
    if (activeProof?.campaignId === camp.id && activeProof.platform === plat) {
      setActiveProof(null);
      return;
    }
    const existing = camp.myPosts[plat];
    setActiveProof({ campaignId: camp.id, platform: plat });
    setProofUrl(existing?.postUrl || '');
    setProofNotes(existing?.notes || '');
  };

  const submitMarkPosted = async (campaignId: number, platform: SocialPlatform, status: 'posted' | 'pending') => {
    const key = `post:${campaignId}:${platform}`;
    setBusyKey(key);
    try {
      await apiPost(`/api/v1/social-media/campaigns/${campaignId}/mark-posted`, {
        platform,
        status,
        post_url: status === 'posted' ? proofUrl.trim() : '',
        notes: status === 'posted' ? proofNotes.trim() : '',
      });
      push(
        status === 'posted'
          ? `Marked posted on ${platformLabel(platform)}`
          : `Reset ${platformLabel(platform)} to pending`,
        'success',
      );
      setActiveProof(null);
      await load();
    } catch (err: any) {
      push(err?.message || 'Could not update post status', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubUploading(true);
    try {
      const uploaded = await uploadFile(file);
      setSubMedia(uploaded);
      push(`Uploaded ${uploaded.name} (${formatBytes(uploaded.sizeBytes)})`, 'success');
    } catch (err: any) {
      push(err?.message || 'Media upload failed', 'error');
    } finally {
      setSubUploading(false);
      e.target.value = '';
    }
  };

  const handleCampFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCampUploading(true);
    try {
      const uploaded = await uploadFile(file);
      setCampMedia(uploaded);
      push(`Uploaded campaign creative: ${uploaded.name}`, 'success');
    } catch (err: any) {
      push(err?.message || 'Creative upload failed', 'error');
    } finally {
      setCampUploading(false);
      e.target.value = '';
    }
  };

  const togglePlatform = (
    current: SocialPlatform[],
    setter: React.Dispatch<React.SetStateAction<SocialPlatform[]>>,
    plat: SocialPlatform,
  ) => {
    setter(current.includes(plat) ? current.filter((p) => p !== plat) : [...current, plat]);
  };

  const handleCreateSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTitle.trim()) {
      push('Please enter a title for your content submission', 'error');
      return;
    }
    setBusyKey('create-submission');
    try {
      await apiPost('/api/v1/social-media/submissions', {
        title: subTitle.trim(),
        content_type: subType,
        target_platforms: subPlatforms.length ? subPlatforms : PLATFORM_META.map((p) => p.id),
        caption_idea: subCaption.trim(),
        media_url: subMedia?.url || undefined,
        media_name: subMedia?.name || undefined,
        media_mime: subMedia?.mime || undefined,
        media_size_bytes: subMedia?.sizeBytes || 0,
      });
      push('Submitted to Marketing Desk for review', 'success');
      setSubTitle('');
      setSubCaption('');
      setSubMedia(null);
      await load();
    } catch (err: any) {
      push(err?.message || 'Could not submit content', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campTitle.trim()) {
      push('Campaign title is required', 'error');
      return;
    }
    if (!campPlatforms.length) {
      push('Select at least one social media platform', 'error');
      return;
    }
    setBusyKey('create-campaign');
    try {
      await apiPost('/api/v1/social-media/campaigns', {
        title: campTitle.trim(),
        caption: campCaption.trim(),
        hashtags: campHashtags.trim(),
        platforms: campPlatforms,
        media_url: campMedia?.url || undefined,
        media_name: campMedia?.name || undefined,
        media_mime: campMedia?.mime || undefined,
        due_date: campDueDate || undefined,
        priority: campPriority,
      });
      push('Campaign distributed to all active Betterway staff!', 'success');
      setCampTitle('');
      setCampCaption('');
      setCampDueDate('');
      setCampMedia(null);
      await load();
    } catch (err: any) {
      push(err?.message || 'Could not publish campaign', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleArchiveCampaign = async (id: number) => {
    setBusyKey(`archive:${id}`);
    try {
      await apiDelete(`/api/v1/social-media/campaigns/${id}`);
      push('Campaign archived', 'success');
      await load();
    } catch (err: any) {
      push(err?.message || 'Could not archive campaign', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewSubmission = async (
    subId: number,
    status: 'approved' | 'revision_requested' | 'published',
    promoteToCampaign = false,
  ) => {
    setBusyKey(`review:${subId}:${status}:${promoteToCampaign ? 'p' : 'n'}`);
    try {
      await apiPatch(`/api/v1/social-media/submissions/${subId}/review`, {
        status,
        reviewer_notes: (reviewNotesMap[subId] || '').trim(),
        promoteToCampaign,
      });
      push(
        promoteToCampaign
          ? 'Approved & promoted to live team-wide Social Campaign!'
          : `Submission marked ${status.replace('_', ' ')}`,
        'success',
      );
      await load();
    } catch (err: any) {
      push(err?.message || 'Could not review submission', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const tabs = useMemo(() => {
    const base: Array<{ id: 'queue' | 'submit' | 'command'; label: string; icon: React.ReactNode; count?: number; testId: string }> = [
      {
        id: 'queue',
        label: 'To post',
        icon: <Share2 className="w-3.5 h-3.5" />,
        count: overview?.summary.myPendingPosts ?? 0,
        testId: 'social-tab-queue',
      },
      {
        id: 'submit',
        label: 'Send a video',
        icon: <Film className="w-3.5 h-3.5" />,
        count: overview?.submissions.length ?? 0,
        testId: 'social-tab-submit',
      },
    ];
    if (overview?.canManage) {
      base.push({
        id: 'command',
        label: 'Posts & who has posted',
        icon: <Megaphone className="w-3.5 h-3.5" />,
        count: overview.summary.pendingSubmissions,
        testId: 'social-tab-command',
      });
    }
    return base;
  }, [overview]);

  const activeCampaigns = useMemo(
    () => (overview?.campaigns || []).filter((c) => c.status === 'active'),
    [overview],
  );

  const selectedMatrixCampaign = useMemo(() => {
    if (matrixCampaignId === 'all') return activeCampaigns[0] || null;
    return activeCampaigns.find((c) => String(c.id) === matrixCampaignId) || activeCampaigns[0] || null;
  }, [activeCampaigns, matrixCampaignId]);
  const submissionsPage = usePaged(overview?.submissions, { size: 15 });

  return (
    <div className="space-y-5 min-w-0">
      <PageHeader
        eyebrow="Company Operations"
        title="Social Media"
        subtitle="Ready posts for every network, who has posted, and staff videos to approve."
        badge={<StatusPill label="7 Platforms" tone="gold" />}
        actions={
          <CorporateActionButton
            variant="secondary"
            size="sm"
            onClick={() => void load()}
            loading={loading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </CorporateActionButton>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricTile
          label="Active Campaigns"
          value={overview?.summary.activeCampaigns ?? 0}
          hint="Posts ready to share"
          tone="navy"
        />
        <MetricTile
          label="Posted by me"
          value={overview?.summary.myPostedCount ?? 0}
          hint={`of ${overview?.summary.myRequiredSlots ?? 0} assigned`}
          tone="emerald"
        />
        <MetricTile
          label="My Pending Posts"
          value={overview?.summary.myPendingPosts ?? 0}
          hint="Press a network once you have posted"
          tone={overview && overview.summary.myPendingPosts > 0 ? 'gold' : 'emerald'}
        />
        <MetricTile
          label="My Completion"
          value={`${overview?.summary.myCompletionPct ?? 100}%`}
          hint={`${overview?.summary.pendingSubmissions ?? 0} submissions in review`}
          tone="emerald"
        />
      </div>

      {/* Tab Rail */}
      <div className="overflow-x-auto pb-1">
        <AnimatedTabRail tabs={tabs} value={tab} onChange={setTab} layoutIdPrefix="social-media-hub" />
      </div>

      {/* TAB 1: MY POSTING QUEUE */}
      {tab === 'queue' && (
        <div className="space-y-4">
          {!loading && activeCampaigns.length === 0 ? (
            <SectionCard>
              <EmptyState
                icon={<Share2 className="w-6 h-6" />}
                title="No active social media post packs yet"
                description={
                  overview?.canManage
                    ? 'Open Posts & who has posted to create and distribute your first multi-platform post pack.'
                    : 'New official Betterway social campaigns from Marketing will appear here automatically.'
                }
                action={
                  overview?.canManage ? (
                    <CorporateActionButton variant="primary" size="sm" onClick={() => setTab('command')}>
                      Create First Campaign
                    </CorporateActionButton>
                  ) : undefined
                }
              />
            </SectionCard>
          ) : (
            activeCampaigns.map((camp) => {
              const myDone = camp.platforms.filter((p) => camp.myPosts[p]?.status === 'posted').length;
              const myPct = camp.platforms.length > 0 ? Math.round((myDone / camp.platforms.length) * 100) : 100;
              return (
                <SpotlightSurface
                  key={camp.id}
                  className="rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface,#FFFFFF)] p-4 sm:p-5 shadow-xs"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <div className={camp.mediaUrl ? 'lg:col-span-8 space-y-3 min-w-0' : 'lg:col-span-12 space-y-3 min-w-0'}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-[var(--bwos-ink,#070E1A)]">{camp.title}</h3>
                            <StatusPill
                              label={camp.priority.toUpperCase()}
                              tone={camp.priority === 'urgent' ? 'red' : camp.priority === 'high' ? 'gold' : 'slate'}
                            />
                            {camp.dueDate && <StatusPill label={`Due ${camp.dueDate}`} tone="navy" />}
                          </div>
                          <div className="text-xs text-[var(--bwos-muted,#5E6B7B)] mt-0.5">
                            Distributed by {camp.createdByName || 'Betterway Marketing'} · Team completion {camp.completionPct}% ({camp.totalPostedSlots}/{camp.expectedTotalSlots})
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <CorporateActionButton
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleCopyCaption(camp)}
                            icon={<ClipboardCopy className="w-3.5 h-3.5" />}
                          >
                            Copy Caption
                          </CorporateActionButton>
                          {camp.mediaUrl && (
                            <a href={camp.mediaUrl} download={camp.mediaName || 'betterway-creative'} target="_blank" rel="noreferrer">
                              <CorporateActionButton variant="gold" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                                Download picture
                              </CorporateActionButton>
                            </a>
                          )}
                        </div>
                      </div>

                      {(camp.caption || camp.hashtags) && (
                        <div className="rounded-xl bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] p-3 text-xs sm:text-sm space-y-1.5">
                          {camp.caption && <p className="whitespace-pre-wrap leading-relaxed">{camp.caption}</p>}
                          {camp.hashtags && <p className="font-semibold text-[#0E6954] break-words">{camp.hashtags}</p>}
                        </div>
                      )}

                      {/* My progress bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--bwos-ink,#070E1A)]">
                            My Platform Checklist ({myDone}/{camp.platforms.length} posted)
                          </span>
                          <span className="font-mono font-bold text-[#0E6954]">{myPct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bwos-surface-2,#EAE6DC)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#0E6954] to-[#D7B158] transition-all duration-300"
                            style={{ width: `${myPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Interactive platform buttons */}
                      <div className="flex flex-wrap gap-2">
                        {camp.platforms.map((plat) => {
                          const st = camp.myPosts[plat]?.status === 'posted';
                          const selected = activeProof?.campaignId === camp.id && activeProof.platform === plat;
                          return (
                            <button
                              key={plat}
                              type="button"
                              data-testid={`social-plat-${camp.id}-${plat}`}
                              onClick={() => openProofBar(camp, plat)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                                st
                                  ? 'bg-[#0E6954] text-white border-[#0E6954]'
                                  : selected
                                    ? 'bg-[#070E1A] text-[#D7B158] border-[#D7B158]'
                                    : 'bg-[var(--bwos-surface,#FFFFFF)] text-[var(--bwos-ink,#070E1A)] border-[var(--bwos-border,rgba(7,14,26,0.16))] hover:border-[#0E6954]'
                              }`}
                            >
                              {st ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span className="w-2 h-2 rounded-full bg-amber-500" />}
                              <span>{platformLabel(plat)}</span>
                              <span className="opacity-75 text-[10px]">{st ? 'Posted ✓' : 'Pending'}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Inline proof bar */}
                      {activeProof && activeProof.campaignId === camp.id && (
                        <div className="rounded-xl border border-[#0E6954]/30 bg-[#0E6954]/5 p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-bold text-[#0E6954]">
                              Confirm Live Post — {platformLabel(activeProof.platform)}
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveProof(null)}
                              className="text-xs text-[var(--bwos-muted,#5E6B7B)] hover:underline"
                            >
                              Close
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="url"
                              value={proofUrl}
                              onChange={(e) => setProofUrl(e.target.value)}
                              placeholder="Optional live post URL (https://instagram.com/p/...)"
                              className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.15))] bg-white px-3 py-2 text-xs text-[var(--bwos-ink,#070E1A)]"
                            />
                            <input
                              type="text"
                              value={proofNotes}
                              onChange={(e) => setProofNotes(e.target.value)}
                              placeholder="Optional note (e.g. Posted to Story + Feed)"
                              className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.15))] bg-white px-3 py-2 text-xs text-[var(--bwos-ink,#070E1A)]"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <CorporateActionButton
                              variant="primary"
                              size="sm"
                              loading={busyKey === `post:${camp.id}:${activeProof.platform}`}
                              onClick={() => void submitMarkPosted(camp.id, activeProof.platform, 'posted')}
                              icon={<Check className="w-3.5 h-3.5" />}
                            >
                              I have posted it
                            </CorporateActionButton>
                            {camp.myPosts[activeProof.platform]?.status === 'posted' && (
                              <CorporateActionButton
                                variant="secondary"
                                size="sm"
                                loading={busyKey === `post:${camp.id}:${activeProof.platform}`}
                                onClick={() => void submitMarkPosted(camp.id, activeProof.platform, 'pending')}
                              >
                                Undo to Pending
                              </CorporateActionButton>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {camp.mediaUrl && (
                      <div className="lg:col-span-4 space-y-2 min-w-0">
                        <MediaPreview url={camp.mediaUrl} mime={camp.mediaMime} name={camp.mediaName} />
                        {camp.mediaName && (
                          <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)] truncate">{camp.mediaName}</div>
                        )}
                      </div>
                    )}
                  </div>
                </SpotlightSurface>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: SUBMIT CONTENT / VIDEO (STAFF CREATOR DESK) */}
      {tab === 'submit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <SectionCard
            title="Submit Content, Video, Reel or Testimonial"
            subtitle="Upload original reels, market updates, client testimonials, or scripts directly to Betterway Marketing for approval & team-wide distribution."
            className="lg:col-span-6"
          >
            <form onSubmit={handleCreateSubmission} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">Content Title *</label>
                <input
                  type="text"
                  required
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                  placeholder="e.g. Dubai 3-Year Fixed Rate Explainer Reel"
                  className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-[var(--bwos-surface,#FFFFFF)] px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">Content Type</label>
                <div className="flex flex-wrap gap-1.5">
                  {CONTENT_TYPES.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => setSubType(ct.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                        subType === ct.id
                          ? 'bg-[#070E1A] text-[#D7B158] border-[#070E1A]'
                          : 'bg-[var(--bwos-surface-2,#F6F4EF)] text-[var(--bwos-ink,#070E1A)] border-[var(--bwos-border,rgba(7,14,26,0.1))]'
                      }`}
                    >
                      {ct.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">Target Platforms</label>
                <div className="flex flex-wrap gap-1.5">
                  {PLATFORM_META.map((p) => {
                    const active = subPlatforms.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePlatform(subPlatforms, setSubPlatforms, p.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                          active
                            ? 'bg-[#0E6954] text-white border-[#0E6954]'
                            : 'bg-white text-[var(--bwos-muted,#5E6B7B)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">Caption Idea / Script Notes</label>
                <textarea
                  rows={3}
                  value={subCaption}
                  onChange={(e) => setSubCaption(e.target.value)}
                  placeholder="Share suggested hook, caption copy, or key mortgage talking points..."
                  className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-[var(--bwos-surface,#FFFFFF)] px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[var(--bwos-ink,#070E1A)]">
                  Upload Video / Image / PDF (up to 50 MB)
                </label>
                <input
                  ref={subFileRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp,image/gif,application/pdf"
                  onChange={(e) => void handleSubFilePick(e)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <CorporateActionButton
                    variant="secondary"
                    size="sm"
                    loading={subUploading}
                    onClick={() => subFileRef.current?.click()}
                    icon={<Upload className="w-3.5 h-3.5" />}
                  >
                    {subMedia ? 'Change the file' : 'Upload Video or Image'}
                  </CorporateActionButton>
                  {subMedia && (
                    <StatusPill label={`${subMedia.name} · ${formatBytes(subMedia.sizeBytes)}`} tone="emerald" />
                  )}
                </div>
                {subMedia && <MediaPreview url={subMedia.url} mime={subMedia.mime} name={subMedia.name} />}
              </div>

              <CorporateActionButton
                type="submit"
                variant="primary"
                size="md"
                loading={busyKey === 'create-submission'}
                icon={<Send className="w-4 h-4" />}
              >
                Send for approval
              </CorporateActionButton>
            </form>
          </SectionCard>

          <SectionCard
            title="My Submissions & Published Feed"
            subtitle="Track Marketing approval status, revision notes, and team-published reels."
            className="lg:col-span-6"
          >
            {!(overview?.submissions.length) ? (
              <EmptyState
                icon={<Film className="w-6 h-6" />}
                title="No submissions yet"
                description="Upload a short reel, market walkthrough, or script idea to share with Marketing."
              />
            ) : (
              <>
                <div className="space-y-3">
                  {submissionsPage.rows.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[var(--bwos-ink,#070E1A)]">{sub.title}</div>
                          <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                            By {sub.userName} · {sub.contentType.toUpperCase()}
                            {sub.mediaSizeBytes > 0 ? ` · ${formatBytes(sub.mediaSizeBytes)}` : ''}
                          </div>
                        </div>
                        <StatusPill label={sub.status.replace('_', ' ')} tone={submissionTone(sub.status)} />
                      </div>
                      {sub.captionIdea && <p className="text-xs text-[var(--bwos-ink,#070E1A)] whitespace-pre-wrap">{sub.captionIdea}</p>}
                      <div className="flex flex-wrap gap-1">
                        {sub.targetPlatforms.map((p) => (
                          <span key={p} className="px-2 py-0.5 rounded-md bg-white border border-black/10 text-[10px] font-semibold">
                            {platformLabel(p)}
                          </span>
                        ))}
                      </div>
                      {sub.mediaUrl && <MediaPreview url={sub.mediaUrl} mime={sub.mediaMime} name={sub.mediaName} />}
                      {sub.reviewerNotes && (
                        <div className="rounded-lg bg-white border border-[#D7B158]/40 px-3 py-2 text-xs">
                          <span className="font-bold text-[#8a6518]">Marketing Note: </span>
                          <span>{sub.reviewerNotes}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {submissionsPage.pager}
              </>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 3: MARKETING COMMAND & COMPLIANCE MATRIX */}
      {tab === 'command' && overview?.canManage && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Create & Send Campaign */}
            <SectionCard
              title="Create & Send Multi-Platform Campaign"
              subtitle="Instantly distributes the post pack and sends an in-app alert to every active Betterway staff member."
              className="lg:col-span-6"
            >
              <form onSubmit={handleCreateCampaign} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Campaign Title *</label>
                  <input
                    type="text"
                    required
                    value={campTitle}
                    onChange={(e) => setCampTitle(e.target.value)}
                    placeholder="e.g. UAE Fixed Rates Drop — Q4 Advisory Carousel"
                    className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Post Caption</label>
                  <textarea
                    rows={3}
                    value={campCaption}
                    onChange={(e) => setCampCaption(e.target.value)}
                    placeholder="Ready-to-post caption copy for advisors..."
                    className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Hashtags</label>
                  <input
                    type="text"
                    value={campHashtags}
                    onChange={(e) => setCampHashtags(e.target.value)}
                    className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold">Target Platforms</label>
                    <button
                      type="button"
                      onClick={() =>
                        setCampPlatforms(
                          campPlatforms.length === PLATFORM_META.length ? ['instagram', 'linkedin'] : PLATFORM_META.map((p) => p.id),
                        )
                      }
                      className="text-[11px] font-semibold text-[#0E6954] hover:underline cursor-pointer"
                    >
                      {campPlatforms.length === PLATFORM_META.length ? 'Select Core Only' : 'Select All 7'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PLATFORM_META.map((p) => {
                      const on = campPlatforms.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePlatform(campPlatforms, setCampPlatforms, p.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                            on
                              ? 'bg-[#0E6954] text-white border-[#0E6954]'
                              : 'bg-white text-[var(--bwos-muted,#5E6B7B)] border-[var(--bwos-border,rgba(7,14,26,0.14))]'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">Due Date</label>
                    <input
                      type="date"
                      value={campDueDate}
                      onChange={(e) => setCampDueDate(e.target.value)}
                      className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">Priority</label>
                    <select
                      value={campPriority}
                      onChange={(e) => setCampPriority(e.target.value as 'normal' | 'high' | 'urgent')}
                      className="w-full rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-3 py-2 text-xs"
                    >
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <input
                    ref={campFileRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp,image/gif,application/pdf"
                    onChange={(e) => void handleCampFilePick(e)}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <CorporateActionButton
                      variant="secondary"
                      size="sm"
                      loading={campUploading}
                      onClick={() => campFileRef.current?.click()}
                      icon={<ImageIcon className="w-3.5 h-3.5" />}
                    >
                      {campMedia ? 'Change the picture' : 'Attach Image / Video'}
                    </CorporateActionButton>
                    {campMedia && <StatusPill label={`${campMedia.name} (${formatBytes(campMedia.sizeBytes)})`} tone="emerald" />}
                  </div>
                  {campMedia && <MediaPreview url={campMedia.url} mime={campMedia.mime} name={campMedia.name} />}
                </div>

                <CorporateActionButton
                  type="submit"
                  variant="obsidian"
                  size="md"
                  loading={busyKey === 'create-campaign'}
                  icon={<Megaphone className="w-4 h-4" />}
                >
                  Publish and tell all staff
                </CorporateActionButton>
              </form>
            </SectionCard>

            {/* Staff Content & Video Review Inbox */}
            <SectionCard
              title="Staff Content & Video Review Inbox"
              subtitle="Review staff reels & creatives, send revision notes, or promote directly into a live team campaign in 1 click."
              className="lg:col-span-6"
            >
              {!(overview.submissions.length) ? (
                <EmptyState
                  icon={<Sparkles className="w-6 h-6" />}
                  title="Review inbox is clear"
                  description="When staff upload videos, reels, or testimonial ideas, they will appear here for Marketing review."
                />
              ) : (
                <>
                  <div className="space-y-3.5">
                    {submissionsPage.rows.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)] p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold">{sub.title}</div>
                            <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">
                              {sub.userName} · {sub.contentType.toUpperCase()}
                              {sub.mediaSizeBytes > 0 ? ` · ${formatBytes(sub.mediaSizeBytes)}` : ''}
                            </div>
                          </div>
                          <StatusPill label={sub.status.replace('_', ' ')} tone={submissionTone(sub.status)} />
                        </div>
                        {sub.captionIdea && <p className="text-xs whitespace-pre-wrap">{sub.captionIdea}</p>}
                        {sub.mediaUrl && <MediaPreview url={sub.mediaUrl} mime={sub.mediaMime} name={sub.mediaName} />}
                        <input
                          type="text"
                          value={reviewNotesMap[sub.id] ?? sub.reviewerNotes ?? ''}
                          onChange={(e) => setReviewNotesMap((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                          placeholder="Reviewer feedback / revision notes..."
                          className="w-full rounded-lg border border-[var(--bwos-border,rgba(7,14,26,0.14))] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <CorporateActionButton
                            variant="secondary"
                            size="sm"
                            loading={busyKey === `review:${sub.id}:approved:n`}
                            onClick={() => void handleReviewSubmission(sub.id, 'approved', false)}
                          >
                            Approve
                          </CorporateActionButton>
                          <CorporateActionButton
                            variant="ghost"
                            size="sm"
                            loading={busyKey === `review:${sub.id}:revision_requested:n`}
                            onClick={() => void handleReviewSubmission(sub.id, 'revision_requested', false)}
                          >
                            Ask for changes
                          </CorporateActionButton>
                          <CorporateActionButton
                            variant="gold"
                            size="sm"
                            loading={busyKey === `review:${sub.id}:published:p`}
                            onClick={() => void handleReviewSubmission(sub.id, 'published', true)}
                            icon={<Sparkles className="w-3.5 h-3.5" />}
                          >
                            Make it a team post
                          </CorporateActionButton>
                        </div>
                      </div>
                    ))}
                  </div>
                  {submissionsPage.pager}
                </>
              )}
            </SectionCard>
          </div>

          {/* Live Team x Platform Compliance Matrix */}
          <SectionCard
            title="Who has posted, on each network"
            subtitle="Track every active Betterway staff member across required campaign platforms with clickable live post proof links."
            actions={
              activeCampaigns.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter compliance matrix campaign"
                    value={selectedMatrixCampaign ? String(selectedMatrixCampaign.id) : 'all'}
                    onChange={(e) => setMatrixCampaignId(e.target.value)}
                    className="rounded-xl border border-[var(--bwos-border,rgba(7,14,26,0.16))] bg-white px-2.5 py-1.5 text-xs font-semibold max-w-[240px]"
                  >
                    {activeCampaigns.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.title} ({c.completionPct}%)
                      </option>
                    ))}
                  </select>
                  {selectedMatrixCampaign && (
                    <CorporateActionButton
                      variant="ghost"
                      size="sm"
                      loading={busyKey === `archive:${selectedMatrixCampaign.id}`}
                      onClick={() => void handleArchiveCampaign(selectedMatrixCampaign.id)}
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                    >
                      Archive
                    </CorporateActionButton>
                  )}
                </div>
              ) : undefined
            }
          >
            {!selectedMatrixCampaign ? (
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="No active campaigns to audit"
                description="Create a campaign above to see live staff compliance across all platforms."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--bwos-border,rgba(7,14,26,0.12))] text-left text-[11px] uppercase tracking-wider text-[var(--bwos-muted,#5E6B7B)]">
                      <th className="py-2.5 pr-3 font-semibold">Staff Member</th>
                      <th className="py-2.5 px-2 font-semibold">Overall</th>
                      {selectedMatrixCampaign.platforms.map((p) => (
                        <th key={p} className="py-2.5 px-2 font-semibold text-center whitespace-nowrap">
                          {platformShort(p)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bwos-border,rgba(7,14,26,0.08))]">
                    {overview.complianceMatrix.map((row) => {
                      const campMap = row.campaigns[String(selectedMatrixCampaign.id)] || {};
                      return (
                        <tr key={row.userId} className="hover:bg-[var(--bwos-surface-2,#F6F4EF)]/60">
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-[var(--bwos-ink,#070E1A)]">{row.userName}</div>
                            <div className="text-[11px] text-[var(--bwos-muted,#5E6B7B)]">{row.email}</div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <StatusPill
                              label={`${row.postedCount}/${row.requiredCount} (${row.completionPct}%)`}
                              tone={row.completionPct >= 100 ? 'emerald' : row.postedCount > 0 ? 'gold' : 'red'}
                            />
                          </td>
                          {selectedMatrixCampaign.platforms.map((p) => {
                            const cell = campMap[p];
                            const done = cell?.status === 'posted';
                            return (
                              <td key={p} className="py-2.5 px-2 text-center">
                                {done ? (
                                  cell?.postUrl ? (
                                    <a
                                      href={cell.postUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-[#0E6954] font-bold hover:underline"
                                    >
                                      <span>✓</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 text-[#0E6954] font-bold">
                                      ✓
                                    </span>
                                  )
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 font-semibold">
                                    —
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
