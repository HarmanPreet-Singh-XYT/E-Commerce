"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminDeleteReview, adminReviews } from '@/app/api/admin';
import { Button, Card, Empty, Notice, Pager, inputCls, run, when } from '@/components/Admin/ui';

export default function AdminReviews() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [rating, setRating] = useState('');
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await adminReviews({ page, q: query, rating: rating ? Number(rating) : undefined });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load reviews' });
  }, [page, query, rating]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Reviews</h1><p className="mt-1 text-sm text-gray-600">Remove spam or abusive reviews. The product’s star average is recalculated automatically.</p></div>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search reviews" className={`${inputCls} w-72`} placeholder="Text, customer or product" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Stars" className={inputCls} value={rating} onChange={e => { setPage(1); setRating(e.target.value); }}>
          <option value="">All ratings</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}
        </select>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.reviews.length === 0 ? <Empty>No reviews match.</Empty> : (
          <ul className="divide-y divide-gray-100">
            {data.reviews.map((r: any) => (
              <li key={r.reviewid} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 max-w-2xl">
                  <div className="text-sm"><span className="font-semibold">{'★'.repeat(r.rating)}<span className="text-gray-300">{'★'.repeat(5 - r.rating)}</span></span> <span className="font-medium">{r.title}</span></div>
                  <p className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{r.comment}</p>
                  <p className="mt-1 text-xs text-gray-500">{r.username} ({r.email}) on <a className="text-primary-700 hover:underline" href={`/admin/products/${r.productid}`}>{r.product}</a> · {when(r.createdat)}</p>
                </div>
                <Button variant="danger" onClick={async () => { if (confirm('Delete this review?') && await run(setMsg, () => adminDeleteReview(r.reviewid), 'Review deleted')) load(); }}>Delete</Button>
              </li>
            ))}
          </ul>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
