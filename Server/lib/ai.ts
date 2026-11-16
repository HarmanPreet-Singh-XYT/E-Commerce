/** OpenAI adapter. Every caller degrades cleanly when no key is configured. */
export const aiConfigured = () => !!process.env.OPENAI_API_KEY;
export const aiModel = () => process.env.OPENAI_MODEL || 'gpt-4o-mini';

export const generateAi = async (p: { prompt: string; kind?: string; maxTokens?: number; system?: string; history?: { role: 'user' | 'assistant'; content: string }[] }): Promise<string> => {
  if (!aiConfigured()) throw Object.assign(new Error('AI is not configured'), { status: 503, code: 'AI_NOT_CONFIGURED' });
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: aiModel(),
      temperature: 0.7,
      max_tokens: Math.min(1200, Math.max(50, p.maxTokens ?? 700)),
      messages: [
        { role: 'system', content: p.system ?? `You write concise e-commerce ${p.kind ?? 'copy'} for a store. Return only the requested copy, no preamble. Never invent prices, guarantees, certifications or health claims.` },
        ...(p.history ?? []),
        { role: 'user', content: p.prompt },
      ],
    }),
  });
  if (!r.ok) {
    console.error('OpenAI request failed', r.status, await r.text().catch(() => ''));
    throw Object.assign(new Error('The AI service refused the request.'), { status: 502 });
  }
  const data: any = await r.json();
  const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw Object.assign(new Error('The AI service returned an empty answer.'), { status: 502 });
  return text;
};
