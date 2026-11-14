"use client"
import { useCallback, useEffect, useState } from 'react';
import { sellerCapabilities, sellerRequestAccess } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const LABELS: Record<string, string> = {
  catalog: 'Products', orders: 'Orders', discounts: 'Coupons', pos: 'Point of sale', storefront: 'Storefront',
  staff: 'Staff', inbox: 'Messages', payouts: 'Payouts', boosts: 'Boosts', analytics: 'Reports', ai_studio: 'AI Studio',
};

function CapabilityRow({ c, onSaved, setMsg }: { c: any; onSaved: () => void; setMsg: (m: { kind: 'error' | 'ok'; text: string } | null) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div>
        <span className="font-medium text-gray-900">{LABELS[c.capability] ?? c.capability}</span>{' '}
        {!c.available ? <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Coming soon</span>
          : c.enabled ? <Badge value="Confirmed" /> : c.requested ? <Badge value="Requested" /> : <Badge value="Cancelled" />}
        <span className="ml-2 text-xs text-gray-500">{!c.available ? 'Not part of the dashboard yet' : c.enabled ? 'Enabled' : c.requested ? 'Waiting for the store' : 'Not enabled'}</span>
      </div>
      {c.available && !c.enabled && !c.requested && (
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={`Reason for ${c.capability}`} className={`${inputCls} w-56`} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why do you need it?" />
          <Button disabled={busy} onClick={async () => { setBusy(true); if (await run(setMsg, () => sellerRequestAccess(c.capability, reason.trim() || undefined), 'Request sent to the store')) onSaved(); setBusy(false); }}>Request access</Button>
        </div>
      )}
    </li>
  );
}

export default function SellerAccess() {
  const [caps, setCaps] = useState<any[] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await sellerCapabilities();
    if (r.status === 200) setCaps(r.data.capabilities); else setMsg({ kind: 'error', text: r.error ?? 'Could not load capabilities' });
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Access</h1>
        <p className="mt-1 text-sm text-gray-600">Parts of the dashboard your shop can use. Ask the store for anything that is off.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!caps ? <Empty>Loading&hellip;</Empty> : <ul className="divide-y divide-gray-100">{caps.map(c => <CapabilityRow key={c.capability} c={c} onSaved={load} setMsg={setMsg} />)}</ul>}
      </Card>
    </div>
  );
}
