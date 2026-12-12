'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, PlugZap, Sparkles, XCircle } from 'lucide-react';
import {
  apiFetch,
  LlmProviderId,
  PublicLlmSettings,
  TestProviderResponse,
} from '@/lib/api';
import { useToast } from '@/components/ToastProvider';

const ONBOARDING_STORAGE_KEY = 'ledgerlens_onboarded_v1';

const PROVIDER_OPTIONS: Array<{
  id: 'auto' | LlmProviderId;
  name: string;
  tagline: string;
  needsKey: boolean;
  needsBaseUrl?: boolean;
  defaultModel?: string;
  keyPlaceholder?: string;
}> = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    tagline: 'Fast, cost-effective multimodal & structured JSON extraction',
    needsKey: true,
    defaultModel: 'gemini-2.5-flash',
    keyPlaceholder: 'AIza...',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tagline: 'GPT-4o / GPT-4o-mini structured JSON extraction',
    needsKey: true,
    defaultModel: 'gpt-4o-mini',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    tagline: 'High-accuracy document reasoning on complex invoices',
    needsKey: true,
    defaultModel: 'claude-3-5-sonnet-latest',
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'groq',
    name: 'Groq',
    tagline: 'Ultra-low-latency Llama 3.3 inference',
    needsKey: true,
    defaultModel: 'llama-3.3-70b-versatile',
    keyPlaceholder: 'gsk_...',
  },
  {
    id: 'openai_compatible',
    name: 'OpenAI-Compatible (Ollama / OpenRouter / vLLM)',
    tagline: 'Run local models or any OpenAI-compatible API endpoint',
    needsKey: false,
    needsBaseUrl: true,
    defaultModel: 'qwen2.5:14b',
    keyPlaceholder: 'Optional API key (leave blank for local Ollama)',
  },
  {
    id: 'heuristic',
    name: 'Offline Heuristic (No API Key)',
    tagline: 'Zero external calls — deterministic extraction for standard invoices',
    needsKey: false,
  },
];

