import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import { buildFocusPrompt, getFocusDecision } from '../src/ai-client.js';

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

describe('ai-client.buildFocusPrompt', () => {
  it('includes the goal, tab metadata, activeRightNow boolean, and delay', () => {
    const prompt = buildFocusPrompt(
      'Debug the auth flow',
      { title: 'Stripe webhook docs', url: 'https://stripe.com/docs/webhooks', hostname: 'stripe.com', activeRightNow: true },
      30,
    );
    expect(prompt).toContain('Debug the auth flow');
    expect(prompt).toContain('Stripe webhook docs');
    expect(prompt).toContain('https://stripe.com/docs/webhooks');
    expect(prompt).toContain('stripe.com');
    expect(prompt).toContain('activeRightNow');          // label present
    expect(prompt).toMatch(/activeRightNow.*true/i);     // boolean value surfaced
    expect(prompt).toContain('30');                      // delay seconds
  });
});

describe('ai-client.getFocusDecision', () => {
  it('returns {verdict, reason} from the structured output', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ verdict: 'keep', reason: 'matches goal' }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });

    const out = await getFocusDecision({
      model,
      goal: 'Debug the auth flow',
      tab: { title: 'Stripe webhook docs', url: 'https://stripe.com/docs/webhooks', hostname: 'stripe.com', activeRightNow: true },
      delaySeconds: 30,
    });
    expect(out).toEqual({ verdict: 'keep', reason: 'matches goal' });
  });

  it('throws on schema-parse failure so the caller can fail-safe keep', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'not json' }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    await expect(getFocusDecision({
      model, goal: 'g',
      tab: { title: 't', url: 'https://x.com', hostname: 'x.com', activeRightNow: false },
      delaySeconds: 30,
    })).rejects.toThrow();
  });

  it('throws on Zod schema validation failure (verdict outside enum)', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'text', text: JSON.stringify({ verdict: 'maybe', reason: 'unsure' }) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens:  { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    await expect(getFocusDecision({
      model, goal: 'g',
      tab: { title: 't', url: 'https://x.com', hostname: 'x.com', activeRightNow: false },
      delaySeconds: 30,
    })).rejects.toThrow();
  });
});
