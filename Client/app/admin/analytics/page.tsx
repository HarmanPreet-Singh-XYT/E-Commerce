"use client"
import { useEffect, useState } from 'react';
import { adminAnalytics } from '@/app/api/analytics';
import { Card, Empty, Notice, Stat, inputCls } from '@/components/Admin/ui';

const pct = (n: number, total: number) => total > 0 ? `${Math.round((n / total) * 100)}%` : '0%';

export default function AdminAnalytics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setMsg(null);
    adminAnalytics(days).then(r => { if (r.status === 200) { setData(r.data); setMsg(null); } else { setData(null); setMsg(r.error ?? 'Could not load analytics'); } });
  }, [days]);
  const max = Math.max(1, ...(data?.daily ?? []).map((d: any) => d.views));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold text-gray-900">Traffic</h1><p className="mt-1 text-sm text-gray-600">First-party page views. Only visitors who accepted analytics are counted.</p></div>
        <label className="text-sm text-gray-700">Last
          <select className={inputCls} value={days} onChange={e => setDays(Number(e.target.value))}>
            <option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
          </select>
        </label>
      </div>
      {msg && <Notice kind="error">{msg}</Notice>}
      {!data && !msg ? <p className="text-sm text-gray-500">Loading&hellip;</p> : !data ? null : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Page views" value={data.views} />
          <Stat label="Visitors" value={data.visitors} />
          <Stat label="Sessions" value={data.sessions} />
          <Stat label="Views per visitor" value={data.visitors ? (data.views / data.visitors).toFixed(1) : '0'} />
        </div>
        <Card title="Daily views">
          {data.daily.length === 0 ? <Empty>No traffic recorded yet.</Empty> : (
            <div className="space-y-1">{data.daily.map((d: any) => (
              <div key={d.day} className="flex items-center gap-2 text-xs">
                <span className="w-20 shrink-0 text-gray-500">{d.day}</span>
                <div className="h-3 flex-1 rounded-sm bg-gray-100"><div className="h-3 rounded-sm bg-primary-500" style={{ width: `${(d.views / max) * 100}%` }} /></div>
                <span className="w-16 text-right text-gray-600">{d.views} · {d.visitors}</span>
              </div>
            ))}</div>
          )}
        </Card>
        <div className="grid gap-4 lg:grid-cols-2">
          {[['Top pages', data.pages, 'path'], ['Sources', data.sources, 'source'], ['Countries', data.countries, 'country'], ['Devices', data.devices, 'device']].map(([title, rows, key]: any) => (
            <Card key={title} title={title}>
              {rows.length === 0 ? <Empty>Nothing yet.</Empty> : (
                <ul className="space-y-1 text-sm">{rows.map((r: any, i: number) => (
                  <li key={i} className="flex items-center justify-between gap-3"><span className="truncate text-gray-700">{r[key] ?? 'Unknown'}</span><span className="shrink-0 text-xs text-gray-500">{r.views} <span className="ml-1">{pct(r.views, data.views)}</span></span></li>
                ))}</ul>
              )}
            </Card>
          ))}
        </div>
      </>}
    </div>
  );
}
