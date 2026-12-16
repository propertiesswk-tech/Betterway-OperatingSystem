import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  CheckCircle2,
  Cpu,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiGet, apiPost, apiPut } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { ActionButton, SectionCard, StatusBadge } from '../../ui/kit';

export interface AiOmniProviderView {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  configured: boolean;
  selectedModel: string;
  defaultModel: string;
  models: string[];
  supportsCustomModel: boolean;
  requiresBaseUrl: boolean;
  keySource?: 'db' | 'env' | 'none';
  maskedKey?: string;
  hasSavedKey?: boolean;
  customBaseUrl?: string;
}

export interface AiOmniTaskDef {
  key: string;
  label: string;
  description: string;
}

export interface AiOmniApiResponse {
  ok?: boolean;
  isAdmin?: boolean;
  piiShieldActive?: boolean;
  configuredCount?: number;
  primaryProvider?: string | null;
  providers?: AiOmniProviderView[];
  routeOrder?: string[];
  taskRouting?: Record<string, { provider?: string; model?: string }>;
  tasks?: AiOmniTaskDef[];
}

interface ProviderDraft {
  apiKey: string;
  clearKey: boolean;
  model: string;
  customModel: string;
  baseUrl: string;
}

interface TestResult {
  ok: boolean;
  latencyMs: number;
  reply?: string;
  error?: string;
  model?: string;
}

