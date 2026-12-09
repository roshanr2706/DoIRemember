import { describe, expect, it, vi } from 'vitest';
import { handleBackgroundMessage } from '../../src/lib/ai/background';
import { isBackgroundMessage } from '../../src/lib/messaging';

const input = {
  source: 'Mitochondria make ATP.',
  recall: 'Mitochondria make ATP.',
  local: { overall: 100, coverage: 1, accuracy: 1 },
  detail: 'brief' as const,
};
const report = { score: 95, summary: '', ideas: [], errors: [], extras: [], study_tip: '' };
const chat = () =>
  new Response(
    JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(report) } }],
    }),
  );

describe('handleBackgroundMessage', () => {
  it('runs the check with the stored key', async () => {
    const f = vi.fn(async () => chat());
    const r = await handleBackgroundMessage(
      { type: 'ai/check', input },
      { getKey: async () => 'sk-1', hasPermission: async () => true, client: { fetch: f } },
    );
    expect(r).toEqual({ ok: true, report });
  });

  it('needs the DeepSeek permission and a key', async () => {
    const f = vi.fn();
    const noPerm = await handleBackgroundMessage(
      { type: 'ai/check', input },
      { getKey: async () => 'sk-1', hasPermission: async () => false, client: { fetch: f } },
    );
    expect(noPerm).toMatchObject({ ok: false, error: expect.stringMatching(/Allow/) });
    const noKey = await handleBackgroundMessage(
      { type: 'ai/check', input },
      { getKey: async () => '', hasPermission: async () => true, client: { fetch: f } },
    );
    expect(noKey).toMatchObject({ ok: false, error: expect.stringMatching(/API key/) });
    const test = await handleBackgroundMessage(
      { type: 'ai/testKey' },
      { getKey: async () => '', hasPermission: async () => false },
    );
    expect(test).toMatchObject({ ok: false });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('isBackgroundMessage', () => {
  it('validates AI messages', () => {
    expect(isBackgroundMessage({ type: 'ai/check', input })).toBe(true);
    expect(isBackgroundMessage({ type: 'ai/testKey' })).toBe(true);
    expect(isBackgroundMessage({ type: 'ai/check', input: { ...input, detail: 'long' } })).toBe(
      false,
    );
    expect(isBackgroundMessage({ type: 'ai/check', input: { ...input, local: {} } })).toBe(false);
    expect(isBackgroundMessage({ type: 'recall/toggle' })).toBe(false);
  });
});
