import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ProcessingClient,
  RuntimeLlmConfig,
  TestProviderResponse,
} from '../../common/clients/processing.client';
import { StructuredLogger } from '../../common/logger/structured-logger.service';
import { DatabaseService } from '../../database/database.service';
import { decryptJson, encryptJson, maskApiKey } from './settings.crypto';

export type LlmProviderId =
  | 'anthropic'
  | 'openai'
  | 'gemini'
  | 'groq'
  | 'openai_compatible'
  | 'heuristic';

export type DefaultProviderSetting = 'auto' | LlmProviderId;
export type EmbeddingProviderSetting = 'local_hash' | 'openai' | 'gemini' | 'openai_compatible';

export const SUPPORTED_LLM_PROVIDERS: LlmProviderId[] = [
  'anthropic',
  'openai',
  'gemini',
  'groq',
  'openai_compatible',
  'heuristic',
];

const DEFAULT_FALLBACK_ORDER: LlmProviderId[] = [
  'anthropic',
  'openai',
  'gemini',
  'groq',
  'openai_compatible',
  'heuristic',
];

const DEFAULT_MODELS: Record<LlmProviderId, string> = {
  anthropic: 'claude-3-5-sonnet-latest',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  groq: 'llama-3.3-70b-versatile',
  openai_compatible: 'qwen2.5:14b',
  heuristic: 'ledgerlens-heuristic-v2',
};

interface StoredProviderEntry {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

interface StoredLlmSettings {
  defaultProvider: DefaultProviderSetting;
  fallbackOrder: LlmProviderId[];
  embeddingProvider: EmbeddingProviderSetting;
  onboardingCompleted: boolean;
  ocrLanguage?: string;
  validationTolerance?: string;
  lowConfidenceThreshold?: number;
  providers: Partial<Record<LlmProviderId, StoredProviderEntry>>;
}

export interface PublicProviderStatus {
  id: LlmProviderId;
  configured: boolean;
  source: 'ui' | 'env' | 'builtin' | 'none';
  maskedKey: string | null;
  model: string;
  baseUrl?: string | null;
}

export interface PublicLlmSettings {
  defaultProvider: DefaultProviderSetting;
  fallbackOrder: LlmProviderId[];
  embeddingProvider: EmbeddingProviderSetting;
  onboardingCompleted: boolean;
  ocrLanguage: string;
  validationTolerance: string;
  lowConfidenceThreshold: number;
  providers: PublicProviderStatus[];
  updatedAt: string | null;
}

export interface UpdateLlmSettingsInput {
  defaultProvider?: string;
  fallbackOrder?: string[];
  embeddingProvider?: string;
  onboardingCompleted?: boolean;
  ocrLanguage?: string;
  validationTolerance?: string;
  lowConfidenceThreshold?: number;
  providers?: Record<
    string,
    {
      apiKey?: string | null;
      model?: string | null;
      baseUrl?: string | null;
    }
  >;
}

const SETTINGS_KEY = 'llm_settings';

@Injectable()
export class SettingsService {
  private readonly processing: ProcessingClient;
  private cached: { data: StoredLlmSettings; updatedAt: string | null; loadedAt: number } | null =
    null;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly logger: StructuredLogger,
    @Optional() processingClient?: ProcessingClient,
  ) {
    this.processing = processingClient ?? new ProcessingClient(config);
  }

  private emptySettings(): StoredLlmSettings {
    return {
      defaultProvider: 'auto',
      fallbackOrder: [...DEFAULT_FALLBACK_ORDER],
      embeddingProvider: 'local_hash',
      onboardingCompleted: false,
      providers: {},
    };
  }

