"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminQuotes, adminUpdateQuote } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

function QuoteRow({ q, reload, setMsg }: { q: any; reload: () => void; setMsg: (m: { kind: 'error' | 'ok'; text: string } | null) => void }) {
  const [price, setPrice] = useState<string>(q.offered_price == null ? '' : String(q.offered_price));
  const [note, setNote] = useState<string>(q.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const n = Number(price);
    if (!Number.isFinite(n) || n <= 0) { setMsg({ kind: 'error', text: 'Enter the price you are offering' }); return; }
    setBusy(true);
    if (await run(setMsg, () => adminUpdateQuote(q.quoteid, { status: 'offer_sent', offeredPrice: n, note: note.trim() || undefined }), 'Offer emailed to the customer')) reload();
    setBusy(false);
  };
  return (
    <li className="rounded-md border border-gray-200 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="font-medium text-gray-900">{q.title}</span> <Badge value={q.status === 'offer_sent' ? 'Requested' : q.status === 'requested' ? 'Confirmed' : q.status === 'accepted' ? 'Delivered' : 'Cancelled'} /> <span className="text-xs text-gray-500">{q.status}</span>
          <p className="mt-1 text-xs text-gray-500">{q.quantity} × · list {money(q.list_price)} · {q.email} · {when(q.createdat)}</p>
          {q.message && <p className="mt-1 whitespace-pre-line text-gray-700">{q.message}</p>}
          {q.admin_note && <p className="mt-1 text-xs text-gray-500">Note: {q.admin_note}</p>}
        </div>
        {q.offered_price != null && <p className="font-semibold">{money(q.offered_price)} each</p>}
      </div>
      {['requested', 'offer_sent'].includes(q.status) && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs text-gray-600">Offer per item ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 block w-32`} value={price} onChange={e => setPrice(e.target.value)} /></label>
          <label className="min-w-48 flex-1 text-xs text-gray-600">Note (optional)<input className={`${inputCls} mt-1 block w-full`} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} /></label>
          <Button disabled={busy} onClick={send}>{q.status === 'offer_sent' ? 'Send again' : 'Send offer'}</Button>
          <Button variant="ghost" disabled={busy} onClick={async () => { if (await run(setMsg, () => adminUpdateQuote(q.quoteid, { status: 'closed' }), 'Quote closed')) reload(); }}>Close</Button>
        </div>
      )}
    </li>
  );
}

export default function Quotes() {
  const [status, setStatus] = useState('');
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminQuotes(status || undefined);
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load quotes' });
  }, [status]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Quotes</h1>
          <p className="mt-1 text-sm text-gray-600">Requests for “price on request” products. Sending an offer emails the customer accept/decline links.</p>
        </div>
        <label className="text-sm text-gray-700">Status
          <select className={`${inputCls} ml-2`} value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All</option>{['requested', 'offer_sent', 'accepted', 'declined', 'closed'].map(s => <option key={s} value={s}>{s}</option>)}
          </select></label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.quotes.length === 0 ? <Empty>No quote requests.</Empty> : (
          <ul className="space-y-2">{data.quotes.map((q: any) => <QuoteRow key={q.quoteid} q={q} reload={load} setMsg={setMsg} />)}</ul>
        )}
      </Card>
    </div>
  );
}
