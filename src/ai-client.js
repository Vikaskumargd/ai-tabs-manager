// AI SDK wrapper for the fixed OpenCode Zen Go endpoint.
// Uses the AI SDK's structured-output (`Output.object`) with a Zod schema so
// we never have to JSON.parse raw model text.

import { generateText, Output } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';

export const PROVIDER_BASE_URL = 'https://opencode.ai/zen/go/v1';
export const MODELS_URL = `${PROVIDER_BASE_URL}/models`;

export function createProvider(apiKey) {
  return createOpenAICompatible({ apiKey, baseURL: PROVIDER_BASE_URL });
}

export async function fetchModelCatalog(apiKey) {
  const res = await fetch(MODELS_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`Model catalog request failed: ${res.status} ${res.statusText}`);
  }
  const json = await res.json();
  const data = Array.isArray(json) ? json : (json.data ?? []);
  const ids = data
    .map(d => (typeof d?.id === 'string' ? d.id : null))
    .filter(Boolean)
    .sort();
  return ids;
}

const DecisionSchema = z.object({
  decisions: z.array(
    z.object({
      tabId: z.number().int(),
      reason: z.string().min(1),
    }),
  ),
});

function buildPrompt(activeTab, inactiveTabs) {
  const activePart = activeTab
    ? `The user's currently active tab is:\n- title: ${activeTab.title}\n- url: ${activeTab.url}\n- hostname: ${activeTab.hostname}`
    : 'The user has no active tab right now.';
  const list = inactiveTabs
    .map(t => `- tabId=${t.tabId} | title=${t.title} | url=${t.url} | hostname=${t.hostname} | minutesSinceActive=${t.minutesSinceActive}`)
    .join('\n');
  return [
    'You help decide which inactive browser tabs to close.',
    'Compare each inactive tab to the active tab context. Prefer to KEEP tabs related to the current task, research, or project. Prefer to CLOSE old distractions or clearly unrelated tabs. Use inactivity age as an additional signal.',
    'Return decisions ONLY for tabs that should be closed. Do not include tabs to keep. Provide the results as a JSON object with a "decisions" array, where each item has the tabId and a brief reason for closing.',
    activePart,
    'Inactive candidates:',
    list,
  ].join('\n\n');
}

export async function getAIDecisions({ model, activeTab, inactiveTabs }) {
  if (!inactiveTabs?.length) return [];
  const { output } = await generateText({
    model,
    output: Output.object({ schema: DecisionSchema }),
    prompt: buildPrompt(activeTab, inactiveTabs),
  });
  return (output?.decisions ?? []).map(d => ({ tabId: d.tabId, reason: d.reason }));
}

const FocusDecisionSchema = z.object({
  verdict: z.enum(['keep', 'close']),
  reason: z.string().min(1),
});

function sanitizeForPrompt(s) {
  if (s == null) return '';
  return String(s).replace(/"/g, "'").replace(/`/g, "'");
}

export function buildFocusPrompt(goal, tab, delaySeconds) {
  return [
    'You help a user stay focused on a single task by deciding whether a',
    'newly-opened browser tab is relevant to their current goal.',
    '',
    `The user's current focus goal is:`,
    `"${sanitizeForPrompt(goal)}"`,
    '',
    `A new tab was opened ${Number.isFinite(delaySeconds) ? delaySeconds : 0} seconds ago and is still open.`,
    'Decide if it supports the focus goal.',
    '',
    'Prefer to KEEP tabs that are directly useful for the goal: relevant',
    'documentation, code repos, issue trackers, search results for the goal,',
    'reference material, tools the goal requires.',
    'Prefer to CLOSE tabs that are distractions, social media, unrelated',
    'news/entertainment, or off-topic searches — even if the user is',
    'currently looking at them.',
    '',
    'Return a JSON object: { "verdict": "keep" | "close", "reason": "<brief>" }',
    '',
    'New tab:',
    `- title: ${sanitizeForPrompt(tab?.title)}`,
    `- url: ${sanitizeForPrompt(tab?.url)}`,
    `- hostname: ${sanitizeForPrompt(tab?.hostname)}`,
    `- activeRightNow: ${tab?.activeRightNow === true ? 'true' : 'false'}`,
  ].join('\n');
}

export async function getFocusDecision({ model, goal, tab, delaySeconds }) {
  const { output } = await generateText({
    model,
    output: Output.object({ schema: FocusDecisionSchema }),
    prompt: buildFocusPrompt(goal, tab, delaySeconds),
  });
  return { verdict: output.verdict, reason: output.reason };
}
