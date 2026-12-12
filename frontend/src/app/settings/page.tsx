'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  KeyRound,
  Loader2,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { OnboardingModal } from '@/components/OnboardingModal';
import { SkeletonRows } from '@/components/States';
import { useToast } from '@/components/ToastProvider';
import { BlueprintPill, SpotlightCard } from '@/components/ui/GlassPrimitives';
import {
  apiFetch,
  LlmProviderId,
  PublicLlmSettings,
  TestProviderResponse,
} from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';

const PROVIDER_META: Record<
  LlmProviderId,
  { name: string; description: string; placeholder: string; hasBaseUrl?: boolean }
> = {
  gemini: {
    name: 'Google Gemini',
    description: 'Fast multimodal JSON extraction (e.g. gemini-2.5-flash).',
    placeholder: 'AIza...',
  },
  openai: {
    name: 'OpenAI',
    description: 'Structured JSON extraction via GPT-4o / GPT-4o-mini.',
    placeholder: 'sk-...',
  },
  anthropic: {
    name: 'Anthropic Claude',
    description: 'High-precision financial extraction (e.g. claude-3-5-sonnet-latest).',
    placeholder: 'sk-ant-...',
  },
  groq: {
    name: 'Groq',
    description: 'Ultra-fast Llama 3.3 inference via Groq API.',
    placeholder: 'gsk_...',
  },
  openai_compatible: {
    name: 'OpenAI-Compatible (Ollama / OpenRouter / vLLM)',
    description: 'Connect to local Ollama, LM Studio, vLLM, DeepSeek, or OpenRouter.',
    placeholder: 'Optional API key',
    hasBaseUrl: true,
  },
  heuristic: {
    name: 'Offline Heuristic Engine',
    description: 'Built-in deterministic extractor — zero external calls, zero API cost.',
    placeholder: '',
  },
};