export function AiOmniRouteStudio() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [providers, setProviders] = useState<AiOmniProviderView[]>([]);
  const [tasks, setTasks] = useState<AiOmniTaskDef[]>([]);
  const [routeOrder, setRouteOrder] = useState<string[]>([]);
  const [taskRouting, setTaskRouting] = useState<Record<string, { provider?: string; model?: string }>>({});
  const [drafts, setDrafts] = useState<Record<string, ProviderDraft>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  function hydrate(res: AiOmniApiResponse) {
    const provs = Array.isArray(res.providers) ? res.providers : [];
    setIsAdmin(Boolean(res.isAdmin));
    setProviders(provs);
    setTasks(Array.isArray(res.tasks) ? res.tasks : []);
    setRouteOrder(Array.isArray(res.routeOrder) ? res.routeOrder : provs.map((p) => p.id));
    setTaskRouting(res.taskRouting && typeof res.taskRouting === 'object' ? res.taskRouting : {});
    const nextDrafts: Record<string, ProviderDraft> = {};
    for (const p of provs) {
      const isPreset = p.models.includes(p.selectedModel);
      nextDrafts[p.id] = {
        apiKey: '',
        clearKey: false,
        model: isPreset ? p.selectedModel : '__custom__',
        customModel: isPreset ? '' : p.selectedModel || '',
        baseUrl: p.customBaseUrl || '',
      };
    }
    setDrafts(nextDrafts);
  }

  async function load() {
    setLoading(true);
    try {
      const res = await apiGet<AiOmniApiResponse>('/api/integrations/ai-omni');
      if (res) hydrate(res);
    } catch {
      /* ignore if restricted */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function updateDraft(id: string, patch: Partial<ProviderDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? { apiKey: '', clearKey: false, model: '', customModel: '', baseUrl: '' }), ...patch },
    }));
  }

  function effectiveModelFor(p: AiOmniProviderView): string {
    const d = drafts[p.id];
    if (!d) return p.selectedModel || p.defaultModel;
    if (d.model === '__custom__') return d.customModel.trim() || p.defaultModel;
    return d.model || p.defaultModel;
  }

  function moveRoute(index: number, delta: -1 | 1) {
    setRouteOrder((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return next;
    });
  }

  async function saveConfig() {
    setSaving(true);
    try {
      const providersPayload: Record<string, { apiKey?: string; clearKey?: boolean; model?: string; baseUrl?: string }> = {};
      for (const p of providers) {
        const d = drafts[p.id];
        if (!d) continue;
        providersPayload[p.id] = {
          ...(d.clearKey ? { clearKey: true } : d.apiKey.trim() ? { apiKey: d.apiKey.trim() } : {}),
          model: effectiveModelFor(p),
          ...(p.requiresBaseUrl ? { baseUrl: d.baseUrl.trim() } : {}),
        };
      }
      const res = await apiPut<AiOmniApiResponse>('/api/integrations/ai-omni', {
        providers: providersPayload,
        routeOrder,
        taskRouting,
      });
      if (res) hydrate(res);
      toast.success('AI Omni-Router configuration saved & keys encrypted (AES-256-GCM)');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function testProvider(p: AiOmniProviderView) {
    setTestingId(p.id);
    try {
      const d = drafts[p.id];
      const res = await apiPost<TestResult>('/api/integrations/ai-omni/test', {
        provider: p.id,
        model: effectiveModelFor(p),
        apiKey: d?.apiKey?.trim() || undefined,
        baseUrl: p.requiresBaseUrl ? d?.baseUrl?.trim() || undefined : undefined,
      });
      if (res) {
        setTestResults((prev) => ({ ...prev, [p.id]: res }));
        if (res.ok) {
          toast.success(`${p.label} connected cleanly (${res.latencyMs}ms)`);
        } else {
          toast.error(res.error || `${p.label} connection test failed`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test request failed';
      setTestResults((prev) => ({ ...prev, [p.id]: { ok: false, latencyMs: 0, error: msg } }));
      toast.error(err);
    } finally {
      setTestingId(null);
    }
  }

  const configuredCount = providers.filter((p) => p.configured).length;
  const byId = new Map(providers.map((p) => [p.id, p]));

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[#0E6954]" />
          <span>AI Models &amp; Omni-Route Studio (7 Providers)</span>
        </span>
      }
      subtitle="Configure OpenAI, Anthropic Claude, Google Gemini, OpenRouter, Groq, Perplexity, or any custom OpenAI-compatible Omni-Route gateway. All keys AES-256-GCM encrypted & protected by mandatory UAE PDPL PII Shield."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={configuredCount > 0 ? 'ACTIVE' : 'PENDING'}
            label={configuredCount > 0 ? `${configuredCount} Provider${configuredCount > 1 ? 's' : ''} Live` : 'Local CBUAE Fallback'}
          />
          <ActionButton variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
            Reload
          </ActionButton>
        </div>
      }
    >
      <div className="space-y-5 text-xs" data-testid="ai-omni-studio">
        {/* PDPL Privacy Guarantee Strip */}
        <div className="p-3 rounded-xl bg-[#070E1A] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#D7B158] shrink-0" />
            <span className="text-[11.5px]">
              <strong>Mandatory UAE PDPL Decree-Law 45/2021 PII Shield:</strong> Emirates IDs, IBANs, phone numbers &amp; emails are automatically stripped before any prompt leaves Betterway OS.
            </span>
          </div>
          <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-[#0E6954] text-white shrink-0">
            AES-256-GCM Encrypted Vault
          </span>
        </div>

        {loading && providers.length === 0 ? (
          <div className="p-4 text-center opacity-70">Loading AI Omni-Router providers…</div>
        ) : (
          <>
            {/* 7 Provider Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {providers.map((p) => {
                const d = drafts[p.id] ?? { apiKey: '', clearKey: false, model: p.defaultModel, customModel: '', baseUrl: '' };
                const tRes = testResults[p.id];
                const isCustomModelSelected = d.model === '__custom__';
                return (
                  <div
                    key={p.id}
                    data-testid={`ai-provider-card-${p.id}`}
                    className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
                      p.configured
                        ? 'border-[#0E6954]/45 bg-[#EDF7F4]/45 dark:bg-[#08392d]/25'
                        : 'border-[var(--bwos-border,rgba(7,14,26,0.12))] bg-[var(--bwos-surface-2,#F6F4EF)]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm flex items-center gap-1.5">
                          <Bot className="w-4 h-4 text-[#0E6954] shrink-0" />
                          <span className="truncate">{p.label}</span>
                        </div>
                        <p className="text-[11px] opacity-75 mt-0.5">{p.description}</p>
                      </div>
                      <StatusBadge
                        status={p.configured ? 'ACTIVE' : 'PENDING'}
                        label={p.configured ? 'Configured' : 'Not Configured'}
                      />
                    </div>

                    {isAdmin ? (
                      <div className="space-y-2.5">
                        {p.requiresBaseUrl && (
                          <div>
                            <label className="block font-semibold text-[11px] mb-1">
                              HTTPS Omni-Route Base URL (OpenAI-compatible)
                            </label>
                            <input
                              type="url"
                              value={d.baseUrl}
                              onChange={(e) => updateDraft(p.id, { baseUrl: e.target.value })}
                              placeholder="https://router.yourdomain.com/v1"
                              className="w-full h-9 px-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                            />
                          </div>
                        )}

                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                            <label className="font-semibold text-[11px] inline-flex items-center gap-1">
                              <KeyRound className="w-3 h-3 text-[#D7B158]" />
                              API Key
                              {p.maskedKey && !d.clearKey && (
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#070E1A] text-[#ECD9A2]">
                                  {p.maskedKey}
                                </span>
                              )}
                              {p.keySource === 'env' && (
                                <span className="text-[10px] text-[#0E6954]">(env)</span>
                              )}
                            </label>
                            {p.hasSavedKey && (
                              <button
                                type="button"
                                onClick={() => updateDraft(p.id, { clearKey: !d.clearKey, apiKey: '' })}
                                className={`inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer ${
                                  d.clearKey ? 'text-rose-600 underline' : 'opacity-70 hover:opacity-100'
                                }`}
                              >
                                <Trash2 className="w-3 h-3" />
                                {d.clearKey ? 'Will Remove Key' : 'Clear Key'}
                              </button>
                            )}
                          </div>
                          <input
                            type="password"
                            autoComplete="new-password"
                            disabled={d.clearKey}
                            value={d.apiKey}
                            onChange={(e) => updateDraft(p.id, { apiKey: e.target.value, clearKey: false })}
                            placeholder={
                              d.clearKey
                                ? 'Key marked for removal on Save'
                                : p.configured
                                  ? 'Leave blank to preserve saved encrypted key'
                                  : 'Paste API key (encrypted on save)'
                            }
                            className="w-full h-9 px-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))] disabled:opacity-50"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block font-semibold text-[11px] mb-1">Primary Model</label>
                            <select
                              value={d.model}
                              onChange={(e) => updateDraft(p.id, { model: e.target.value })}
                              className="w-full h-9 px-2.5 rounded-xl text-[11.5px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                            >
                              {p.models.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                              {p.supportsCustomModel && <option value="__custom__">+ Custom Model ID…</option>}
                            </select>
                          </div>
                          {isCustomModelSelected ? (
                            <div>
                              <label className="block font-semibold text-[11px] mb-1">Custom Model ID</label>
                              <input
                                type="text"
                                value={d.customModel}
                                onChange={(e) => updateDraft(p.id, { customModel: e.target.value })}
                                placeholder="e.g. deepseek/deepseek-r1"
                                className="w-full h-9 px-2.5 rounded-xl font-mono text-[11px] bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.14))]"
                              />
                            </div>
                          ) : (
                            <div className="flex items-end">
                              <ActionButton
                                variant="secondary"
                                size="sm"
                                loading={testingId === p.id}
                                icon={<Zap className="w-3.5 h-3.5 text-[#D7B158]" />}
                                onClick={() => void testProvider(p)}
                                data-testid={`ai-test-${p.id}`}
                              >
                                Test Connection
                              </ActionButton>
                            </div>
                          )}
                        </div>

                        {isCustomModelSelected && (
                          <div>
                            <ActionButton
                              variant="secondary"
                              size="sm"
                              loading={testingId === p.id}
                              icon={<Zap className="w-3.5 h-3.5 text-[#D7B158]" />}
                              onClick={() => void testProvider(p)}
                              data-testid={`ai-test-${p.id}`}
                            >
                              Test Connection
                            </ActionButton>
                          </div>
                        )}

                        {tRes && (
                          <div
                            className={`p-2 rounded-xl border text-[11px] flex items-start gap-1.5 ${
                              tRes.ok
                                ? 'bg-[#EDF7F4] border-[#c5e4da] text-[#0A4A3E]'
                                : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-500/30 dark:text-rose-200'
                            }`}
                          >
                            {tRes.ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0E6954]" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                            )}
                            <div className="min-w-0 break-words">
                              {tRes.ok ? (
                                <>
                                  <strong>OK · {tRes.latencyMs}ms</strong> — {tRes.reply || 'Connected'}
                                </>
                              ) : (
                                <>
                                  <strong>Failed</strong> — {tRes.error}
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] opacity-75">
                        Active model: <strong className="font-mono">{p.selectedModel}</strong> (Owner/Admin manages API keys)
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Omni-Route Priority Chain + Task Routing Panel */}
            {isAdmin && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-[var(--bwos-border,rgba(7,14,26,0.1))]">
                <div className="lg:col-span-5 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)]/70 p-3.5 space-y-2.5">
                  <div>
                    <h3 className="font-bold text-sm flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#D7B158]" />
                      Omni-Route Failover Priority Chain
                    </h3>
                    <p className="text-[11px] opacity-75">
                      Primary provider runs first; rate-limits or 5xx errors automatically fail over down the chain.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {routeOrder.map((id, idx) => {
                      const p = byId.get(id);
                      if (!p) return null;
                      return (
                        <div
                          key={id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                idx === 0 ? 'bg-[#070E1A] text-[#D7B158]' : 'bg-black/8 dark:bg-white/10'
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <span className="font-semibold truncate">{p.label}</span>
                            {p.configured && (
                              <span className="size-2 rounded-full bg-[#0E6954] shrink-0" title="Configured" />
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveRoute(idx, -1)}
                              aria-label={`Move ${p.label} up`}
                              className="p-1 rounded hover:bg-black/8 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === routeOrder.length - 1}
                              onClick={() => moveRoute(idx, 1)}
                              aria-label={`Move ${p.label} down`}
                              className="p-1 rounded hover:bg-black/8 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-7 rounded-2xl border border-[var(--bwos-border,rgba(7,14,26,0.1))] bg-[var(--bwos-surface-2,#F6F4EF)]/70 p-3.5 space-y-2.5">
                  <div>
                    <h3 className="font-bold text-sm">Task-Specific Model Routing</h3>
                    <p className="text-[11px] opacity-75">
                      Optionally pin specialized models per workflow task (e.g., Claude for Document Drafting, Groq for Fast Chat).
                    </p>
                  </div>
                  <div className="space-y-2">
                    {tasks.map((t) => {
                      const cur = taskRouting[t.key] ?? {};
                      const selectedProv = cur.provider ? byId.get(cur.provider) : null;
                      return (
                        <div
                          key={t.key}
                          className="p-2.5 rounded-xl bg-[var(--bwos-surface,#FFFFFF)] border border-[var(--bwos-border,rgba(7,14,26,0.08))] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                        >
                          <div className="sm:col-span-5 min-w-0">
                            <div className="font-bold truncate">{t.label}</div>
                            <div className="text-[10.5px] opacity-70 truncate">{t.description}</div>
                          </div>
                          <div className="sm:col-span-4">
                            <select
                              value={cur.provider || ''}
                              onChange={(e) =>
                                setTaskRouting((prev) => ({
                                  ...prev,
                                  [t.key]: { ...prev[t.key], provider: e.target.value, model: '' },
                                }))
                              }
                              className="w-full h-8 px-2 rounded-lg text-[11px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))]"
                            >
                              <option value="">Auto Omni-Route Chain</option>
                              {providers.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label} {p.configured ? '●' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              value={cur.model || ''}
                              disabled={!cur.provider}
                              onChange={(e) =>
                                setTaskRouting((prev) => ({
                                  ...prev,
                                  [t.key]: { ...prev[t.key], model: e.target.value },
                                }))
                              }
                              placeholder={selectedProv ? selectedProv.selectedModel : 'Default model'}
                              className="w-full h-8 px-2 rounded-lg font-mono text-[10.5px] bg-[var(--bwos-surface-2,#F6F4EF)] border border-[var(--bwos-border,rgba(7,14,26,0.12))] disabled:opacity-45"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <ActionButton
                  variant="primary"
                  size="sm"
                  loading={saving}
                  icon={<Save className="w-3.5 h-3.5" />}
                  onClick={() => void saveConfig()}
                  data-testid="ai-omni-save-btn"
                >
                  Save Omni-Route Config
                </ActionButton>
              </div>
            )}
          </>
        )}
      </div>
    </SectionCard>
  );
}
