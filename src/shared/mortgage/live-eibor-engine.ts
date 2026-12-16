import {
  getDefaultLiveRatesSnapshot,
  resolveLiveBankMatrix,
  type LiveEiborTenors,
  type LiveRatesSnapshot,
  type PendingRateDraft,
  type RatesAutoSyncConfig,
} from './live-rates';

export const LIVE_RATES_HISTORY_KEY = 'live_market_rates_history_v1';
export const LIVE_RATES_AUTOSYNC_KEY = 'live_market_rates_autosync_v1';
export const LIVE_RATES_DRAFTS_KEY = 'live_market_rates_drafts_v1';

function readEnv(key: string): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(process.env[key] ?? '').trim();
}

export interface LiveRatesPersistenceAdapter {
  loadHistory?: () => Promise<LiveRatesSnapshot[] | null>;
  saveHistory?: (history: LiveRatesSnapshot[]) => Promise<boolean>;
  loadAutoSyncConfig?: () => Promise<Partial<RatesAutoSyncConfig> | null>;
  saveAutoSyncConfig?: (config: RatesAutoSyncConfig) => Promise<void>;
  loadPendingDrafts?: () => Promise<PendingRateDraft[] | null>;
  savePendingDrafts?: (drafts: PendingRateDraft[]) => Promise<boolean>;
  mirrorSnapshot?: (
    snapshot: LiveRatesSnapshot,
    resolvedBanks: ReturnType<typeof resolveLiveBankMatrix>,
  ) => Promise<void>;
  withLock?: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
}

let persistenceAdapter: LiveRatesPersistenceAdapter | null = null;
let memoryHistory: LiveRatesSnapshot[] | null = null;
let memoryAutoSyncPatch: Partial<RatesAutoSyncConfig> | null = null;
let memoryDrafts: PendingRateDraft[] = [];

/** Registers a server-side persistence backend (Fastify SQLite/Postgres) without coupling this pure shared module. */
export function registerLiveRatesPersistenceAdapter(adapter: LiveRatesPersistenceAdapter | null): void {
  persistenceAdapter = adapter;
}

async function runLocked<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (persistenceAdapter?.withLock) {
    return persistenceAdapter.withLock(name, fn);
  }
  return fn();
}

export const CBUAE_PUBLIC_SOURCE_URL = 'https://www.centralbank.ae/en/forex-eibor/eibor-rates/';
export const CBUAE_MONETARY_POLICY_URL = 'https://www.centralbank.ae/en/our-operations/monetary-policy/';
const CBUAE_SURFACE_URL = 'https://centralbank.ae/umbraco/Surface/Eibor/GetEiborData';
const CBUAE_PAGE_URL = CBUAE_PUBLIC_SOURCE_URL;
const WAYZFINDER_EIBOR_CSV_URL = 'https://www.wayzfinder.com/assets/eibor-history.csv';
const WAYZFINDER_EIBOR_PAGE_URL = 'https://www.wayzfinder.com/eibor-rates';
const FCMB_EIBOR_PAGE_URL = 'https://fcmb.ae/eibor-rate-today';
const DOHA_BANK_EIBOR_URL = 'https://ae.dohabank.com/treasury-and-investments/reference-rates/';

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01', يناير: '01',
  feb: '02', february: '02', فبراير: '02',
  mar: '03', march: '03', مارس: '03',
  apr: '04', april: '04', أبريل: '04', ابريل: '04',
  may: '05', مايو: '05',
  jun: '06', june: '06', يونيو: '06',
  jul: '07', july: '07', يوليو: '07',
  aug: '08', august: '08', أغسطس: '08', اغسطس: '08',
  sep: '09', sept: '09', september: '09', سبتمبر: '09',
  oct: '10', october: '10', أكتوبر: '10', اكتوبر: '10',
  nov: '11', november: '11', نوفمبر: '11',
  dec: '12', december: '12', ديسمبر: '12',
};

function isValidRate(v: unknown): v is number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.05 && n <= 18;
}

function round6(v: number): number {
  return Math.round(v * 1_000_000) / 1_000_000;
}

/**
 * Safely merges partial incoming EIBOR tenors onto a baseline snapshot without letting
 * `undefined` or invalid fields overwrite previously verified tenors (e.g. overnight / 1W).
 */
export function mergeEiborTenors(
  base: LiveEiborTenors,
  incoming?: Partial<LiveEiborTenors> | null,
): LiveEiborTenors {
  if (!incoming) return { ...base };
  return {
    asOfDate: incoming.asOfDate || base.asOfDate,
    valueDate: incoming.valueDate || base.valueDate,
    baseRatePct: isValidRate(incoming.baseRatePct) ? round6(incoming.baseRatePct) : base.baseRatePct,
    overnight: isValidRate(incoming.overnight) ? round6(incoming.overnight) : base.overnight,
    oneWeek: isValidRate(incoming.oneWeek) ? round6(incoming.oneWeek) : base.oneWeek,
    oneMonth: isValidRate(incoming.oneMonth) ? round6(incoming.oneMonth) : base.oneMonth,
    threeMonth: isValidRate(incoming.threeMonth) ? round6(incoming.threeMonth) : base.threeMonth,
    sixMonth: isValidRate(incoming.sixMonth) ? round6(incoming.sixMonth) : base.sixMonth,
    oneYear: isValidRate(incoming.oneYear) ? round6(incoming.oneYear) : base.oneYear,
    source: incoming.source || base.source,
    fetchedAtIso: incoming.fetchedAtIso || base.fetchedAtIso,
  };
}