  private async loadStored(force = false): Promise<{
    data: StoredLlmSettings;
    updatedAt: string | null;
  }> {
    if (!force && this.cached && Date.now() - this.cached.loadedAt < 10_000) {
      return { data: this.cached.data, updatedAt: this.cached.updatedAt };
    }
    try {
      const res = await this.db.query<{ value_enc: string; updated_at: string }>(
        'SELECT value_enc, updated_at FROM app_settings WHERE key = $1',
        [SETTINGS_KEY],
      );
      if (res.rows.length === 0) {
        const empty = this.emptySettings();
        this.cached = { data: empty, updatedAt: null, loadedAt: Date.now() };
        return { data: empty, updatedAt: null };
      }
      const parsed = decryptJson<Partial<StoredLlmSettings>>(res.rows[0].value_enc);
      const merged: StoredLlmSettings = {
        defaultProvider:
          parsed.defaultProvider &&
          (parsed.defaultProvider === 'auto' ||
            SUPPORTED_LLM_PROVIDERS.includes(parsed.defaultProvider))
            ? parsed.defaultProvider
            : 'auto',
        fallbackOrder:
          Array.isArray(parsed.fallbackOrder) && parsed.fallbackOrder.length > 0
            ? (parsed.fallbackOrder.filter((p) =>
                SUPPORTED_LLM_PROVIDERS.includes(p as LlmProviderId),
              ) as LlmProviderId[])
            : [...DEFAULT_FALLBACK_ORDER],
        embeddingProvider:
          parsed.embeddingProvider &&
          ['local_hash', 'openai', 'gemini', 'openai_compatible'].includes(
            parsed.embeddingProvider,
          )
            ? parsed.embeddingProvider
            : 'local_hash',
        onboardingCompleted: Boolean(parsed.onboardingCompleted),
        ocrLanguage: typeof parsed.ocrLanguage === 'string' && parsed.ocrLanguage.trim() ? parsed.ocrLanguage.trim() : 'eng',
        validationTolerance:
          typeof parsed.validationTolerance === 'string' && /^\d+(?:\.\d{1,4})?$/.test(parsed.validationTolerance.trim())
            ? parsed.validationTolerance.trim()
            : '0.01',
        lowConfidenceThreshold:
          typeof parsed.lowConfidenceThreshold === 'number' &&
          parsed.lowConfidenceThreshold >= 0.3 &&
          parsed.lowConfidenceThreshold <= 0.99
            ? parsed.lowConfidenceThreshold
            : 0.75,
        providers: parsed.providers || {},
      };
      this.cached = {
        data: merged,
        updatedAt: res.rows[0].updated_at,
        loadedAt: Date.now(),
      };
      return { data: merged, updatedAt: res.rows[0].updated_at };
    } catch (err) {
      this.logger.warn('Failed to load encrypted app_settings; falling back to defaults', {
        error: (err as Error).message,
      });
      return { data: this.emptySettings(), updatedAt: null };
    }
  }

  private async saveStored(data: StoredLlmSettings): Promise<string> {
    const encrypted = encryptJson(data);
    const res = await this.db.query<{ updated_at: string }>(
      `INSERT INTO app_settings (key, value_enc, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value_enc = EXCLUDED.value_enc, updated_at = NOW()
       RETURNING updated_at`,
      [SETTINGS_KEY, encrypted],
    );
    const updatedAt = res.rows[0]?.updated_at || new Date().toISOString();
    this.cached = { data, updatedAt, loadedAt: Date.now() };
    return updatedAt;
  }

  private async fetchEnvProviderMap(): Promise<
    Record<string, { configured: boolean; default_model?: string }>
  > {
    try {
      const info = await this.processing.providers();
      const map: Record<string, { configured: boolean; default_model?: string }> = {};
      for (const p of info.providers || []) {
        map[p.provider] = { configured: Boolean(p.configured), default_model: p.default_model };
      }
      return map;
    } catch {
      return {};
    }
  }

  async getPublicSettings(): Promise<PublicLlmSettings> {
    const [{ data, updatedAt }, envMap] = await Promise.all([
      this.loadStored(),
      this.fetchEnvProviderMap(),
    ]);

    const providers: PublicProviderStatus[] = SUPPORTED_LLM_PROVIDERS.map((id) => {
      const saved = data.providers[id];
      const envInfo = envMap[id];
      const model = saved?.model?.trim() || envInfo?.default_model || DEFAULT_MODELS[id];

      if (id === 'heuristic') {
        return {
          id,
          configured: true,
          source: 'builtin',
          maskedKey: null,
          model,
          baseUrl: null,
        };
      }

      const hasUiKey = Boolean(saved?.apiKey?.trim());
      const hasUiBaseUrl = id === 'openai_compatible' && Boolean(saved?.baseUrl?.trim());
      const uiConfigured = hasUiKey || hasUiBaseUrl;
      const envConfigured = Boolean(envInfo?.configured);

      return {
        id,
        configured: uiConfigured || envConfigured,
        source: uiConfigured ? 'ui' : envConfigured ? 'env' : 'none',
        maskedKey: hasUiKey ? maskApiKey(saved?.apiKey) : envConfigured ? 'From .env' : null,
        model,
        baseUrl: id === 'openai_compatible' ? saved?.baseUrl?.trim() || null : null,
      };
    });

    return {
      defaultProvider: data.defaultProvider,
      fallbackOrder: data.fallbackOrder,
      embeddingProvider: data.embeddingProvider,
      onboardingCompleted: data.onboardingCompleted,
      ocrLanguage: data.ocrLanguage || 'eng',
      validationTolerance: data.validationTolerance || '0.01',
      lowConfidenceThreshold: data.lowConfidenceThreshold ?? 0.75,
      providers,
      updatedAt,
    };
  }