export function OnboardingModal({
  forceOpen = false,
  onClose,
}: {
  forceOpen?: boolean;
  onClose?: () => void;
}) {
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const isVisible = forceOpen || open;
  const [selected, setSelected] = useState<'auto' | LlmProviderId>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [baseUrl, setBaseUrl] = useState('http://host.docker.internal:11434/v1');
  const [embeddingProvider, setEmbeddingProvider] = useState<
    'local_hash' | 'openai' | 'gemini' | 'openai_compatible'
  >('local_hash');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestProviderResponse | null>(null);

  useEffect(() => {
    if (forceOpen) return;
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      try {
        if (window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1') {
          return;
        }
      } catch {
        // ignore storage restrictions
      }
      apiFetch<PublicLlmSettings>('/settings/llm')
        .then((res) => {
          if (!active) return;
          if (res.onboardingCompleted) {
            try {
              window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
            return;
          }
          setOpen(true);
        })
        .catch(() => {
          // Do not block workspace if settings endpoint is temporarily unreachable
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [forceOpen]);

  if (!isVisible) return null;

  const activeMeta =
    PROVIDER_OPTIONS.find((p) => p.id === selected) || PROVIDER_OPTIONS[PROVIDER_OPTIONS.length - 1];

  const handleSelectProvider = (id: 'auto' | LlmProviderId) => {
    setSelected(id);
    setTestResult(null);
    const meta = PROVIDER_OPTIONS.find((p) => p.id === id);
    setModel(meta?.defaultModel || '');
  };

  const markDone = () => {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    setOpen(false);
    onClose?.();
  };

  const handleTest = async () => {
    if (selected === 'auto') return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<TestProviderResponse>('/settings/llm/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: selected,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(model.trim() ? { model: model.trim() } : {}),
          ...(selected === 'openai_compatible' && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        }),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        provider: selected,
        model: model.trim(),
        latency_ms: 0,
        message: (err as Error).message,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const providersPayload: Record<string, { apiKey?: string; model?: string; baseUrl?: string }> = {};
      if (selected !== 'auto' && selected !== 'heuristic') {
        providersPayload[selected] = {
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(model.trim() ? { model: model.trim() } : {}),
          ...(selected === 'openai_compatible' && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        };
      }
      await apiFetch<PublicLlmSettings>('/settings/llm', {
        method: 'PUT',
        body: JSON.stringify({
          defaultProvider: selected,
          embeddingProvider,
          onboardingCompleted: true,
          providers: providersPayload,
        }),
      });
      pushToast({
        tone: 'ok',
        message: 'Extraction setup saved. You can update credentials anytime in Settings.',
      });
      markDone();
    } catch (err) {
      pushToast({ tone: 'er', message: `Could not save settings: ${(err as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = async () => {
    setSaving(true);
    try {
      await apiFetch<PublicLlmSettings>('/settings/llm', {
        method: 'PUT',
        body: JSON.stringify({
          defaultProvider: 'auto',
          embeddingProvider: 'local_hash',
          onboardingCompleted: true,
        }),
      });
    } catch {
      // allow user to enter workspace even if API write fails
    } finally {
      setSaving(false);
      markDone();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="presentation"
    >
      <div className="ll-beam-ring rounded-[20px] p-[1.5px] w-full max-w-[668px] shadow-2xl my-auto ll-fade-up">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-title"
          aria-describedby="onboarding-desc"
          className="relative z-[1] ll-card-solid border-0 shadow-none p-6 md:p-7 space-y-5"
        >
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-soft text-accent-text text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Welcome to Ledgerlens
          </div>
          <h2 id="onboarding-title" className="font-display font-bold text-2xl md:text-3xl text-ink">
            Choose how you want to extract invoices
          </h2>
          <p id="onboarding-desc" className="text-sm text-ink2 leading-relaxed">
            Pick an AI provider and enter your API key (encrypted at rest with AES-256-GCM), or skip to start immediately with the built-in offline engine. You can change everything later in <strong>Settings</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Extraction provider">
          {PROVIDER_OPTIONS.map((opt) => {
            const active = selected === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => handleSelectProvider(opt.id)}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'border-accent bg-accent-soft/75 ring-2 ring-accent/20'
                    : 'border-line bg-field hover:border-accent/40'
                }`}
              >
                <div className="text-sm font-semibold text-ink">{opt.name}</div>
                <div className="text-xs text-ink2 mt-0.5 leading-snug">{opt.tagline}</div>
              </button>
            );
          })}
        </div>

        {selected !== 'heuristic' && selected !== 'auto' && (
          <div className="rounded-[14px] border border-line bg-paper/60 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <KeyRound className="w-4 h-4 text-ink2" aria-hidden="true" />
              <span>{activeMeta.name} credentials</span>
            </div>

            {activeMeta.needsBaseUrl && (
              <div>
                <label htmlFor="onb-base-url" className="ll-lbl block mb-1">
                  Endpoint Base URL
                </label>
                <input
                  id="onb-base-url"
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://host.docker.internal:11434/v1"
                  className="ll-input h-10 px-3 text-xs font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="onb-api-key" className="ll-lbl block mb-1">
                  API Key {activeMeta.needsKey ? '(recommended)' : '(optional)'}
                </label>
                <input
                  id="onb-api-key"
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={activeMeta.keyPlaceholder || 'Paste API key'}
                  className="ll-input h-10 px-3 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="onb-model" className="ll-lbl block mb-1">
                  Default Model
                </label>
                <input
                  id="onb-model"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={activeMeta.defaultModel || 'Model ID'}
                  className="ll-input h-10 px-3 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={testing}
                onClick={handleTest}
                className="ll-btn h-9 px-3.5 text-xs"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <PlugZap className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {testing ? 'Testing…' : 'Test connection'}
              </button>
              {testResult && (
                <span
                  role="status"
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    testResult.ok ? 'text-ok' : 'text-er'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate max-w-[340px]">{testResult.message}</span>
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-line">
          <div className="flex items-center gap-2">
            <label htmlFor="onb-embed" className="ll-lbl shrink-0">
              Search Embeddings
            </label>
            <select
              id="onb-embed"
              value={embeddingProvider}
              onChange={(e) =>
                setEmbeddingProvider(
                  e.target.value as 'local_hash' | 'openai' | 'gemini' | 'openai_compatible',
                )
              }
              className="ll-input h-9 px-2.5 text-xs w-auto"
            >
              <option value="local_hash">Local Hash (Offline, Free)</option>
              <option value="gemini">Google Gemini Embeddings</option>
              <option value="openai">OpenAI Embeddings</option>
              <option value="openai_compatible">OpenAI-Compatible Embeddings</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSkip}
              className="ll-btn h-10 text-xs"
            >
              Skip for now
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="ll-btn ll-btn-primary h-10 text-xs"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {saving ? 'Saving…' : 'Save & enter workspace'}
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
