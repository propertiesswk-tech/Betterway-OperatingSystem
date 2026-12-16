import { useCallback, useEffect, useState } from 'react';
import type { LiveEiborTenors, ResolvedLiveBank } from '@shared/mortgage/live-rates';
import { apiGet, apiPost } from '../lib/api';

export interface LiveMarketEibor extends Partial<LiveEiborTenors> {
  effectiveDate?: string;
  '1w'?: number | null;
  '1m'?: number;
  '3m'?: number;
  '6m'?: number;
  '1y'?: number;
}

export interface LiveMarketRatesPayload {
  ok?: boolean;
  snapshotId?: string;
  version?: number;
  effectiveFromIso?: string;
  source?: 'CBUAE_LIVE' | 'ADMIN_OVERRIDE' | 'BASELINE_CACHE' | string;
  sourceKind?: 'CBUAE_LIVE' | 'ADMIN_OVERRIDE' | 'BASELINE_CACHE';
  sourceLabel?: string;
  sourceUrl?: string;
  fetchedAt?: string;
  isLive?: boolean;
  cbuaeBaseRate?: number;
  cbuaeRules?: {
    regulator: string;
    maxDbrPct: number;
    creditCardLimitMonthlyPct: number;
    stressTestBufferPct: number;
    maxTenureYears: number;
    maxAgeSalaried: number;
    maxAgeSelfEmployed: number;
    earlySettlementCapPct: number;
    earlySettlementCapAed: number;
    dldTransferFeePct: number;
    dldAdminFeeAed: number;
    mortgageRegistrationPct: number;
    mortgageRegistrationAdminAed: number;
    ltvCaps: Record<string, number>;
  };
  eibor?: LiveMarketEibor;
  fxPerAed?: Record<'USD' | 'EUR' | 'GBP' | 'SAR' | 'INR', number>;
  bestFixedPct?: number;
  banks?: ResolvedLiveBank[];
  coreBanks?: ResolvedLiveBank[];
  drafts?: Array<Record<string, any>>;
  autoSyncConfig?: {
    googleSheetCsvUrl?: string;
    dailyCronDubaiGst?: string;
    lastAutoSyncIso?: string;
    lastAutoSyncStatus?: string;
    lastEiborLiveSyncIso?: string;
  };
  synced?: boolean;
  published?: boolean;
  liveResult?: {
    ok?: boolean;
    live?: boolean;
    provider?: string;
    source?: string;
    attempts?: Array<{ provider: string; status: string }>;
  } | null;
}

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedData: LiveMarketRatesPayload | null = null;
let cachedAtMs = 0;
let inflightFetch: Promise<LiveMarketRatesPayload | null> | null = null;
const listeners = new Set<(next: LiveMarketRatesPayload | null) => void>();

function notifyListeners(next: LiveMarketRatesPayload | null) {
  cachedData = next;
  cachedAtMs = next ? Date.now() : 0;
  listeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      /* ignore subscriber errors */
    }
  });
}

async function fetchLiveRatesOnce(forceNetwork = false): Promise<LiveMarketRatesPayload | null> {
  if (!forceNetwork && cachedData && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return cachedData;
  }
  if (!forceNetwork && inflightFetch) {
    return inflightFetch;
  }
  const req = apiGet<LiveMarketRatesPayload>('/api/v1/rates/live')
    .then((res) => {
      if (res) notifyListeners(res);
      return res ?? cachedData;
    })
    .catch(() => cachedData)
    .finally(() => {
      if (inflightFetch === req) inflightFetch = null;
    });
  if (!forceNetwork) inflightFetch = req;
  return req;
}

export function useLiveMarketRates() {
  const [data, setData] = useState<LiveMarketRatesPayload | null>(() => cachedData);
  const [loading, setLoading] = useState<boolean>(() => !cachedData);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onUpdate = (next: LiveMarketRatesPayload | null) => {
      setData(next);
      setLoading(false);
    };
    listeners.add(onUpdate);

    if (!cachedData || Date.now() - cachedAtMs >= CACHE_TTL_MS) {
      setLoading(!cachedData);
      void fetchLiveRatesOnce(false)
        .then((res) => {
          if (res) setData(res);
        })
        .finally(() => setLoading(false));
    } else {
      setData(cachedData);
      setLoading(false);
    }

    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const refresh = useCallback(async (forceSync = false): Promise<LiveMarketRatesPayload | null> => {
    setSyncing(true);
    setError(null);
    try {
      if (forceSync) {
        const synced = await apiPost<LiveMarketRatesPayload>('/api/v1/rates/sync', {});
        if (synced) {
          notifyListeners(synced);
          return synced;
        }
      }
      const fresh = await fetchLiveRatesOnce(true);
      return fresh;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync live CBUAE rates';
      setError(msg);
      return cachedData;
    } finally {
      setSyncing(false);
    }
  }, []);

  const eibor = data?.eibor;
  const eibor3m = typeof eibor?.threeMonth === 'number' ? eibor.threeMonth : typeof eibor?.['3m'] === 'number' ? eibor['3m'] : null;
  const eibor1m = typeof eibor?.oneMonth === 'number' ? eibor.oneMonth : typeof eibor?.['1m'] === 'number' ? eibor['1m'] : null;
  const eibor6m = typeof eibor?.sixMonth === 'number' ? eibor.sixMonth : typeof eibor?.['6m'] === 'number' ? eibor['6m'] : null;
  const eibor1y = typeof eibor?.oneYear === 'number' ? eibor.oneYear : typeof eibor?.['1y'] === 'number' ? eibor['1y'] : null;
  const eiborOn = typeof eibor?.overnight === 'number' ? eibor.overnight : null;
  const eibor1w = typeof eibor?.oneWeek === 'number' ? eibor.oneWeek : typeof eibor?.['1w'] === 'number' ? eibor['1w'] : null;
  const baseRate = typeof data?.cbuaeBaseRate === 'number' ? data.cbuaeBaseRate : typeof eibor?.baseRatePct === 'number' ? eibor.baseRatePct : null;
  const effectiveDate = eibor?.effectiveDate || eibor?.asOfDate || null;

  return {
    data,
    loading,
    syncing,
    error,
    refresh,
    eibor,
    eibor3m,
    eibor1m,
    eibor6m,
    eibor1y,
    eiborOn,
    eibor1w,
    baseRate,
    effectiveDate,
    isLive: Boolean(data?.isLive || data?.sourceKind === 'CBUAE_LIVE' || data?.source === 'CBUAE_LIVE'),
    sourceKind: (data?.sourceKind || data?.source || 'BASELINE_CACHE') as 'CBUAE_LIVE' | 'ADMIN_OVERRIDE' | 'BASELINE_CACHE',
    sourceUrl: data?.sourceUrl || 'https://www.centralbank.ae/en/forex-eibor/eibor-rates/',
    fetchedAt: data?.fetchedAt || eibor?.fetchedAtIso || data?.effectiveFromIso || null,
    banks: data?.banks ?? [],
  };
}