function formatValidYmd(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const maxDay = new Date(year, month, 0).getDate();
  if (!Number.isInteger(day) || day < 1 || day > maxDay) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Normalizes CBUAE English/Arabic date strings ("04 December 2026", "04/12/2026", "2026-12-04") to YYYY-MM-DD. */
export function normalizeCbuaeDate(raw: string | null | undefined): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(s);
  if (iso) {
    return formatValidYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const dmySlash = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/.exec(s);
  if (dmySlash) {
    return formatValidYmd(Number(dmySlash[3]), Number(dmySlash[2]), Number(dmySlash[1]));
  }
  const tokens = s.replace(/[,]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length - 2; i++) {
    const day = Number(tokens[i]);
    const mon = MONTH_MAP[tokens[i + 1].toLowerCase()];
    const year = Number(tokens[i + 2]);
    if (mon && year >= 2020 && year <= 2040) {
      const formatted = formatValidYmd(year, Number(mon), day);
      if (formatted) return formatted;
    }
  }
  return null;
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts CBUAE Base Rate / Overnight Deposit Facility rate from CBUAE Monetary Policy HTML
 * (`https://www.centralbank.ae/en/our-operations/monetary-policy/`).
 */
export function parseCbuaeBaseRateHtml(html: string): number | null {
  if (!html || html.length < 40) return null;
  const plain = stripTags(html);
  const patterns = [
    /base\s*rate(?:\s+applicable\s+to\s+the\s+overnight\s+deposit\s+facility)?[^0-9]{0,60}(\d+(?:\.\d+)?)\s*%/i,
    /overnight\s+deposit\s+facility[^0-9]{0,60}(\d+(?:\.\d+)?)\s*%/i,
  ];
  for (const re of patterns) {
    const m = re.exec(plain);
    if (m) {
      const n = Number(m[1]);
      if (isValidRate(n)) return round6(n);
    }
  }
  return null;
}

/**
 * Parses official CBUAE EIBOR HTML tables (both English and Arabic headers) from
 * `centralbank.ae/en/forex-eibor/eibor-rates/` or `centralbank.ae/umbraco/Surface/Eibor/GetEiborData`.
 */
export function parseCbuaeEiborHtml(html: string, defaultBaseRatePct = 3.9): Partial<LiveEiborTenors> | null {
  if (!html || html.length < 40) return null;

  // Attempt JSON first if endpoint returned structured JSON payload
  const trimmed = html.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = parseExternalEiborJson(JSON.parse(trimmed), defaultBaseRatePct);
      if (parsed) return parsed;
    } catch {
      /* fall through to HTML parsing */
    }
  }

  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  for (const table of tables) {
    const rows = table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    if (rows.length < 2) continue;

    const headerRowHtml = rows[0];
    if (!headerRowHtml) continue;
    const headerCells = (headerRowHtml.match(/<t[hd][\s\S]*?<\/t[hd]>/gi) ?? []).map((c) => stripTags(c).toLowerCase());
    if (headerCells.length < 5) continue;

    const findCol = (patterns: RegExp[]) => headerCells.findIndex((h) => patterns.some((p) => p.test(h)));
    const idxDate = findCol([/\bdate\b/, /تاريخ/]);
    const idxValDate = findCol([/value\s*date/, /تاريخ\s*الاستحقاق/]);
    const idxOn = findCol([/o\/n/, /overnight/, /ليلة/]);
    const idx1w = findCol([/\b1\s*w/, /1\s*week/, /أسبوع/]);
    const idx1m = findCol([/\b1\s*m/, /1\s*month/, /شهر\s*واحد/]);
    const idx3m = findCol([/\b3\s*m/, /3\s*month/, /ثلاثة\s*أشهر/]);
    const idx6m = findCol([/\b6\s*m/, /6\s*month/, /ستة\s*أشهر/]);
    const idx1y = findCol([/\b1\s*y/, /1\s*year/, /12\s*m/, /سنة\s*واحدة/]);

    if (idx3m < 0 || idx1m < 0) continue;

    // Pick the newest valid data row (CBUAE tables list newest first or chronologically; take max ISO date)
    let best: { iso: string; result: Partial<LiveEiborTenors> } | null = null;
    for (let r = 1; r < rows.length; r++) {
      const cells = (rows[r].match(/<t[hd][\s\S]*?<\/t[hd]>/gi) ?? []).map((c) => stripTags(c));
      if (cells.length <= Math.max(idx1m, idx3m)) continue;

      const parseCellNum = (idx: number) => {
        if (idx < 0 || idx >= cells.length) return NaN;
        const m = /\d+(?:\.\d+)?/.exec(cells[idx].replace(/,/g, ''));
        return m ? Number(m[0]) : NaN;
      };

      const threeMonth = parseCellNum(idx3m);
      const oneMonth = parseCellNum(idx1m);
      if (!isValidRate(threeMonth) || !isValidRate(oneMonth)) continue;

      const overnight = parseCellNum(idxOn);
      const oneWeek = parseCellNum(idx1w);
      const sixMonth = parseCellNum(idx6m);
      const oneYear = parseCellNum(idx1y);
      const iso = (idxDate >= 0 ? normalizeCbuaeDate(cells[idxDate]) : null) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
      const valDate = idxValDate >= 0 ? normalizeCbuaeDate(cells[idxValDate]) || undefined : undefined;

      const candidate: Partial<LiveEiborTenors> = {
        asOfDate: iso,
        valueDate: valDate,
        baseRatePct: defaultBaseRatePct,
        overnight: isValidRate(overnight) ? round6(overnight) : undefined,
        oneWeek: isValidRate(oneWeek) ? round6(oneWeek) : undefined,
        oneMonth: round6(oneMonth),
        threeMonth: round6(threeMonth),
        sixMonth: isValidRate(sixMonth) ? round6(sixMonth) : undefined,
        oneYear: isValidRate(oneYear) ? round6(oneYear) : undefined,
      };
      if (!best || iso >= best.iso) {
        best = { iso, result: candidate };
      }
    }
    if (best) return best.result;
  }

  return null;
}

/**
 * Normalizes structured EIBOR JSON responses from licensed enterprise APIs
 * (LSEG/Refinitiv proxy, TradingEconomics, custom webhook, or CBUAE JSON payload).
 */
