import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { IconName } from '@/components/icon';

import { getAuthToken, nativeClientHeaders } from './api';
import { getActiveApiBaseUrl } from './config';

/** Android's FLAG_GRANT_READ_URI_PERMISSION: lets the viewer app read the downloaded copy. */
const GRANT_READ = 1;

const IMAGE_MIME = /^image\/(jpe?g|png|gif|webp|heic|heif|bmp)$/i;
const IMAGE_NAME = /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i;

/** Photos open inside the app; every other format opens in the phone's own viewer. */
export const isImageFile = (mime: string, name: string) => IMAGE_MIME.test(mime) || (!mime.startsWith('application/') && IMAGE_NAME.test(name));

export interface FileKind {
  label: string;
  icon: IconName;
  color: string;
}

/** A short type label and colour for a file, from its MIME type or name. */
export function fileKind(mime: string, name: string): FileKind {
  const m = (mime || '').toLowerCase();
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (isImageFile(m, name)) return { label: 'Photo', icon: 'photo', color: '#0E6954' };
  if (m === 'application/pdf' || ext === 'pdf') return { label: 'PDF', icon: 'doc', color: '#B91C1C' };
  if (/word|msword|opendocument\.text/.test(m) || ['doc', 'docx', 'odt', 'rtf'].includes(ext)) return { label: 'Word', icon: 'doc', color: '#1D4ED8' };
  if (/sheet|excel|csv/.test(m) || ['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { label: 'Excel', icon: 'doc', color: '#15803D' };
  if (/presentation|powerpoint/.test(m) || ['ppt', 'pptx', 'odp'].includes(ext)) return { label: 'Slides', icon: 'doc', color: '#C2410C' };
  if (m.startsWith('audio/')) return { label: 'Audio', icon: 'mic', color: '#7C3AED' };
  if (m.startsWith('video/')) return { label: 'Video', icon: 'video', color: '#7C3AED' };
  if (/zip|compressed|x-rar|x-7z/.test(m) || ['zip', 'rar', '7z'].includes(ext)) return { label: 'ZIP', icon: 'paperclip', color: '#47534F' };
  if (m.startsWith('text/') || ['txt'].includes(ext)) return { label: 'Text', icon: 'note', color: '#47534F' };
  if (m === 'message/rfc822' || ext === 'eml' || ext === 'msg') return { label: 'Email', icon: 'mail', color: '#47534F' };
  return { label: ext ? ext.toUpperCase().slice(0, 5) : 'File', icon: 'paperclip', color: '#47534F' };
}

export function sizeLabel(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/**
 * Only this server's file routes may be opened with the session. A path from a link or a notification that is
 * anything else (another host, another route) is refused, so the session token never leaves for the wrong place.
 */
const FILE_PATH = /^\/api\/v1\/(files\/\d+|case-logins\/[A-Za-z0-9_-]+\/documents\/[A-Za-z0-9_-]+\/file|expenses\/(company|staff)\/\d+\/receipt|attendance\/photo\/\d+)$/;
export const isRecordFilePath = (url: string) => FILE_PATH.test(url);
function fileUrl(url: string): string {
  if (!isRecordFilePath(url)) throw new Error('This file link is not valid.');
  return `${getActiveApiBaseUrl()}${url}`;
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return { ...nativeClientHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

/** Image source for an API file path: the server address plus the session, so photos load in place. */
export function authedImageSource(url: string) {
  return { uri: fileUrl(url), headers: authHeaders() };
}

/** On the web build: the file as a temporary browser URL (img tags cannot send the session header). */
export async function webObjectUrl(url: string): Promise<string> {
  const res = await fetch(fileUrl(url), { headers: authHeaders() });
  if (!res.ok) throw new Error(res.status === 404 ? 'This file is no longer available.' : 'Could not open the file.');
  return URL.createObjectURL(await res.blob());
}

function safeName(raw: string): string {
  return (
    String(raw || 'file')
      .replace(/[/\\:*?"<>|\r\n]+/g, '_')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 120) || 'file'
  );
}

/** Downloads the file once per open into the app's cache, with the session. */
async function downloadToCache(url: string, name: string): Promise<File> {
  const dir = new Directory(Paths.cache, 'record-files');
  if (!dir.exists) dir.create();
  const target = new File(dir, `${Date.now()}-${safeName(name)}`);
  return File.downloadFileAsync(fileUrl(url), target, { headers: authHeaders() });
}

/**
 * Opens a file in its own format: on Android in the phone's viewer for that type (PDF viewer, Word, Excel, Gallery),
 * on iPhone in the preview sheet, on the web in a new tab. Falls back to the share sheet when no viewer is installed.
 */
export async function openFileInViewer(url: string, name: string, mime: string): Promise<void> {
  if (Platform.OS === 'web') {
    const href = await webObjectUrl(url);
    window.open(href, '_blank', 'noopener');
    return;
  }
  const file = await downloadToCache(url, name);
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: file.contentUri,
        type: mime || undefined,
        flags: GRANT_READ,
      });
      return;
    } catch {
      /* no app opens this type: offer the share sheet instead */
    }
  }
  await Sharing.shareAsync(file.uri, { mimeType: mime || undefined, dialogTitle: name });
}

/** Sends a copy of the file through the share sheet (WhatsApp, email, Drive...). */
export async function shareFile(url: string, name: string, mime: string): Promise<void> {
  if (Platform.OS === 'web') {
    const href = await webObjectUrl(url);
    const a = document.createElement('a');
    a.href = href;
    a.download = safeName(name);
    a.click();
    return;
  }
  const file = await downloadToCache(url, name);
  await Sharing.shareAsync(file.uri, { mimeType: mime || undefined, dialogTitle: name });
}
