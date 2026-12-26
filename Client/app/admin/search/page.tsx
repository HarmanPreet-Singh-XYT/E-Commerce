"use client"
import { useEffect, useState } from 'react';
import { adminSearchInsights } from '@/app/api/admin';
import { Card, Empty, Notice, Stat, inputCls, when } from '@/components/Admin/ui';

export default function SearchInsights() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setD(null);
    adminSearchInsights(days).then(r => { if (r.status === 200) { setD(r.data); setError(null); } else { setD(null); setError(r.error ?? 'Could not load search data'); } });
  }, [days]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold text-gray-900">Search insights</h1><p className="mt-1 text-sm text-gray-600">What shoppers look for. Searches that found nothing show demand the catalogue misses.</p></div>
        <select aria-label="Period" className={inputCls} value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {!d && !error ? <Empty>Loading&hellip;</Empty> : !d ? null : <>
        <div className="grid gap-3 sm:grid-cols-3"><Stat label="Searches" value={d.searches} /><Stat label="Found nothing" value={d.empty} hint={d.searches ? `${Math.round((d.empty / d.searches) * 100)}% of searches` : undefined} /><Stat label="Different terms" value={d.terms} /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Searches with no results">
            {d.noResults.length === 0 ? <Empty>Every search found something.</Empty> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Term</th><th>Times</th><th>Last</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{d.noResults.map((r: any) => <tr key={r.term}><td className="py-2">{r.term}</td><td>{r.searches}</td><td>{when(r.last_seen)}</td></tr>)}</tbody></table></div>}
          </Card>
          <Card title="Most searched">
            {d.top.length === 0 ? <Empty>No searches yet.</Empty> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Term</th><th>Times</th><th>Results</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{d.top.map((r: any) => <tr key={r.term}><td className="py-2">{r.term}</td><td>{r.searches}</td><td>{r.results}</td></tr>)}</tbody></table></div>}
          </Card>
        </div>
      </>}
    </div>
  );
}
