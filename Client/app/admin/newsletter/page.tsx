"use client"
import { useEffect, useState } from 'react';
import { adminNewsletter } from '@/app/api/admin';
import { Badge, Card, Empty, Notice, Stat, when } from '@/components/Admin/ui';

export default function Newsletter() {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { adminNewsletter().then(r => { if (r.status === 200) setD(r.data); else setError(r.error ?? 'Could not load subscribers'); }); }, []);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Newsletter</h1><p className="mt-1 text-sm text-gray-600">People who joined from the sign-up box in the footer. The latest 1,000 are listed.</p></div>
      {error && <Notice kind="error">{error}</Notice>}
      {!d ? <Empty>Loading&hellip;</Empty> : <>
        <Stat label="Confirmed subscribers" value={d.active} hint="Pending addresses that have not clicked the confirmation link are not counted." />
        <Card>{d.subscribers.length === 0 ? <Empty><p className="font-medium text-gray-700">No subscribers yet</p><p className="mt-1">Visitors who use the sign-up box in the store footer appear here once they confirm their email.</p></Empty> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Email</th><th>Joined</th><th>Status</th></tr></thead>
          <tbody className="divide-y divide-gray-100">{d.subscribers.map((s: any) => <tr key={s.subscriberid}><td className="py-2">{s.email}</td><td>{when(s.subscribed_at)}</td><td>{s.unsubscribed_at ? <Badge value="Cancelled" /> : s.status === 'pending' ? <Badge value="Requested" /> : <Badge value="Confirmed" />}</td></tr>)}</tbody></table></div>}</Card>
      </>}
    </div>
  );
}
