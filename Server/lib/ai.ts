/**
 * AI adapter for OpenAI, Anthropic (Claude) and Google Gemini. Callers speak one
 * neutral message/tool format; each provider's wire format stays in here.
 * Every caller degrades cleanly when no key is configured.
 */
import { AiError } from './errors';

export type AiProvider = 'openai' | 'anthropic' | 'gemini';

const PROVIDERS: AiProvider[] = ['openai', 'anthropic', 'gemini'];
const KEY_VAR: Record<AiProvider, string> = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' };
const DEFAULT_MODEL: Record<AiProvider, string> = { openai: 'gpt-4o-mini', anthropic: 'claude-haiku-5-5', gemini: 'gemini-2.5-flash' };

/**
 * AI_PROVIDER picks one when several keys are set. Without it, the first
 * provider that has a key wins. A named provider with no key counts as off.
 */
export const aiProvider = (): AiProvider | null => {
  const wanted = (process.env.AI_PROVIDER ?? '').trim().toLowerCase();
  if (wanted) return (PROVIDERS as string[]).includes(wanted) && process.env[KEY_VAR[wanted as AiProvider]] ? (wanted as AiProvider) : null;
  return PROVIDERS.find(p => !!process.env[KEY_VAR[p]]) ?? null;
};
export const aiConfigured = () => aiProvider() !== null;
export const aiModel = () => {
  const p = aiProvider();
  return p ? process.env[`${p.toUpperCase()}_MODEL`] || process.env.AI_MODEL || DEFAULT_MODEL[p] : DEFAULT_MODEL.openai;
};

export interface AiTool { name: string; description: string; parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] } }
export interface AiToolCall { id: string; name: string; args: Record<string, unknown> }
export type AiMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: AiToolCall[]; raw?: { provider: AiProvider; value: unknown } }
  | { role: 'tool'; toolCallId: string; name: string; content: string };
export interface AiTurn { text: string; toolCalls: AiToolCall[]; raw?: { provider: AiProvider; value: unknown } }
interface TurnRequest { system: string; messages: AiMessage[]; tools?: AiTool[]; maxTokens: number }

const fail = (status: 502 | 503, message: string, code?: string) => new AiError(status, message, code);
const send = async (provider: AiProvider, url: string, headers: Record<string, string>, body: unknown): Promise<any> => {
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!r.ok) {
    // The key travels in a header, never the URL, so the log line can't leak it.
    console.error(`${provider} request failed`, r.status, await r.text().catch(() => ''));
    throw fail(502, 'The AI service could not complete that request. Please try again in a moment.');
  }
  return r.json();
};
const parseArgs = (s: unknown): Record<string, unknown> => {
  try { const v = typeof s === 'string' ? JSON.parse(s || '{}') : s; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}; } catch { return {}; }
};

// ---------------------------------------------------------------- OpenAI
const openaiTurn = async (r: TurnRequest): Promise<AiTurn> => {
  const model = aiModel();
  const messages: unknown[] = [{ role: 'system', content: r.system }];
  for (const m of r.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.content });
    else if (m.role === 'tool') messages.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    else messages.push({
      role: 'assistant', content: m.content || null,
      ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}),
    });
  }
  const data = await send('openai', 'https://api.openai.com/v1/chat/completions', { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, {
    model,
    max_completion_tokens: r.maxTokens,
    // The newest reasoning-style models only accept the default temperature.
    ...(/^(o\d|gpt-5)/.test(model) ? {} : { temperature: 0.7 }),
    messages,
    ...(r.tools?.length ? { tools: r.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
  });
  const msg = data?.choices?.[0]?.message;
  return {
    text: String(msg?.content ?? '').trim(),
    toolCalls: (msg?.tool_calls ?? []).filter((c: any) => c?.type === 'function').map((c: any) => ({ id: String(c.id), name: String(c.function?.name), args: parseArgs(c.function?.arguments) })),
  };
};

// ------------------------------------------------------------- Anthropic
const anthropicTurn = async (r: TurnRequest): Promise<AiTurn> => {
  const messages: { role: 'user' | 'assistant'; content: unknown }[] = [];
  for (const m of r.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.content });
    else if (m.role === 'tool') {
      // All results for one assistant turn go back together in a single user message.
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content };
      const last = messages[messages.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content) && (last.content as any[]).every(b => b.type === 'tool_result')) (last.content as unknown[]).push(block);
      else messages.push({ role: 'user', content: [block] });
    } else if (m.raw?.provider === 'anthropic') messages.push({ role: 'assistant', content: m.raw.value });
    else messages.push({
      role: 'assistant',
      content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...(m.toolCalls ?? []).map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))],
    });
  }
  const data = await send('anthropic', 'https://api.anthropic.com/v1/messages', { 'x-api-key': String(process.env.ANTHROPIC_API_KEY), 'anthropic-version': '2023-06-01' }, {
    model: aiModel(),
    max_tokens: r.maxTokens,
    system: r.system,
    messages,
    ...(r.tools?.length ? { tools: r.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
  });
  const blocks: any[] = Array.isArray(data?.content) ? data.content : [];
  return {
    text: blocks.filter(b => b.type === 'text').map(b => String(b.text)).join('\n').trim(),
    toolCalls: blocks.filter(b => b.type === 'tool_use').map(b => ({ id: String(b.id), name: String(b.name), args: parseArgs(b.input) })),
    raw: { provider: 'anthropic', value: blocks },
  };
};

// ---------------------------------------------------------------- Gemini
const geminiTurn = async (r: TurnRequest): Promise<AiTurn> => {
  const contents: { role: 'user' | 'model'; parts: unknown[] }[] = [];
  for (const m of r.messages) {
    if (m.role === 'user') contents.push({ role: 'user', parts: [{ text: m.content }] });
    else if (m.role === 'tool') {
      const part = { functionResponse: { name: m.name, response: { result: parseResult(m.content) } } };
      const last = contents[contents.length - 1];
      if (last?.role === 'user' && last.parts.every(p => (p as any).functionResponse)) last.parts.push(part);
      else contents.push({ role: 'user', parts: [part] });
    } else if (m.raw?.provider === 'gemini') contents.push({ role: 'model', parts: m.raw.value as unknown[] }); // keeps any thought signatures intact
    else contents.push({ role: 'model', parts: [...(m.content ? [{ text: m.content }] : []), ...(m.toolCalls ?? []).map(c => ({ functionCall: { name: c.name, args: c.args } }))] });
  }
  const model = aiModel();
  const data = await send('gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': String(process.env.GEMINI_API_KEY) }, {
    systemInstruction: { parts: [{ text: r.system }] },
    contents,
    generationConfig: { maxOutputTokens: r.maxTokens, temperature: 0.7 },
    ...(r.tools?.length ? { tools: [{ functionDeclarations: r.tools.map(t => ({ name: t.name, description: t.description, parameters: t.parameters })) }] } : {}),
  });
  const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
  return {
    text: parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim(),
    // Gemini does not number its calls, so they get an id here to pair each result with its call.
    toolCalls: parts.filter(p => p.functionCall).map((p, i) => ({ id: `gemini-${i}-${p.functionCall.name}`, name: String(p.functionCall.name), args: parseArgs(p.functionCall.args) })),
    raw: parts.length ? { provider: 'gemini', value: parts } : undefined,
  };
};
const parseResult = (s: string): unknown => { try { return JSON.parse(s); } catch { return s; } };