  async updateSettings(input: UpdateLlmSettingsInput): Promise<PublicLlmSettings> {
    const { data } = await this.loadStored(true);
    const next: StoredLlmSettings = {
      defaultProvider: data.defaultProvider,
      fallbackOrder: [...data.fallbackOrder],
      embeddingProvider: data.embeddingProvider,
      onboardingCompleted: data.onboardingCompleted,
      ocrLanguage: data.ocrLanguage || 'eng',
      validationTolerance: data.validationTolerance || '0.01',
      lowConfidenceThreshold: data.lowConfidenceThreshold ?? 0.75,
      providers: { ...data.providers },
    };

    if (input.defaultProvider !== undefined) {
      if (
        input.defaultProvider !== 'auto' &&
        !SUPPORTED_LLM_PROVIDERS.includes(input.defaultProvider as LlmProviderId)
      ) {
        throw new BadRequestException(`Unsupported defaultProvider: ${input.defaultProvider}`);
      }
      next.defaultProvider = input.defaultProvider as DefaultProviderSetting;
    }

    if (input.fallbackOrder !== undefined) {
      if (!Array.isArray(input.fallbackOrder) || input.fallbackOrder.length === 0) {
        throw new BadRequestException('fallbackOrder must be a non-empty array of providers');
      }
      const valid = input.fallbackOrder.filter((p) =>
        SUPPORTED_LLM_PROVIDERS.includes(p as LlmProviderId),
      ) as LlmProviderId[];
      if (valid.length === 0) {
        throw new BadRequestException('fallbackOrder contains no valid providers');
      }
      next.fallbackOrder = Array.from(new Set(valid));
    }

    if (input.embeddingProvider !== undefined) {
      if (
        !['local_hash', 'openai', 'gemini', 'openai_compatible'].includes(input.embeddingProvider)
      ) {
        throw new BadRequestException(`Unsupported embeddingProvider: ${input.embeddingProvider}`);
      }
      next.embeddingProvider = input.embeddingProvider as EmbeddingProviderSetting;
    }

    if (typeof input.onboardingCompleted === 'boolean') {
      next.onboardingCompleted = input.onboardingCompleted;
    }

    if (typeof input.ocrLanguage === 'string' && input.ocrLanguage.trim()) {
      if (!/^[a-z0-9_+]{2,32}$/i.test(input.ocrLanguage.trim())) {
        throw new BadRequestException('ocrLanguage must be a valid Tesseract language pack string (e.g. eng, eng+ben)');
      }
      next.ocrLanguage = input.ocrLanguage.trim();
    }

    if (typeof input.validationTolerance === 'string' && input.validationTolerance.trim()) {
      if (!/^\d{1,4}(?:\.\d{1,4})?$/.test(input.validationTolerance.trim())) {
        throw new BadRequestException('validationTolerance must be a non-negative decimal (e.g. 0.01)');
      }
      next.validationTolerance = input.validationTolerance.trim();
    }

    if (typeof input.lowConfidenceThreshold === 'number') {
      if (input.lowConfidenceThreshold < 0.3 || input.lowConfidenceThreshold > 0.99) {
        throw new BadRequestException('lowConfidenceThreshold must be between 0.30 and 0.99');
      }
      next.lowConfidenceThreshold = Number(input.lowConfidenceThreshold.toFixed(2));
    }

    if (input.providers && typeof input.providers === 'object') {
      for (const [rawId, entry] of Object.entries(input.providers)) {
        if (!SUPPORTED_LLM_PROVIDERS.includes(rawId as LlmProviderId)) continue;
        const id = rawId as LlmProviderId;
        const existing = next.providers[id] || {};
        const updated: StoredProviderEntry = { ...existing };

        if (entry.apiKey !== undefined) {
          const trimmed = (entry.apiKey || '').trim();
          if (trimmed) {
            updated.apiKey = trimmed;
          } else if (entry.apiKey === null) {
            delete updated.apiKey;
          }
        }
        if (entry.model !== undefined) {
          const trimmed = (entry.model || '').trim();
          if (trimmed) updated.model = trimmed;
          else delete updated.model;
        }
        if (id === 'openai_compatible' && entry.baseUrl !== undefined) {
          const trimmed = (entry.baseUrl || '').trim();
          if (trimmed) {
            if (!/^https?:\/\//i.test(trimmed)) {
              throw new BadRequestException('Base URL must start with http:// or https://');
            }
            updated.baseUrl = trimmed;
          } else {
            delete updated.baseUrl;
          }
        }
        next.providers[id] = updated;
      }
    }

    await this.saveStored(next);
    return this.getPublicSettings();
  }

