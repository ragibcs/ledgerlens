import { ConfigService } from '@nestjs/config';
import { decryptJson, encryptJson, maskApiKey } from '../src/modules/settings/settings.crypto';
import { SettingsService } from '../src/modules/settings/settings.service';

describe('Settings encryption and SettingsService', () => {
  it('encrypts and decrypts JSON with AES-256-GCM and masks API keys safely', () => {
    const secret = 'test-secret-key-32-chars-minimum-1234';
    const payload = { apiKey: 'sk-proj-abc123456789xyz', provider: 'openai' };
    const enc = encryptJson(payload, secret);

    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain('sk-proj-abc123456789xyz');

    const dec = decryptJson<typeof payload>(enc, secret);
    expect(dec).toEqual(payload);
    expect(maskApiKey('sk-proj-abc123456789xyz')).toBe('sk-••••9xyz');
    expect(maskApiKey('short')).toBe('••••••');
    expect(maskApiKey('')).toBeNull();
  });

  it('stores keys encrypted, never echoes raw keys, preserves existing keys, and clears per provider', async () => {
    let storedEnc: string | null = null;
    const mockDb = {
      query: jest.fn().mockImplementation(async (sql: string, params?: unknown[]) => {
        if (sql.includes('SELECT value_enc')) {
          return storedEnc
            ? { rows: [{ value_enc: storedEnc, updated_at: '2026-12-13T00:00:00Z' }] }
            : { rows: [] };
        }
        if (sql.includes('INSERT INTO app_settings')) {
          storedEnc = String(params?.[1] || '');
          return { rows: [{ updated_at: '2026-12-13T00:01:00Z' }] };
        }
        return { rows: [] };
      }),
    } as any;

    const mockProcessing = {
      providers: jest.fn().mockResolvedValue({
        active_provider: 'auto',
        fallback_order: ['gemini', 'heuristic'],
        providers: [
          { provider: 'gemini', configured: false, default_model: 'gemini-2.5-flash' },
          { provider: 'openai', configured: false, default_model: 'gpt-4o-mini' },
          { provider: 'heuristic', configured: true, default_model: 'ledgerlens-heuristic-v1' },
        ],
      }),
      testProvider: jest.fn().mockResolvedValue({
        ok: true,
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        latency_ms: 42,
        message: 'Connected successfully',
      }),
    } as any;

    const svc = new SettingsService(
      mockDb,
      { get: () => undefined } as unknown as ConfigService,
      { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } as any,
      mockProcessing,
    );

    const updated = await svc.updateSettings({
      defaultProvider: 'gemini',
      onboardingCompleted: true,
      providers: {
        gemini: { apiKey: 'AIzaSyTestSecretKey9876', model: 'gemini-2.5-flash' },
      },
    });

    expect(storedEnc).toBeTruthy();
    expect(storedEnc).not.toContain('AIzaSyTestSecretKey9876');
    expect(updated.defaultProvider).toBe('gemini');
    expect(updated.onboardingCompleted).toBe(true);

    const gemini = updated.providers.find((p) => p.id === 'gemini');
    expect(gemini?.configured).toBe(true);
    expect(gemini?.source).toBe('ui');
    expect(gemini?.maskedKey).toBe('AIz••••9876');
    expect(JSON.stringify(updated)).not.toContain('AIzaSyTestSecretKey9876');

    const runtime = await svc.getRuntimeConfig();
    expect(runtime.gemini_api_key).toBe('AIzaSyTestSecretKey9876');
    expect(runtime.llm_provider).toBe('gemini');

    // Clear key
    const afterClear = await svc.clearProviderKey('gemini');
    const geminiAfter = afterClear.providers.find((p) => p.id === 'gemini');
    expect(geminiAfter?.configured).toBe(false);
    expect(geminiAfter?.maskedKey).toBeNull();
  });
});
