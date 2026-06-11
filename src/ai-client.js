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