  async clearProviderKey(providerId: string): Promise<PublicLlmSettings> {
    if (!SUPPORTED_LLM_PROVIDERS.includes(providerId as LlmProviderId)) {
      throw new BadRequestException(`Unsupported provider: ${providerId}`);
    }
    const { data } = await this.loadStored(true);
    const id = providerId as LlmProviderId;
    const nextProviders = { ...data.providers };
    if (nextProviders[id]) {
      const copy = { ...nextProviders[id] };
      delete copy.apiKey;
      if (id === 'openai_compatible') {
        delete copy.baseUrl;
      }
      nextProviders[id] = copy;
    }
    await this.saveStored({ ...data, providers: nextProviders });
    return this.getPublicSettings();
  }

  async getRuntimeConfig(): Promise<RuntimeLlmConfig> {
    const { data } = await this.loadStored();
    const rc: RuntimeLlmConfig = {
      llm_provider: data.defaultProvider,
      llm_fallback_order: data.fallbackOrder.join(','),
      embedding_provider: data.embeddingProvider,
    };

    const p = data.providers;
    if (p.anthropic?.apiKey) rc.anthropic_api_key = p.anthropic.apiKey;
    if (p.anthropic?.model) rc.anthropic_model = p.anthropic.model;
    if (p.openai?.apiKey) rc.openai_api_key = p.openai.apiKey;
    if (p.openai?.model) rc.openai_model = p.openai.model;
    if (p.gemini?.apiKey) rc.gemini_api_key = p.gemini.apiKey;
    if (p.gemini?.model) rc.gemini_model = p.gemini.model;
    if (p.groq?.apiKey) rc.groq_api_key = p.groq.apiKey;
    if (p.groq?.model) rc.groq_model = p.groq.model;
    if (p.openai_compatible?.apiKey) rc.openai_compatible_api_key = p.openai_compatible.apiKey;
    if (p.openai_compatible?.model) rc.openai_compatible_model = p.openai_compatible.model;
    if (p.openai_compatible?.baseUrl) rc.openai_compatible_base_url = p.openai_compatible.baseUrl;

    return rc;
  }

  async testProvider(input: {
    provider: string;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }): Promise<TestProviderResponse> {
    if (!SUPPORTED_LLM_PROVIDERS.includes(input.provider as LlmProviderId)) {
      throw new BadRequestException(`Unsupported provider: ${input.provider}`);
    }
    const id = input.provider as LlmProviderId;
    const runtime = await this.getRuntimeConfig();

    const candidateKey = input.apiKey?.trim();
    const candidateModel = input.model?.trim();
    const candidateBaseUrl = input.baseUrl?.trim();

    if (id === 'anthropic') {
      if (candidateKey) runtime.anthropic_api_key = candidateKey;
      if (candidateModel) runtime.anthropic_model = candidateModel;
    } else if (id === 'openai') {
      if (candidateKey) runtime.openai_api_key = candidateKey;
      if (candidateModel) runtime.openai_model = candidateModel;
    } else if (id === 'gemini') {
      if (candidateKey) runtime.gemini_api_key = candidateKey;
      if (candidateModel) runtime.gemini_model = candidateModel;
    } else if (id === 'groq') {
      if (candidateKey) runtime.groq_api_key = candidateKey;
      if (candidateModel) runtime.groq_model = candidateModel;
    } else if (id === 'openai_compatible') {
      if (candidateKey) runtime.openai_compatible_api_key = candidateKey;
      if (candidateModel) runtime.openai_compatible_model = candidateModel;
      if (candidateBaseUrl) runtime.openai_compatible_base_url = candidateBaseUrl;
    }

    return this.processing.testProvider({
      provider: id,
      model: candidateModel,
      runtime_config: runtime,
    });
  }
}