export default function SettingsPage() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<PublicLlmSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [defaultProvider, setDefaultProvider] = useState<'auto' | LlmProviderId>('auto');
  const [embeddingProvider, setEmbeddingProvider] = useState<
    'local_hash' | 'openai' | 'gemini' | 'openai_compatible'
  >('local_hash');
  const [fallbackOrder, setFallbackOrder] = useState<LlmProviderId[]>([
    'anthropic',
    'openai',
    'gemini',
    'groq',
    'openai_compatible',
    'heuristic',
  ]);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});
  const [baseUrlDraft, setBaseUrlDraft] = useState('');
  const [ocrLanguage, setOcrLanguage] = useState('eng');
  const [validationTolerance, setValidationTolerance] = useState('0.01');
  const [lowConfidenceThreshold, setLowConfidenceThreshold] = useState(0.75);

  const [testingId, setTestingId] = useState<LlmProviderId | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestProviderResponse>>({});
  const [clearTarget, setClearTarget] = useState<LlmProviderId | null>(null);
  const [clearing, setClearing] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<PublicLlmSettings>('/settings/llm');
      setSettings(res);
      setDefaultProvider(res.defaultProvider);
      setEmbeddingProvider(res.embeddingProvider);
      setFallbackOrder(res.fallbackOrder);
      if (res.ocrLanguage) setOcrLanguage(res.ocrLanguage);
      if (res.validationTolerance) setValidationTolerance(res.validationTolerance);
      if (typeof res.lowConfidenceThreshold === 'number') {
        setLowConfidenceThreshold(res.lowConfidenceThreshold);
      }
      const nextModels: Record<string, string> = {};
      for (const p of res.providers) {
        nextModels[p.id] = p.model || '';
        if (p.id === 'openai_compatible') {
          setBaseUrlDraft(p.baseUrl || '');
        }
      }
      setModelDrafts(nextModels);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const moveFallback = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fallbackOrder.length) return;
    const copy = [...fallbackOrder];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setFallbackOrder(copy);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const providersPayload: Record<
        string,
        { apiKey?: string; model?: string; baseUrl?: string }
      > = {};
      for (const id of Object.keys(PROVIDER_META) as LlmProviderId[]) {
        if (id === 'heuristic') continue;
        const entry: { apiKey?: string; model?: string; baseUrl?: string } = {};
        if (keyDrafts[id]?.trim()) entry.apiKey = keyDrafts[id].trim();
        if (modelDrafts[id] !== undefined) entry.model = modelDrafts[id].trim();
        if (id === 'openai_compatible') entry.baseUrl = baseUrlDraft.trim();
        providersPayload[id] = entry;
      }

      const updated = await apiFetch<PublicLlmSettings>('/settings/llm', {
        method: 'PUT',
        body: JSON.stringify({
          defaultProvider,
          embeddingProvider,
          fallbackOrder,
          ocrLanguage,
          validationTolerance,
          lowConfidenceThreshold,
          onboardingCompleted: true,
          providers: providersPayload,
        }),
      });
      setSettings(updated);
      setKeyDrafts({});
      pushToast({
        tone: 'ok',
        message: 'LLM settings saved & encrypted. Changes apply immediately to new jobs.',
      });
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      pushToast({ tone: 'er', message: `Failed to save settings: ${msg}` });
    } finally {
      setSaving(false);
    }
  };

  const handleTestProvider = async (id: LlmProviderId) => {
    setTestingId(id);
    try {
      const res = await apiFetch<TestProviderResponse>('/settings/llm/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: id,
          ...(keyDrafts[id]?.trim() ? { apiKey: keyDrafts[id].trim() } : {}),
          ...(modelDrafts[id]?.trim() ? { model: modelDrafts[id].trim() } : {}),
          ...(id === 'openai_compatible' && baseUrlDraft.trim()
            ? { baseUrl: baseUrlDraft.trim() }
            : {}),
        }),
      });
      setTestResults((prev) => ({ ...prev, [id]: res }));
      pushToast({
        tone: res.ok ? 'ok' : 'er',
        message: res.message,
      });
    } catch (err) {
      const msg = (err as Error).message;
      setTestResults((prev) => ({
        ...prev,
        [id]: { ok: false, provider: id, model: modelDrafts[id] || '', latency_ms: 0, message: msg },
      }));
      pushToast({ tone: 'er', message: msg });
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmClearKey = async () => {
    if (!clearTarget) return;
    setClearing(true);
    try {
      const updated = await apiFetch<PublicLlmSettings>(`/settings/llm/${clearTarget}`, {
        method: 'DELETE',
      });
      setSettings(updated);
      setKeyDrafts((prev) => {
        const next = { ...prev };
        delete next[clearTarget];
        return next;
      });
      if (clearTarget === 'openai_compatible') setBaseUrlDraft('');
      pushToast({
        tone: 'ok',
        message: `Removed saved UI credentials for ${PROVIDER_META[clearTarget].name}.`,
      });
      setClearTarget(null);
    } catch (err) {
      pushToast({ tone: 'er', message: (err as Error).message });
    } finally {
      setClearing(false);
    }
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-6 ll-fade-up">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <BlueprintPill>AES-256-GCM Encrypted</BlueprintPill>
            <h1 className="font-display font-bold text-3xl md:text-4xl mt-2 text-ink">
              AI Providers &amp; <span className="ll-bp-gradient">Credentials</span>
            </h1>
            <p className="text-sm text-ink2 mt-1.5 max-w-[660px]">
              Manage LLM API keys, default models, fallback order, and search embeddings. Keys are encrypted at rest with AES-256-GCM and apply immediately without restarting containers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {settings?.updatedAt && (
              <span className="font-mono text-xs text-mute">
                Saved {formatRelativeTime(settings.updatedAt)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="ll-btn h-10 text-xs"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Setup wizard
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleSave()}
              className="ll-btn ll-btn-primary h-10 text-xs"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm font-medium flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button type="button" onClick={() => void load()} className="ll-btn h-8 px-3 text-xs">
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="ll-card p-6">
            <SkeletonRows rows={5} />
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-6">
            {/* Global Routing & Embeddings Card */}
            <section className="ll-card p-5 md:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-xl">Routing &amp; Search Embeddings</h2>
                  <p className="text-xs text-mute mt-0.5">
                    Choose the default provider used when uploading documents (can still be overridden per batch).
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-ok-bg text-ok text-xs font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  AES-256-GCM encrypted at rest
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="default-provider-select" className="ll-lbl block mb-1.5">
                    Default Extraction Provider
                  </label>
                  <select
                    id="default-provider-select"
                    value={defaultProvider}
                    onChange={(e) => setDefaultProvider(e.target.value as 'auto' | LlmProviderId)}
                    className="ll-input h-11 px-3 text-sm"
                  >
                    <option value="auto">Auto (use fallback chain below)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="groq">Groq</option>
                    <option value="openai_compatible">OpenAI-Compatible (Ollama / OpenRouter / vLLM)</option>
                    <option value="heuristic">Offline Heuristic (Zero API Cost)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="embedding-provider-select" className="ll-lbl block mb-1.5">
                    Semantic Search Embedding Provider
                  </label>
                  <select
                    id="embedding-provider-select"
                    value={embeddingProvider}
                    onChange={(e) =>
                      setEmbeddingProvider(
                        e.target.value as 'local_hash' | 'openai' | 'gemini' | 'openai_compatible',
                      )
                    }
                    className="ll-input h-11 px-3 text-sm"
                  >
                    <option value="local_hash">Local Hash (Offline, 384-dim, Free)</option>
                    <option value="gemini">Google Gemini Embeddings (uses Gemini key)</option>
                    <option value="openai">OpenAI Embeddings (uses OpenAI key)</option>
                    <option value="openai_compatible">OpenAI-Compatible Embeddings</option>
                  </select>
                </div>
              </div>

              {/* V2.0 OCR & Financial Validation Tuning */}
              <div className="pt-4 border-t border-line grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ocr-lang-select" className="ll-lbl block mb-1.5">
                    OCR Language Pack
                  </label>
                  <select
                    id="ocr-lang-select"
                    value={ocrLanguage}
                    onChange={(e) => setOcrLanguage(e.target.value)}
                    className="ll-input h-11 px-3 text-sm"
                  >
                    <option value="eng">English (eng)</option>
                    <option value="eng+ben">English + Bengali (eng+ben)</option>
                    <option value="eng+deu">English + German (eng+deu)</option>
                    <option value="eng+fra">English + French (eng+fra)</option>
                    <option value="eng+ara">English + Arabic (eng+ara)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="val-tolerance-input" className="ll-lbl block mb-1.5">
                    Decimal Validation Tolerance
                  </label>
                  <input
                    id="val-tolerance-input"
                    type="text"
                    inputMode="decimal"
                    value={validationTolerance}
                    onChange={(e) => setValidationTolerance(e.target.value)}
                    placeholder="0.01"
                    className="ll-input h-11 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="conf-threshold-input" className="ll-lbl block mb-1.5">
                    Review Confidence Threshold ({Math.round(lowConfidenceThreshold * 100)}%)
                  </label>
                  <input
                    id="conf-threshold-input"
                    type="range"
                    min="0.50"
                    max="0.95"
                    step="0.05"
                    value={lowConfidenceThreshold}
                    onChange={(e) => setLowConfidenceThreshold(Number(e.target.value))}
                    className="w-full h-11 accent-accent cursor-pointer"
                  />
                </div>
              </div>

              {/* Fallback Chain Reordering */}
              <div className="space-y-2">
                <div className="ll-lbl">Auto mode fallback order (top priority first)</div>
                <div className="flex flex-wrap gap-2">
                  {fallbackOrder.map((pid, idx) => (
                    <div
                      key={pid}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-chip border border-line text-xs font-medium text-ink"
                    >
                      <span className="font-mono ll-num text-mute">{idx + 1}.</span>
                      <span>{PROVIDER_META[pid].name.split(' (')[0]}</span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveFallback(idx, -1)}
                        aria-label={`Move ${PROVIDER_META[pid].name} earlier`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-hover disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === fallbackOrder.length - 1}
                        onClick={() => moveFallback(idx, 1)}
                        aria-label={`Move ${PROVIDER_META[pid].name} later`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-full hover:bg-hover disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Provider Credential Cards */}
            <section className="space-y-3">
              <div className="ll-lbl">Provider API Keys &amp; Models</div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(settings?.providers || []).map((prov) => {
                  const meta = PROVIDER_META[prov.id];
                  const testRes = testResults[prov.id];
                  const isHeuristic = prov.id === 'heuristic';
                  return (
                    <SpotlightCard key={prov.id} className="p-5 space-y-3.5 flex flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-7 h-7 rounded-lg ll-neo-well flex items-center justify-center text-accent-text shrink-0">
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                            <h3 className="font-display font-bold text-lg text-ink">{meta.name}</h3>
                          </div>
                          <p className="text-xs text-ink2 mt-0.5">{meta.description}</p>
                        </div>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            prov.configured
                              ? 'bg-ok-bg text-ok'
                              : 'bg-chip text-mute'
                          }`}
                        >
                          {prov.source === 'ui'
                            ? `Saved · ${prov.maskedKey || 'URL'}`
                            : prov.source === 'env'
                              ? 'Configured (.env)'
                              : prov.source === 'builtin'
                                ? 'Always ready'
                                : 'Not configured'}
                        </span>
                      </div>

                      {!isHeuristic && (
                        <div className="space-y-3">
                          {meta.hasBaseUrl && (
                            <div>
                              <label htmlFor={`base-${prov.id}`} className="ll-lbl block mb-1">
                                Base URL
                              </label>
                              <input
                                id={`base-${prov.id}`}
                                type="url"
                                value={baseUrlDraft}
                                onChange={(e) => setBaseUrlDraft(e.target.value)}
                                placeholder="http://host.docker.internal:11434/v1"
                                className="ll-input h-10 px-3 text-xs font-mono"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor={`key-${prov.id}`} className="ll-lbl block mb-1">
                                API Key {prov.source === 'ui' ? '(enter to replace)' : ''}
                              </label>
                              <input
                                id={`key-${prov.id}`}
                                type="password"
                                autoComplete="off"
                                value={keyDrafts[prov.id] || ''}
                                onChange={(e) =>
                                  setKeyDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                                }
                                placeholder={
                                  prov.source === 'ui'
                                    ? `Saved (${prov.maskedKey || 'configured'})`
                                    : meta.placeholder
                                }
                                className="ll-input h-10 px-3 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label htmlFor={`model-${prov.id}`} className="ll-lbl block mb-1">
                                Default Model
                              </label>
                              <input
                                id={`model-${prov.id}`}
                                type="text"
                                value={modelDrafts[prov.id] ?? prov.model}
                                onChange={(e) =>
                                  setModelDrafts((prev) => ({ ...prev, [prov.id]: e.target.value }))
                                }
                                className="ll-input h-10 px-3 text-xs font-mono"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {testRes && (
                        <div
                          role="status"
                          className={`rounded-btn px-3 py-2 text-xs font-medium flex items-start gap-2 ${
                            testRes.ok ? 'bg-ok-bg text-ok' : 'bg-er-bg text-er-strong'
                          }`}
                        >
                          {testRes.ok ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          )}
                          <span>{testRes.message}</span>
                        </div>
                      )}

                      <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line">
                        <button
                          type="button"
                          disabled={testingId === prov.id}
                          onClick={() => void handleTestProvider(prov.id)}
                          className="ll-btn h-9 px-3 text-xs"
                        >
                          {testingId === prov.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <PlugZap className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {testingId === prov.id ? 'Testing…' : 'Test connection'}
                        </button>
                        {prov.source === 'ui' && (
                          <button
                            type="button"
                            onClick={() => setClearTarget(prov.id)}
                            className="ll-btn h-9 px-3 text-xs border-er text-er hover:bg-er-bg"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Remove key
                          </button>
                        )}
                      </div>
                    </SpotlightCard>
                  );
                })}
              </div>
            </section>

            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="ll-btn ll-btn-primary h-11 px-6">
                <Save className="w-4 h-4" aria-hidden="true" />
                {saving ? 'Saving settings…' : 'Save all settings'}
              </button>
            </div>
          </form>
        )}

        <ConfirmDialog
          open={Boolean(clearTarget)}
          title={`Remove saved ${clearTarget ? PROVIDER_META[clearTarget].name : ''} credentials?`}
          description="This deletes the encrypted API key saved via Settings. If an environment variable is set in .env, Ledgerlens will fall back to it; otherwise the provider will be marked unconfigured."
          confirmLabel="Remove saved key"
          cancelLabel="Cancel"
          destructive
          busy={clearing}
          onConfirm={handleConfirmClearKey}
          onCancel={() => setClearTarget(null)}
        />

        {wizardOpen && (
          <OnboardingModal
            forceOpen
            onClose={() => {
              setWizardOpen(false);
              void load();
            }}
          />
        )}
      </div>
    </AppShell>
  );
}
