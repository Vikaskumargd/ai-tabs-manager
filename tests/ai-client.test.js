import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';

const aiClient = await import('../src/ai-client.js');

describe('ai-client.getAIDecisions', () => {
  it('returns parsed decisions from the structured output', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ decisions: [
          { tabId: 11, reason: 'old and unrelated' },
          { tabId: 22, reason: 'closed by AI' },
        ] }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });

    const out = await aiClient.getAIDecisions({
      model,
      activeTab: { title: 'A', url: 'https://a.com', hostname: 'a.com' },
      inactiveTabs: [
        { tabId: 11, title: 'X', url: 'https://x.com', hostname: 'x.com', minutesSinceActive: 60 },
        { tabId: 22, title: 'Y', url: 'https://y.com', hostname: 'y.com', minutesSinceActive: 90 },
      ],
    });

    expect(out).toEqual([
      { tabId: 11, reason: 'old and unrelated' },
      { tabId: 22, reason: 'closed by AI' },
    ]);
  });

  it('returns [] when the model output is empty', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ decisions: [] }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    const out = await aiClient.getAIDecisions({
      model,
      activeTab: null,
      inactiveTabs: [{ tabId: 1, title: '', url: '', hostname: '', minutesSinceActive: 0 }],
    });
    expect(out).toEqual([]);
  });
});

describe('ai-client.fetchModelCatalog', () => {
  const originalFetch = globalThis.fetch;
  beforeEach(() => { globalThis.fetch = vi.fn(); });
  afterEach(() => { globalThis.fetch = originalFetch; });

  it('returns a sorted list of model ids from the /models endpoint', async () => {
    globalThis.fetch.mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: 'b-model' }, { id: 'a-model' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const list = await aiClient.fetchModelCatalog('k');
    expect(list).toEqual(['a-model', 'b-model']);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('https://opencode.ai/zen/go/v1/models');
    expect(init.headers.Authorization).toBe('Bearer k');
  });

  it('throws a clear error when the response is not ok', async () => {
    globalThis.fetch.mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(aiClient.fetchModelCatalog('k')).rejects.toThrow(/500/);
  });
});
