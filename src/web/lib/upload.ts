// Upload of any size: the file goes up in pieces, a piece that fails is sent again (a dropped connection, a busy
// server), and the same file chosen again after a reload goes on from where it stopped. See server lib/uploads.ts.
import { api, apiGet, apiPost } from './api';
import { ApiHttpError } from './http-messages';

const PARALLEL = 3;
const TRIES = 9;
const RESUME_KEY = 'bwos_uploads';

interface Session { id: string; chunkSize: number; chunkCount: number; received: number[]; status?: string; result?: unknown }

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Worth another try: the connection, a time-out, a busy or restarting server. A refusal is not. */
const passing = (err: unknown) => !(err instanceof ApiHttpError) || err.status === 408 || err.status === 429 || err.status >= 500;

async function persist<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let n = 1; ; n += 1) {
    try {
      return await work();
    } catch (err) {
      if (signal?.aborted || n >= TRIES || !passing(err)) throw err;
      await wait(Math.min(30_000, 700 * 2 ** n) * (0.7 + Math.random() * 0.6));
    }
  }
}

function remembered(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(RESUME_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
function remember(key: string, id: string | null): void {
  try {
    const all = remembered();
    delete all[key];
    const kept = Object.entries(all).slice(-20);
    if (id) kept.push([key, id]);
    localStorage.setItem(RESUME_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Without storage the upload simply starts again.
  }
}

export async function uploadAnySize<T = unknown>(
  purpose: string,
  target: Record<string, unknown>,
  file: File,
  opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<T> {
  if (!file.size) throw new Error('The file is empty');
  const key = JSON.stringify([purpose, target, file.name, file.size, file.lastModified]);
  let session: Session | null = null;
  const before = remembered()[key];
  if (before) {
    session = await apiGet<{ upload: Session }>(`/api/v1/uploads/${before}`).then((r) => r.upload).catch(() => null);
    if (session?.status !== 'open') session = null;
  }
  session ??= (await persist(() => apiPost<{ upload: Session }>('/api/v1/uploads', { purpose, target, fileName: file.name, mime: file.type, size: file.size }), opts.signal)).upload;
  const { id, chunkSize, chunkCount } = session;
  remember(key, id);

  const have = new Set(session.received);
  const todo = Array.from({ length: chunkCount }, (_, i) => i).filter((i) => !have.has(i));
  let done = chunkCount - todo.length;
  const report = () => opts.onProgress?.(done / chunkCount);
  report();
  let failed: unknown = null;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, todo.length) }, async () => {
      while (todo.length && !failed) {
        const i = todo.shift()!;
        try {
          if (opts.signal?.aborted) throw new Error('The upload was stopped');
          await persist(async () => {
            // Read here, so a file that was moved or changed says so instead of failing as a network error.
            const bytes = await file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize)).arrayBuffer().catch(() => {
              throw new ApiHttpError(400, 'The file could not be read from this device. It may have been moved or changed: choose it again.', {});
            });
            return api(`/api/v1/uploads/${id}/chunks/${i}`, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'application/octet-stream' }, timeoutMs: 5 * 60_000 });
          }, opts.signal);
          done += 1;
          report();
        } catch (err) {
          failed = err;
        }
      }
    }),
  );
  if (failed) throw failed;
  try {
    return await persist(async () => {
      try {
        return await api<T>(`/api/v1/uploads/${id}/complete`, { method: 'POST', json: {}, timeoutMs: 120_000 });
      } catch (err) {
        // The first answer was lost and the server is still finishing: ask again.
        if (err instanceof ApiHttpError && err.status === 409) throw new Error('Still finishing');
        throw err;
      }
    }, opts.signal);
  } finally {
    remember(key, null);
  }
}