export function parseExternalEiborJson(payload: unknown, defaultBaseRatePct = 3.9): Partial<LiveEiborTenors> | null {
  if (!payload || typeof payload !== 'object') return null;

  // Handle array payloads (e.g., TradingEconomics or multi-day history arrays)
  if (Array.isArray(payload)) {
    const entries = payload.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    if (entries.length === 0) return null;

    // Case 1: Array of daily rows containing { threeMonth / EIBOR_3M / ... }
    const directRow = entries[entries.length - 1];
    const direct = parseExternalEiborJson(directRow, defaultBaseRatePct);
    if (direct && isValidRate(direct.threeMonth)) return direct;

    // Case 2: TradingEconomics indicator rows [{ Category/Title, LatestValue, LatestValueDate }]
    const mapped: Partial<LiveEiborTenors> = { baseRatePct: defaultBaseRatePct };
    for (const item of entries) {
      const label = String(item.Title || item.Category || item.Symbol || item.tenor || '').toLowerCase();
      const val = Number(item.LatestValue ?? item.Value ?? item.Last ?? item.value ?? item.rate);
      if (!isValidRate(val)) continue;
      if (label.includes('3 month') || /\b3\s*m\b/.test(label)) mapped.threeMonth = round6(val);
      else if (label.includes('1 month') || /\b1\s*m\b/.test(label)) mapped.oneMonth = round6(val);
      else if (label.includes('6 month') || /\b6\s*m\b/.test(label)) mapped.sixMonth = round6(val);
      else if (label.includes('1 year') || /\b12\s*m\b/.test(label) || /\b1\s*y\b/.test(label)) mapped.oneYear = round6(val);
      else if (label.includes('1 week') || /\b1\s*w\b/.test(label)) mapped.oneWeek = round6(val);
      else if (label.includes('overnight') || label.includes('o/n')) mapped.overnight = round6(val);
      else if (label.includes('interbank') && mapped.threeMonth == null) mapped.threeMonth = round6(val);
      else if (label.includes('base') || label.includes('interest rate')) mapped.baseRatePct = round6(val);
      const dt = normalizeCbuaeDate(String(item.LatestValueDate || item.DateTime || item.date || ''));
      if (dt) mapped.asOfDate = dt;
    }
    return isValidRate(mapped.threeMonth) ? mapped : null;
  }

  const root = payload as Record<string, unknown>;
  const nested =
    (root.eibor && typeof root.eibor === 'object' ? (root.eibor as Record<string, unknown>) : null) ||
    (root.latest && typeof root.latest === 'object' ? (root.latest as Record<string, unknown>) : null) ||
    (root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null) ||
    root;

  if (Array.isArray(root.data)) {
    const arrRes = parseExternalEiborJson(root.data, defaultBaseRatePct);
    if (arrRes) return arrRes;
  }

  const pick = (...keys: string[]) => {
    for (const k of keys) {
      if (k in nested && isValidRate(nested[k])) return round6(Number(nested[k]));
      if (k in root && isValidRate(root[k])) return round6(Number(root[k]));
    }
    return undefined;
  };

  const threeMonth = pick('threeMonth', '3M', '3m', 'eibor3m', 'eibor_3m', 'ThreeMonth', 'three_month');
  if (!isValidRate(threeMonth)) return null;

  const asOfDate =
    normalizeCbuaeDate(String(nested.asOfDate || nested.date || root.asOfDate || root.date || '')) ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
  const valueDate = normalizeCbuaeDate(String(nested.valueDate || root.valueDate || '')) || undefined;

  return {
    asOfDate,
    valueDate,
    baseRatePct: pick('baseRatePct', 'baseRate', 'base_rate', 'cbuaeBaseRate') ?? defaultBaseRatePct,
    overnight: pick('overnight', 'ON', 'O/N', 'o_n', 'Overnight'),
    oneWeek: pick('oneWeek', '1W', '1w', 'OneWeek', 'one_week'),
    oneMonth: pick('oneMonth', '1M', '1m', 'eibor1m', 'eibor_1m', 'OneMonth', 'one_month'),
    threeMonth,
    sixMonth: pick('sixMonth', '6M', '6m', 'eibor6m', 'eibor_6m', 'SixMonth', 'six_month'),
    oneYear: pick('oneYear', '1Y', '1y', '12M', 'OneYear', 'one_year'),
  };
}

/**
 * Parses official CBUAE EIBOR CSV feeds (e.g. `date,overnight,oneWeek,oneMonth,threeMonth,sixMonth,oneYear`
 * or `Date,O/N,1W,1M,3M,6M,1Y`) and returns the newest valid fixing row.
 */
export function parseCbuaeEiborCsv(csv: string, defaultBaseRatePct = 3.9): Partial<LiveEiborTenors> | null {
  if (!csv || csv.length < 24) return null;
  const lines = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const splitRow = (line: string) =>
    line.split(',').map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());

  const headerCells = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findCol = (patterns: RegExp[]) => headerCells.findIndex((h) => patterns.some((p) => p.test(h)));

  const idxDate = findCol([/\bdate\b/, /fixing/]);
  const idxValDate = findCol([/value[\s_]*date/]);
  const idxOn = findCol([/overnight/, /^o\/n$/, /^on$/]);
  const idx1w = findCol([/one[\s_]*week/, /\b1\s*w\b/, /1[\s_]*week/]);
  const idx1m = findCol([/one[\s_]*month/, /\b1\s*m\b/, /1[\s_]*month/]);
  const idx3m = findCol([/three[\s_]*month/, /\b3\s*m\b/, /3[\s_]*month/]);
  const idx6m = findCol([/six[\s_]*month/, /\b6\s*m\b/, /6[\s_]*month/]);
  const idx1y = findCol([/one[\s_]*year/, /\b1\s*y\b/, /1[\s_]*year/, /12[\s_]*m/]);

  if (idxDate < 0 || idx3m < 0 || idx1m < 0) return null;

  let best: { iso: string; result: Partial<LiveEiborTenors> } | null = null;
  for (let i = 1; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    if (cells.length <= Math.max(idxDate, idx1m, idx3m)) continue;
    const iso = normalizeCbuaeDate(cells[idxDate]);
    if (!iso) continue;

    const numAt = (idx: number) => {
      if (idx < 0 || idx >= cells.length) return NaN;
      const m = /\d+(?:\.\d+)?/.exec(cells[idx]);
      return m ? Number(m[0]) : NaN;
    };

    const oneMonth = numAt(idx1m);
    const threeMonth = numAt(idx3m);
    if (!isValidRate(oneMonth) || !isValidRate(threeMonth)) continue;

    const overnight = numAt(idxOn);
    const oneWeek = numAt(idx1w);
    const sixMonth = numAt(idx6m);
    const oneYear = numAt(idx1y);
    const valDate = idxValDate >= 0 ? normalizeCbuaeDate(cells[idxValDate]) || undefined : undefined;

    const candidate: Partial<LiveEiborTenors> = {
      asOfDate: iso,
      valueDate: valDate,
      baseRatePct: defaultBaseRatePct,
      overnight: isValidRate(overnight) ? round6(overnight) : undefined,
      oneWeek: isValidRate(oneWeek) ? round6(oneWeek) : undefined,
      oneMonth: round6(oneMonth),
      threeMonth: round6(threeMonth),
      sixMonth: isValidRate(sixMonth) ? round6(sixMonth) : undefined,
      oneYear: isValidRate(oneYear) ? round6(oneYear) : undefined,
    };

    if (!best || iso >= best.iso) {
      best = { iso, result: candidate };
    }
  }

  return best?.result ?? null;
}

/**
 * Parses official CBUAE EIBOR JSON objects embedded in `fcmb.ae/eibor-rate-today`
 * (including both active and newly published `upcoming` fixing entries with exact 6-decimal CBUAE rates and value_date).
 */
