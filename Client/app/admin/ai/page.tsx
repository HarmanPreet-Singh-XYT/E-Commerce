"use client"
import { useEffect, useState } from 'react';
import { adminAi, adminAiGenerate } from '@/app/api/admin';
import { Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';

export default function AdminAi() {
  const [state, setState] = useState<any>(null);
  const [kind, setKind] = useState('product description');
  const [prompt, setPrompt] = useState('');
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { adminAi().then(r => { if (r.status === 200) setState(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load AI settings' }); }); }, []);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">AI Studio</h1><p className="mt-1 text-sm text-gray-600">Draft product copy and SEO text. The model is only called after you press Generate, and no customer data is sent.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {state?.configured && <p className="text-xs text-gray-500">Using {state.provider} ({state.model}).</p>}
      {state && !state.configured && <Notice kind="ok">Add <code>OPENAI_API_KEY</code>, <code>ANTHROPIC_API_KEY</code> or <code>GEMINI_API_KEY</code> to the server environment to turn this on. Set <code>AI_PROVIDER</code> to choose when more than one is present.</Notice>}
      <Card title="Generate copy">
        <form className="space-y-3" onSubmit={async e => {
          e.preventDefault(); setBusy(true);
          if (await run(setMsg, async () => { const r = await adminAiGenerate(prompt, kind); if (r.status === 200) setText(r.data.text); return r; }, 'Draft ready')) { /* success */ }
          setBusy(false);
        }}>
          <label className="block text-sm font-medium text-gray-800">What do you need?<select className={`${inputCls} mt-1 w-full`} value={kind} onChange={e => setKind(e.target.value)}><option>product description</option><option>product title</option><option>SEO meta description</option><option>campaign banner text</option></select></label>
          <label className="block text-sm font-medium text-gray-800">Brief<textarea required rows={5} maxLength={4000} className={`${inputCls} mt-1 w-full`} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="A lightweight cotton tote for everyday shopping, natural colour, 40×35 cm." /></label>
          <Button disabled={busy || !state?.configured}>Generate</Button>
        </form>
      </Card>
      {text && <Card title="Draft" action={<Button variant="ghost" onClick={() => navigator.clipboard.writeText(text).then(() => setMsg({ kind: 'ok', text: 'Draft copied to your clipboard.' })).catch(() => setMsg({ kind: 'error', text: 'Could not copy automatically. Select the text and copy it.' }))}>Copy</Button>}><p className="whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">{text}</p></Card>}
    </div>
  );
}
