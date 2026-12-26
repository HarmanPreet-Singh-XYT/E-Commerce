"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { sellerReviews } from '@/app/api/seller';
import { Card, Empty, Notice, Pager, when } from '@/components/Admin/ui';

export default function SellerReviews() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await sellerReviews({ page });
    if (r.status === 200) { setRows(r.data.reviews); setTotal(Number(r.data.total ?? r.data.reviews.length)); setError(null); }
    else { setRows([]); setError(r.error ?? 'Could not load reviews'); }
  }, [page]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Customer reviews</h1><p className="mt-1 text-sm text-gray-600">What shoppers say about your products. To report an abusive review, contact the store.</p></div>
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        {!rows ? <Empty>Loading&hellip;</Empty> : rows.length === 0 ? <Empty>No reviews yet.</Empty> : (
          <ul className="divide-y divide-gray-100">{rows.map(r => (
            <li key={r.reviewid} className="py-3 text-sm"><div><span className="font-semibold">{'★'.repeat(r.rating)}<span className="text-gray-300">{'★'.repeat(5 - r.rating)}</span></span> <span className="font-medium">{r.title}</span></div>
              <p className="mt-1 whitespace-pre-line break-words text-gray-700">{r.comment}</p>
              <p className="mt-1 text-xs text-gray-500">{r.username} on <Link className="text-primary-700 hover:underline" href={`/product/${r.productid}`}>{r.product}</Link> · {when(r.createdat)}</p></li>
          ))}</ul>
        )}
        {rows && <Pager page={page} total={total} limit={20} onPage={setPage} />}
      </Card>
    </div>
  );
}
