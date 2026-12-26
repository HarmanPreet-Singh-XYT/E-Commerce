"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAccessRequests, adminDecideAccessRequest } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

export default function AccessRequests() {
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState<any[] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminAccessRequests(status || undefined);
    if (r.status === 200) setData(r.data.requests); else setMsg({ kind: 'error', text: r.error ?? 'Could not load requests' });
  }, [status]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Access requests</h1>
          <p className="mt-1 text-sm text-gray-600">Sellers asking for a capability their shop does not have. Approving turns it on immediately.</p>
        </div>
        <label className="text-sm text-gray-700">Status
          <select className={`${inputCls} ml-2`} value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All</option>{['pending', 'approved', 'rejected'].map(s => <option key={s} value={s}>{s}</option>)}
          </select></label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.length === 0 ? <Empty><p className="font-medium text-gray-700">No access requests</p><p className="mt-1">When a seller asks for a capability their shop does not have yet, it appears here for you to approve or decline.</p></Empty> : (
          <ul className="space-y-2">
            {data.map(r => (
              <li key={r.requestid} className="rounded-md border border-gray-200 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{r.company_name}</span> wants <span className="font-mono">{r.capability}</span> <Badge value={r.status === 'pending' ? 'Requested' : r.status === 'approved' ? 'Approved' : 'Rejected'} />
                    <p className="mt-1 text-xs text-gray-500">{when(r.createdat)}</p>
                    {r.reason && <p className="mt-1 text-gray-700">{r.reason}</p>}
                    {r.decided_at && <p className="mt-1 text-xs text-gray-500">Decided {when(r.decided_at)}{r.decided_by_email ? ` by ${r.decided_by_email}` : ''}</p>}
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex gap-2">
                      <Button onClick={async () => { if (confirm(`Enable ${r.capability} for ${r.company_name}? It turns on immediately.`) && await run(setMsg, () => adminDecideAccessRequest(r.requestid, 'approved'), `${r.capability} enabled for ${r.company_name}`)) load(); }}>Approve</Button>
                      <Button variant="ghost" onClick={async () => { if (confirm(`Reject ${r.company_name}'s request for ${r.capability}?`) && await run(setMsg, () => adminDecideAccessRequest(r.requestid, 'rejected'), 'Request rejected')) load(); }}>Reject</Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