export function parseFcmbEiborHtml(html: string, defaultBaseRatePct = 3.9): Partial<LiveEiborTenors> | null {
  if (!html || html.length < 40) return null;
  const decoded = html
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/gi, '"')
    .replace(/&amp;/gi, '&');

  const objMatches = decoded.match(/\{[^{}]*"fixing_date"\s*:\s*"[^"]+"[^{}]*\}/g) ?? [];
  let best: { iso: string; result: Partial<LiveEiborTenors> } | null = null;

  for (const rawObj of objMatches) {
    try {
      const rec = JSON.parse(rawObj) as Record<string, unknown>;
      const iso = normalizeCbuaeDate(String(rec.fixing_date ?? ''));
      const oneMonth = Number(rec.one_month);
      const threeMonth = Number(rec.three_months);
      if (!iso || !isValidRate(oneMonth) || !isValidRate(threeMonth)) continue;

      const overnight = Number(rec.on ?? rec.overnight);
      const oneWeek = Number(rec.one_week);
      const sixMonth = Number(rec.six_months);
      const oneYear = Number(rec.one_year);
      const valueDate = normalizeCbuaeDate(String(rec.value_date ?? '')) || undefined;

      const candidate: Partial<LiveEiborTenors> = {
        asOfDate: iso,
        valueDate,
        baseRatePct: defaultBaseRatePct,
        overnight: isValidRate(overnight) ? round6(overnight) : undefined,
        oneWeek: isValidRate(oneWeek) ? round6(oneWeek) : undefined,
        oneMonth: round6(oneMonth),
        threeMonth: round6(threeMonth),
        sixMonth: isValidRate(sixMonth) ? round6(sixMonth) : undefined,
        oneYear: isValidRate(oneYear) ? round6(oneYear) : undefined,
      };
      if (!best || iso >= best.iso) {
        best = { iso, result: candidate };
      }
    } catch {
      /* ignore non-JSON fragment */
    }
  }

  return best?.result ?? null;
}

/**
 * Parses Doha Bank UAE Treasury Reference Rates HTML table (`UAE – EIBOR` row for 1M, 3M, 6M, 12M).
 */
export function parseDohaBankEiborHtml(
  html: string,
  defaultBaseRatePct = 3.9,
  asOfDateFallback?: string,
): Partial<LiveEiborTenors> | null {
  if (!html || html.length < 40) return null;
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  for (const table of tables) {
    const rows = table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    if (rows.length < 2) continue;
    const headerRow = rows[0];
    if (!headerRow) continue;
    const headers = (headerRow.match(/<t[hd][\s\S]*?<\/t[hd]>/gi) ?? []).map((c) => stripTags(c).toLowerCase());
    const findCol = (patterns: RegExp[]) => headers.findIndex((h) => patterns.some((p) => p.test(h)));
    const idx1m = findCol([/1\s*month/, /\b1\s*m\b/]);
    const idx3m = findCol([/3\s*month/, /\b3\s*m\b/]);
    const idx6m = findCol([/6\s*month/, /\b6\s*m\b/]);
    const idx1y = findCol([/12\s*month/, /1\s*year/, /\b1\s*y\b/]);
    if (idx1m < 0 || idx3m < 0) continue;

    for (let r = 1; r < rows.length; r++) {
      const cells = (rows[r].match(/<t[hd][\s\S]*?<\/t[hd]>/gi) ?? []).map((c) => stripTags(c));
      if (!cells[0] || !/eibor/i.test(cells[0])) continue;
      const numAt = (idx: number) => {
        if (idx < 0 || idx >= cells.length) return NaN;
        const m = /\d+(?:\.\d+)?/.exec(cells[idx].replace(/,/g, ''));
        return m ? Number(m[0]) : NaN;
      };
      const oneMonth = numAt(idx1m);
      const threeMonth = numAt(idx3m);
      if (!isValidRate(oneMonth) || !isValidRate(threeMonth)) continue;
      const sixMonth = numAt(idx6m);
      const oneYear = numAt(idx1y);
      return {
        asOfDate: asOfDateFallback || expectedLatestCbuaeFixingDateDubai(),
        baseRatePct: defaultBaseRatePct,
        oneMonth: round6(oneMonth),
        threeMonth: round6(threeMonth),
        sixMonth: isValidRate(sixMonth) ? round6(sixMonth) : undefined,
        oneYear: isValidRate(oneYear) ? round6(oneYear) : undefined,
      };
    }
  }
  return null;
}

/**
 * Computes the latest weekday fixing date (YYYY-MM-DD, Asia/Dubai) expected from CBUAE.
 * CBUAE publishes daily EIBOR fixings Mon–Fri at ~12:15 PM Dubai GST; before 12:16 PM GST
 * or on UAE weekends (Sat/Sun), the latest expected fixing is the previous weekday.
 */
export function expectedLatestCbuaeFixingDateDubai(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const weekday = get('weekday'); // Mon, Tue, Wed, Thu, Fri, Sat, Sun
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const minutesSinceMidnight = hour * 60 + minute;

  let backDays = 0;
  if (weekday === 'Sat') {
    backDays = 1;
  } else if (weekday === 'Sun') {
    backDays = 2;
  } else if (minutesSinceMidnight < 12 * 60 + 16) {
    backDays = weekday === 'Mon' ? 3 : 1;
  }

  const d = new Date(Date.UTC(year, month - 1, day - backDays));
  return formatValidYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) || now.toISOString().slice(0, 10);
}

function isDubaiFixingWindow(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dubai',
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  return !['Sat', 'Sun'].includes(weekday) && hour >= 12 && hour <= 15;
}

export interface LiveEiborFetchResult {
  ok: boolean;
  live: boolean;
  provider: string;
  source: string;
  eibor?: Partial<LiveEiborTenors>;
  attempts: Array<{ provider: string; status: string }>;
}

/**
 * Multi-source live CBUAE EIBOR fetcher (respects standard HTTP only — zero bot bypasses):
 * 1. Configured licensed enterprise feed (`BW_EIBOR_API_URL` + optional `BW_EIBOR_API_KEY`)
 * 2. TradingEconomics API (`BW_TRADING_ECONOMICS_KEY`)
 * 3. Direct CBUAE public EIBOR surface & table endpoints (`centralbank.ae`)
 * 4. Verified public UAE CBUAE EIBOR mirrors (WayzFinder CSV + FCMB CBUAE JSON + WayzFinder HTML + Doha Bank UAE)
 * 5. Optional custom fallback URL (`BW_EIBOR_FALLBACK_URL`)
 */