/** One model turn on whichever provider is configured. */
export const aiTurn = async (r: TurnRequest): Promise<AiTurn> => {
  const provider = aiProvider();
  if (!provider) throw fail(503, 'AI is not configured', 'AI_NOT_CONFIGURED');
  return provider === 'openai' ? openaiTurn(r) : provider === 'anthropic' ? anthropicTurn(r) : geminiTurn(r);
};

export const generateAi = async (p: { prompt: string; kind?: string; maxTokens?: number; system?: string; history?: { role: 'user' | 'assistant'; content: string }[] }): Promise<string> => {
  const turn = await aiTurn({
    system: p.system ?? `You write concise e-commerce ${p.kind ?? 'copy'} for a store. Return only the requested copy, no preamble. Never invent prices, guarantees, certifications or health claims.`,
    messages: [...(p.history ?? []), { role: 'user' as const, content: p.prompt }],
    maxTokens: Math.min(1200, Math.max(50, p.maxTokens ?? 700)),
  });
  if (!turn.text) throw fail(502, 'The AI service could not complete that request. Please try again in a moment.');
  return turn.text;
};

/**
 * Lets the model call read-only tools (look up an order, search the catalogue)
 * until it has an answer. `run` does the work and is the only thing the model
 * can reach, so it must scope everything to the signed-in shopper itself.
 * Capped at a few rounds; the last round is forced to answer in words.
 */
export const runAgent = async (p: {
  system: string; history?: { role: 'user' | 'assistant'; content: string }[]; prompt: string; tools: AiTool[];
  run: (name: string, args: Record<string, unknown>) => Promise<unknown>; maxTokens?: number; maxRounds?: number;
}): Promise<{ text: string; toolsUsed: string[] }> => {
  const messages: AiMessage[] = [...(p.history ?? []), { role: 'user', content: p.prompt }];
  const used: string[] = [];
  const rounds = p.maxRounds ?? 4;
  for (let round = 0; round <= rounds; round++) {
    const last = round === rounds;
    const turn = await aiTurn({ system: p.system, messages, tools: last ? undefined : p.tools, maxTokens: p.maxTokens ?? 500 });
    if (turn.toolCalls.length === 0 || last) {
      if (!turn.text) throw fail(502, 'The AI service could not complete that request. Please try again in a moment.');
      return { text: turn.text, toolsUsed: used };
    }
    messages.push({ role: 'assistant', content: turn.text, toolCalls: turn.toolCalls, raw: turn.raw });
    for (const call of turn.toolCalls.slice(0, 4)) {
      used.push(call.name);
      let out: unknown;
      try { out = await p.run(call.name, call.args); } catch (err) { console.error('AI tool failed', call.name, err); out = { error: 'That lookup failed. Tell the shopper you could not check it right now.' }; }
      // A tool result is data for the model to read; capped so one huge answer cannot swamp the prompt.
      messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(out).slice(0, 6000) });
    }
    // Any calls beyond the cap still need an answer, or the provider rejects the next request.
    for (const call of turn.toolCalls.slice(4)) messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: 'Too many lookups at once.' }) });
  }
  throw fail(502, 'The AI service could not complete that request. Please try again in a moment.');
};
