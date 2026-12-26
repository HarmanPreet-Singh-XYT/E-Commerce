import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { toHttp } from '../lib/errors';
import { aiConfigured, aiModel, aiProvider, generateAi } from '../lib/ai';

/** AI Studio. The store brings its own OpenAI key; without one the page explains what is missing. */
const router = express.Router();

router.get('/ai', (_req: Request, res: Response) => {
  res.json({ configured: aiConfigured(), provider: aiProvider(), model: aiModel() });
});

router.post('/ai/generate', keyedLimiter(20, 60 * 60, (req: Request) => `ai:${req.adminId ?? clientIp(req)}`, 'Too many AI requests.'), async (req: Request, res: Response) => {
  if (!aiConfigured()) return res.status(503).json({ error: 'Add an AI key (OPENAI_API_KEY, ANTHROPIC_API_KEY or GEMINI_API_KEY) to the server environment to use AI Studio.', code: 'AI_NOT_CONFIGURED' });
  const prompt = String(req.body?.prompt ?? '').trim().slice(0, 4000);
  const kind = String(req.body?.kind ?? 'copy').slice(0, 40);
  if (prompt.length < 3) return res.status(400).json({ error: 'Write a prompt first' });
  try {
    const text = await generateAi({ prompt, kind });
    await client.query(`INSERT INTO admin_audit_log (admin_id, method, path, status, body, ip) VALUES ($1,'AI','/admin/ai/generate',200,$2,$3)`, [req.adminId ?? null, JSON.stringify({ kind, prompt: prompt.slice(0, 200) }), req.ip ?? null]).catch(() => {});
    res.json({ text });
  } catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