export async function fetchLiveCbuaeEibor(prevBaseRatePct = 3.9): Promise<LiveEiborFetchResult> {
  const attempts: Array<{ provider: string; status: string }> = [];

  const tryFetchText = async (
    url: string,
    headers: Record<string, string> = {},
    timeoutMs = 6500,
    rejectRedirects = false,
  ) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'text/csv, application/json, text/html;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent': 'BetterwayMortgagesOS/3.0 (+https://betterwaymortgages.ae)',
          ...headers,
        },
        cache: 'no-store',
        redirect: rejectRedirects ? 'error' : 'follow',
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false as const, status: `HTTP ${res.status}` };
      const text = await res.text();
      return { ok: true as const, text };
    } catch (err: unknown) {
      return {
        ok: false as const,
        status: err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'network error',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const tryParseGenericEibor = (text: string): Partial<LiveEiborTenors> | null => {
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsedJson = parseExternalEiborJson(JSON.parse(trimmed), prevBaseRatePct);
        if (parsedJson && isValidRate(parsedJson.threeMonth)) return parsedJson;
      } catch {
        /* fall through to HTML/CSV parsers */
      }
    }
    return parseCbuaeEiborHtml(text, prevBaseRatePct) ?? parseCbuaeEiborCsv(text, prevBaseRatePct);
  };

  // 1. Licensed Enterprise EIBOR API (LSEG/Refinitiv proxy or custom JSON feed)
  const customUrl = readEnv('BW_EIBOR_API_URL');
  if (customUrl && /^https:\/\//i.test(customUrl)) {
    const apiKey = readEnv('BW_EIBOR_API_KEY');
    const hdrs: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey } : {};
    const res = await tryFetchText(customUrl, hdrs, 6500, true);
    if (res.ok) {
      const parsed = tryParseGenericEibor(res.text);
      if (parsed && isValidRate(parsed.threeMonth)) {
        attempts.push({ provider: 'Licensed Enterprise EIBOR API', status: 'OK' });
        return {
          ok: true,
          live: true,
          provider: 'Licensed Enterprise EIBOR API',
          source: `Live Enterprise EIBOR API (${parsed.asOfDate})`,
          eibor: { ...parsed, source: 'Licensed Enterprise EIBOR Feed', fetchedAtIso: new Date().toISOString() },
          attempts,
        };
      }
      attempts.push({ provider: 'Licensed Enterprise EIBOR API', status: 'Unparseable response' });
    } else {
      attempts.push({ provider: 'Licensed Enterprise EIBOR API', status: res.status });
    }
  }

  // 2. TradingEconomics official API (when key configured)
  const teKey = readEnv('BW_TRADING_ECONOMICS_KEY');
  if (teKey) {
    const teUrl = `https://api.tradingeconomics.com/country/united%20arab%20emirates?c=${encodeURIComponent(teKey)}&f=json`;
    const res = await tryFetchText(teUrl, {}, 6500, true);
    if (res.ok) {
      try {
        const parsed = parseExternalEiborJson(JSON.parse(res.text), prevBaseRatePct);
        if (parsed && isValidRate(parsed.threeMonth)) {
          attempts.push({ provider: 'TradingEconomics UAE EIBOR', status: 'OK' });
          return {
            ok: true,
            live: true,
            provider: 'TradingEconomics',
            source: `TradingEconomics UAE EIBOR (${parsed.asOfDate})`,
            eibor: { ...parsed, source: 'TradingEconomics / CBUAE', fetchedAtIso: new Date().toISOString() },
            attempts,
          };
        }
        attempts.push({ provider: 'TradingEconomics UAE EIBOR', status: 'No 3M EIBOR row' });
      } catch {
        attempts.push({ provider: 'TradingEconomics UAE EIBOR', status: 'Invalid JSON' });
      }
    } else {
      attempts.push({ provider: 'TradingEconomics UAE EIBOR', status: res.status });
    }
  }

  // 3. Direct CBUAE official public endpoints (respectful standard HTTP GET) + Base Rate check
  let liveBaseRatePct = prevBaseRatePct;
  try {
    const mpRes = await tryFetchText(CBUAE_MONETARY_POLICY_URL, {}, 3500);
    if (mpRes.ok) {
      const parsedBase = parseCbuaeBaseRateHtml(mpRes.text);
      if (isValidRate(parsedBase)) {
        liveBaseRatePct = parsedBase;
        attempts.push({ provider: 'CBUAE Monetary Policy Base Rate', status: `OK (${parsedBase}%)` });
      }
    }
  } catch {
    /* non-fatal; retain prevBaseRatePct */
  }

  for (const [label, url] of [
    ['CBUAE Official Surface', CBUAE_SURFACE_URL],
    ['CBUAE Official EIBOR Page', CBUAE_PAGE_URL],
  ] as const) {
    const res = await tryFetchText(url, {}, 4500);
    if (res.ok) {
      const parsed = parseCbuaeEiborHtml(res.text, liveBaseRatePct);
      if (parsed && isValidRate(parsed.threeMonth)) {
        attempts.push({ provider: label, status: 'OK' });
        return {
          ok: true,
          live: true,
          provider: label,
          source: `Central Bank of the UAE Official Fixing (${parsed.asOfDate})`,
          eibor: {
            ...parsed,
            baseRatePct: parsed.baseRatePct ?? liveBaseRatePct,
            source: 'Central Bank of the UAE (centralbank.ae)',
            fetchedAtIso: new Date().toISOString(),
          },
          attempts,
        };
      }
      attempts.push({ provider: label, status: 'HTML parsed without EIBOR table' });
    } else {
      attempts.push({ provider: label, status: res.status });
    }
  }

  // 4. Verified public UAE CBUAE EIBOR mirrors (parallel query; always pick freshest fixing date)
  const [wfCsvRes, fcmbRes] = await Promise.all([
    tryFetchText(WAYZFINDER_EIBOR_CSV_URL, {}, 6500),
    tryFetchText(FCMB_EIBOR_PAGE_URL, {}, 6500),
  ]);

  let bestMirror: { provider: string; eibor: Partial<LiveEiborTenors> } | null = null;

  if (wfCsvRes.ok) {
    const parsed = parseCbuaeEiborCsv(wfCsvRes.text, liveBaseRatePct);
    if (parsed && isValidRate(parsed.threeMonth) && parsed.asOfDate) {
      attempts.push({ provider: 'CBUAE Daily CSV Mirror (WayzFinder)', status: `OK (${parsed.asOfDate})` });
      bestMirror = { provider: 'CBUAE Daily CSV Mirror', eibor: parsed };
    } else {
      attempts.push({ provider: 'CBUAE Daily CSV Mirror (WayzFinder)', status: 'No EIBOR rows' });
    }
  } else {
    attempts.push({ provider: 'CBUAE Daily CSV Mirror (WayzFinder)', status: wfCsvRes.status });
  }

  if (fcmbRes.ok) {
    const parsed = parseFcmbEiborHtml(fcmbRes.text, prevBaseRatePct);
    if (parsed && isValidRate(parsed.threeMonth) && parsed.asOfDate) {
      attempts.push({ provider: 'CBUAE Fixing Mirror (FCMB UAE)', status: `OK (${parsed.asOfDate})` });
      if (!bestMirror || parsed.asOfDate > (bestMirror.eibor.asOfDate || '')) {
        bestMirror = { provider: 'CBUAE Official Mirror (FCMB UAE)', eibor: parsed };
      } else if (parsed.asOfDate === bestMirror.eibor.asOfDate) {
        // Merge official valueDate & full 6-decimal precision without clobbering defined tenors with undefined
        const definedParsed = Object.fromEntries(
          Object.entries(parsed).filter(([, v]) => v !== undefined),
        ) as Partial<LiveEiborTenors>;
        bestMirror = {
          provider: 'CBUAE Verified UAE Mirrors',
          eibor: {
            ...bestMirror.eibor,
            ...definedParsed,
            valueDate: parsed.valueDate || bestMirror.eibor.valueDate,
          },
        };
      }
    } else {
      attempts.push({ provider: 'CBUAE Fixing Mirror (FCMB UAE)', status: 'No EIBOR payload' });
    }
  } else {
    attempts.push({ provider: 'CBUAE Fixing Mirror (FCMB UAE)', status: fcmbRes.status });
  }

  if (bestMirror) {
    return {
      ok: true,
      live: true,
      provider: bestMirror.provider,
      source: `Central Bank of the UAE Official Fixing (${bestMirror.eibor.asOfDate})`,
      eibor: {
        ...bestMirror.eibor,
        source: `Central Bank of the UAE via ${bestMirror.provider}`,
        fetchedAtIso: new Date().toISOString(),
      },
      attempts,
    };
  }

  // Secondary public UAE fallbacks if both primary mirrors were unavailable
  const wfHtmlRes = await tryFetchText(WAYZFINDER_EIBOR_PAGE_URL, {}, 6500);
  if (wfHtmlRes.ok) {
    const parsed = parseCbuaeEiborHtml(wfHtmlRes.text, prevBaseRatePct);
    if (parsed && isValidRate(parsed.threeMonth)) {
      attempts.push({ provider: 'CBUAE HTML Mirror (WayzFinder)', status: `OK (${parsed.asOfDate})` });
      return {
        ok: true,
        live: true,
        provider: 'CBUAE HTML Mirror',
        source: `Central Bank of the UAE Official Fixing (${parsed.asOfDate})`,
        eibor: {
          ...parsed,
          source: 'Central Bank of the UAE via UAE Mirror',
          fetchedAtIso: new Date().toISOString(),
        },
        attempts,
      };
    }
    attempts.push({ provider: 'CBUAE HTML Mirror (WayzFinder)', status: 'No EIBOR table' });
  } else {
    attempts.push({ provider: 'CBUAE HTML Mirror (WayzFinder)', status: wfHtmlRes.status });
  }

  const dohaRes = await tryFetchText(DOHA_BANK_EIBOR_URL, {}, 6500);
  if (dohaRes.ok) {
    const parsed = parseDohaBankEiborHtml(dohaRes.text, prevBaseRatePct);
    if (parsed && isValidRate(parsed.threeMonth)) {
      attempts.push({ provider: 'Doha Bank UAE Reference Rates', status: `OK (${parsed.asOfDate})` });
      return {
        ok: true,
        live: true,
        provider: 'Doha Bank UAE Treasury',
        source: `UAE Bank EIBOR Feed (${parsed.asOfDate})`,
        eibor: {
          ...parsed,
          source: 'CBUAE via Doha Bank UAE Treasury',
          fetchedAtIso: new Date().toISOString(),
        },
        attempts,
      };
    }
    attempts.push({ provider: 'Doha Bank UAE Reference Rates', status: 'No EIBOR row' });
  } else {
    attempts.push({ provider: 'Doha Bank UAE Reference Rates', status: dohaRes.status });
  }

  // 5. Optional custom fallback feed URL
  const fallbackUrl = readEnv('BW_EIBOR_FALLBACK_URL');
  if (fallbackUrl && /^https:\/\//i.test(fallbackUrl)) {
    const res = await tryFetchText(fallbackUrl, {}, 6500, true);
    if (res.ok) {
      const parsed = tryParseGenericEibor(res.text);
      if (parsed && isValidRate(parsed.threeMonth)) {
        attempts.push({ provider: 'Configured EIBOR Fallback Feed', status: 'OK' });
        return {
          ok: true,
          live: true,
          provider: 'Configured EIBOR Fallback Feed',
          source: `Synced CBUAE EIBOR Feed (${parsed.asOfDate})`,
          eibor: { ...parsed, source: 'Configured EIBOR Feed', fetchedAtIso: new Date().toISOString() },
          attempts,
        };
      }
      attempts.push({ provider: 'Configured EIBOR Fallback Feed', status: 'No EIBOR data' });
    } else {
      attempts.push({ provider: 'Configured EIBOR Fallback Feed', status: res.status });
    }
  }

  return {
    ok: false,
    live: false,
    provider: 'Verified CBUAE Snapshot Fallback',
    source: 'Retained verified CBUAE EIBOR snapshot (configure BW_EIBOR_API_URL or push via /api/v1/rates/cron-sync)',
    attempts,
  };
}

export async function fetchLiveAedFx(): Promise<{
  ok: boolean;
  fxPerAed?: Record<'USD' | 'EUR' | 'GBP' | 'SAR' | 'INR', number>;
  source: string;
}> {
  const endpoints = [
    { url: 'https://open.er-api.com/v6/latest/AED', label: 'Live FX Feed (open.er-api.com / AED Base)' },
    { url: 'https://api.exchangerate-api.com/v4/latest/AED', label: 'Live FX Feed (exchangerate-api.com / AED Base)' },
  ];

  for (const ep of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    try {
      const res = await fetch(ep.url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) continue;
      const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
      const r = data?.rates;
      if (r && r.USD && r.EUR && r.GBP && r.SAR && r.INR) {
        return {
          ok: true,
          fxPerAed: {
            USD: Number(r.USD),
            EUR: Number(r.EUR),
            GBP: Number(r.GBP),
            SAR: Number(r.SAR),
            INR: Number(r.INR),
          },
          source: ep.label,
        };
      }
    } catch {
      /* try next FX provider */
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, source: 'Cached CBUAE / Market Fallback' };
}

export async function loadLiveRatesHistory(): Promise<LiveRatesSnapshot[]> {
  try {
    const stored = persistenceAdapter?.loadHistory
      ? await persistenceAdapter.loadHistory()
      : memoryHistory;
    const arr = Array.isArray(stored) ? stored : [];
    if (arr.length > 0) {
      // Ensure baseline fields (oneWeek, valueDate) exist on legacy snapshots,
      // and auto-upgrade the head snapshot's EIBOR when its fixing date is strictly older than our verified CBUAE fixing.
      const base = getDefaultLiveRatesSnapshot();
      let upgradedHead = false;
      const normalized = arr.map((s, idx) => {
        const mergedEibor = { ...base.eibor, ...s.eibor };
        if (idx === 0 && mergedEibor.asOfDate && base.eibor.asOfDate && mergedEibor.asOfDate < base.eibor.asOfDate) {
          upgradedHead = true;
          return {
            ...s,
            eibor: { ...base.eibor },
            source: `${base.eibor.source || 'Central Bank of the UAE'} (${base.eibor.asOfDate}) · ${s.source}`,
          };
        }
        return { ...s, eibor: mergedEibor };
      });
      if (upgradedHead) {
        try {
          await saveLiveRatesHistory(normalized);
          if (normalized[0]) {
            await mirrorRatesToWebsiteAndSettings(normalized[0]);
          }
        } catch {
          /* non-fatal persistence upgrade */
        }
      }
      return normalized;
    }
  } catch {
    /* fall back cleanly */
  }
  return [getDefaultLiveRatesSnapshot()];
}

export interface AutoRefreshEiborResult {
  snapshot: LiveRatesSnapshot;
  history: LiveRatesSnapshot[];
  synced: boolean;
  published: boolean;
  liveResult?: LiveEiborFetchResult;
}

let lastAutoEiborAttemptMs = 0;
let inflightAutoEiborSync: Promise<AutoRefreshEiborResult> | null = null;

export function hasEiborChanged(prev: LiveEiborTenors, next: LiveEiborTenors): boolean {
  return (
    String(next.asOfDate || '') !== String(prev.asOfDate || '') ||
    Number(next.overnight) !== Number(prev.overnight) ||
    Number(next.oneWeek ?? 0) !== Number(prev.oneWeek ?? 0) ||
    Number(next.oneMonth) !== Number(prev.oneMonth) ||
    Number(next.threeMonth) !== Number(prev.threeMonth) ||
    Number(next.sixMonth) !== Number(prev.sixMonth) ||
    Number(next.oneYear) !== Number(prev.oneYear)
  );
}

/** Returns true when a snapshot lacks a live CBUAE sync timestamp, is older than `maxAgeHours`, or lags the latest expected Dubai weekday fixing. */
export function isCbuaeSyncStale(snap: LiveRatesSnapshot, maxAgeHours = 6, nowMs = Date.now()): boolean {
  const expectedDate = expectedLatestCbuaeFixingDateDubai(new Date(nowMs));
  if (!snap.eibor.asOfDate || snap.eibor.asOfDate < expectedDate) return true;
  if (!snap.eibor.fetchedAtIso) return true;
  const fetchedMs = Date.parse(snap.eibor.fetchedAtIso);
  if (!Number.isFinite(fetchedMs)) return true;
  return nowMs - fetchedMs > maxAgeHours * 60 * 60 * 1000;
}

/**
 * Self-healing EIBOR freshness sync:
 * - Zero outbound HTTP when `head.eibor` was synced within `maxAgeHours` (default 6h) AND already matches/exceeds latest expected Dubai weekday CBUAE fixing.
 * - Single-flight deduplicated + smart cooldown (5 min during 12:00–15:59 Dubai GST fixing window, 20 min otherwise).
 * - Never downgrades `asOfDate`. Persists a new immutable snapshot + mirrors to `eibor_snapshot` & website CMS on change.
 */
export async function syncLiveEiborIfStale(options?: {
  force?: boolean;
  actor?: string;
  maxAgeHours?: number;
}): Promise<AutoRefreshEiborResult> {
  const force = Boolean(options?.force);
  const maxAgeHours = options?.maxAgeHours ?? 6;
  const history = await loadLiveRatesHistory();
  const head = history[0] ?? getDefaultLiveRatesSnapshot();

  // Keep automated unit tests deterministic and offline unless explicitly forced
  const isTestEnv = Boolean(readEnv('VITEST') || readEnv('NODE_ENV') === 'test');
  if (isTestEnv && !force) {
    return { snapshot: head, history, synced: false, published: false };
  }

  const isStale = isCbuaeSyncStale(head, maxAgeHours);
  if (!force && !isStale) {
    return { snapshot: head, history, synced: false, published: false };
  }

  const nowMs = Date.now();
  const cooldownMs = isDubaiFixingWindow() ? 5 * 60 * 1000 : 20 * 60 * 1000;
  if (!force && nowMs - lastAutoEiborAttemptMs < cooldownMs) {
    return { snapshot: head, history, synced: false, published: false };
  }

  if (inflightAutoEiborSync) {
    return inflightAutoEiborSync;
  }

  lastAutoEiborAttemptMs = nowMs;
  const run = (async (): Promise<AutoRefreshEiborResult> => {
    try {
      const liveRes = await fetchLiveCbuaeEibor(head.eibor.baseRatePct);
      const nowIso = new Date().toISOString();

      if (!liveRes.ok || !liveRes.live || !liveRes.eibor) {
        return { snapshot: head, history, synced: false, published: false, liveResult: liveRes };
      }

      // Guard against downgrading to an older fixing date
      const incomingDate = liveRes.eibor.asOfDate || head.eibor.asOfDate;
      if (head.eibor.asOfDate && incomingDate && incomingDate < head.eibor.asOfDate) {
        return { snapshot: head, history, synced: true, published: false, liveResult: liveRes };
      }

      const mergedEibor = mergeEiborTenors(head.eibor, {
        ...liveRes.eibor,
        asOfDate: incomingDate,
        fetchedAtIso: nowIso,
      });

      if (!hasEiborChanged(head.eibor, mergedEibor)) {
        const refreshedHead: LiveRatesSnapshot = {
          ...head,
          eibor: mergedEibor,
          source: head.bankOverrides.length > 0 ? head.source : `Live EIBOR (${liveRes.provider})`,
        };
        const nextHistory = [refreshedHead, ...history.slice(1)];
        await saveLiveRatesHistory(nextHistory);
        await saveRatesAutoSyncConfig({
          lastAutoSyncIso: nowIso,
          lastEiborLiveSyncIso: nowIso,
          lastAutoSyncStatus: `Verified live EIBOR (${mergedEibor.asOfDate} · 3M ${mergedEibor.threeMonth}%) via ${liveRes.provider}`,
        });
        await mirrorRatesToWebsiteAndSettings(refreshedHead);
        return {
          snapshot: refreshedHead,
          history: nextHistory,
          synced: true,
          published: false,
          liveResult: liveRes,
        };
      }

      const nextSnap: LiveRatesSnapshot = {
        snapshotId: `SNAP-V${head.version + 1}-${Date.now().toString().slice(-5)}`,
        version: head.version + 1,
        effectiveFromIso: nowIso,
        updatedBy: options?.actor || 'Automated Live EIBOR Sync',
        source: `Live EIBOR (${liveRes.provider})`,
        eibor: mergedEibor,
        fxPerAed: head.fxPerAed,
        bankOverrides: head.bankOverrides,
        note: `Auto-synced CBUAE EIBOR fixing ${mergedEibor.asOfDate} (3M: ${mergedEibor.threeMonth}%). Historical deals unchanged.`,
      };

      const nextHistory = [nextSnap, ...history];
      await saveLiveRatesHistory(nextHistory);
      await saveRatesAutoSyncConfig({
        lastAutoSyncIso: nowIso,
        lastEiborLiveSyncIso: nowIso,
        lastAutoSyncStatus: `Live EIBOR synced (${mergedEibor.asOfDate} · 3M ${mergedEibor.threeMonth}%) via ${liveRes.provider}`,
      });
      await mirrorRatesToWebsiteAndSettings(nextSnap);

      return { snapshot: nextSnap, history: nextHistory, synced: true, published: true, liveResult: liveRes };
    } catch {
      return { snapshot: head, history, synced: false, published: false };
    } finally {
      inflightAutoEiborSync = null;
    }
  })();

  inflightAutoEiborSync = run;
  return run;
}

export const syncLiveCbuaeRates = syncLiveEiborIfStale;

export async function getLatestLiveRatesSnapshot(options?: {
  autoRefreshIfStale?: boolean;
}): Promise<LiveRatesSnapshot> {
  if (options?.autoRefreshIfStale) {
    const res = await syncLiveEiborIfStale({ force: false });
    return res.snapshot;
  }
  const history = await loadLiveRatesHistory();
  return history[0] ?? getDefaultLiveRatesSnapshot();
}

export async function saveLiveRatesHistory(history: LiveRatesSnapshot[]): Promise<boolean> {
  return runLocked('live_rates_history', async () => {
    const trimmed = history.slice(0, 50); // retain last 50 immutable snapshots
    memoryHistory = trimmed;
    if (persistenceAdapter?.saveHistory) {
      try {
        return await persistenceAdapter.saveHistory(trimmed);
      } catch {
        return false;
      }
    }
    return true;
  });
}

export async function loadRatesAutoSyncConfig(): Promise<RatesAutoSyncConfig> {
  const defaultSchedule = '12:30 PM & 2:00 PM Dubai GST (Mon–Fri) + Auto-Fresh';
  const defaultProvider = readEnv('BW_EIBOR_API_URL')
    ? 'Licensed Enterprise EIBOR API + CBUAE'
    : readEnv('BW_TRADING_ECONOMICS_KEY')
      ? 'TradingEconomics + CBUAE'
      : 'Official CBUAE Daily Fixing + Verified UAE Mirrors';
  const defaults: RatesAutoSyncConfig = {
    googleSheetCsvUrl: readEnv('BW_BANK_RATES_SHEET_CSV_URL') || '',
    eiborProviderLabel: defaultProvider,
    dailyCronDubaiGst: defaultSchedule,
  };

  try {
    const stored = persistenceAdapter?.loadAutoSyncConfig
      ? await persistenceAdapter.loadAutoSyncConfig()
      : memoryAutoSyncPatch;
    if (stored && typeof stored === 'object') {
      const legacySchedule = !stored.dailyCronDubaiGst || /11:30 AM/i.test(stored.dailyCronDubaiGst);
      const legacyProvider = !stored.eiborProviderLabel || /11:30 AM/i.test(stored.eiborProviderLabel);
      return {
        ...defaults,
        ...stored,
        dailyCronDubaiGst: legacySchedule ? defaultSchedule : stored.dailyCronDubaiGst!,
        eiborProviderLabel: legacyProvider ? defaultProvider : stored.eiborProviderLabel!,
      };
    }
  } catch {
    /* fallback */
  }
  return defaults;
}

export async function saveRatesAutoSyncConfig(patch: Partial<RatesAutoSyncConfig>): Promise<RatesAutoSyncConfig> {
  return runLocked('live_rates_autosync', async () => {
    const current = await loadRatesAutoSyncConfig();
    const next: RatesAutoSyncConfig = { ...current, ...patch };
    memoryAutoSyncPatch = next;
    if (persistenceAdapter?.saveAutoSyncConfig) {
      try {
        await persistenceAdapter.saveAutoSyncConfig(next);
      } catch {
        /* non-fatal */
      }
    }
    return next;
  });
}

export const LIVE_RATES_DRAFT_PREFIX = 'live_market_rates_draft:';

export async function loadPendingRateDrafts(): Promise<PendingRateDraft[]> {
  try {
    const raw = persistenceAdapter?.loadPendingDrafts
      ? await persistenceAdapter.loadPendingDrafts()
      : memoryDrafts;
    const list = Array.isArray(raw) ? raw.filter((d) => Boolean(d?.id)) : [];
    return [...list].sort((a, b) => String(b.createdAtIso ?? '').localeCompare(String(a.createdAtIso ?? '')));
  } catch {
    return [];
  }
}

export async function savePendingRateDrafts(drafts: PendingRateDraft[]): Promise<boolean> {
  return runLocked('live_rates_drafts', async () => {
    const trimmed = drafts.filter((d) => Boolean(d?.id)).slice(0, 30);
    memoryDrafts = trimmed;
    if (persistenceAdapter?.savePendingDrafts) {
      try {
        return await persistenceAdapter.savePendingDrafts(trimmed);
      } catch {
        return false;
      }
    }
    return true;
  });
}

/**
 * Mirrors the newly published LiveRatesSnapshot to any registered server mirror hook
 * (app_settings.eibor_snapshot, website bank rates, and cache revalidation).
 */
export async function mirrorRatesToWebsiteAndSettings(snapshot: LiveRatesSnapshot): Promise<void> {
  if (!persistenceAdapter?.mirrorSnapshot) return;
  try {
    const resolved = resolveLiveBankMatrix(snapshot.bankOverrides, snapshot.eibor);
    await persistenceAdapter.mirrorSnapshot(snapshot, resolved);
  } catch {
    /* non-fatal mirror */
  }
}
