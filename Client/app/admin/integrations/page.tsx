"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminApiKeys, adminCreateApiKey, adminUpdateApiKey, adminDeleteApiKey,
  adminWebhookEndpoints, adminCreateWebhookEndpoint, adminUpdateWebhookEndpoint,
  adminDeleteWebhookEndpoint, adminTestWebhookEndpoint, adminDispatchWebhooks,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

const SCOPE_LABELS: Record<string, string> = {
  'orders:read': 'Read orders', 'orders:write': 'Change orders',
  'products:read': 'Read products', 'products:write': 'Change products',
  'customers:read': 'Read customers', 'inventory:read': 'Read stock', 'inventory:write': 'Change stock',
  '*': 'Everything (all scopes)',
};

export default function AdminIntegrations() {
  const [tab, setTab] = useState<'keys' | 'webhooks'>('keys');
  const [keys, setKeys] = useState<{ keys: any[]; availableScopes: string[] } | null>(null);
  const [hooks, setHooks] = useState<{ endpoints: any[]; recent: any[]; availableEvents: string[] } | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Shown once, immediately after creation, and never fetchable again.
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [freshSecret, setFreshSecret] = useState<string | null>(null);

  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>(['orders:read']);
  const [keyExpiry, setKeyExpiry] = useState('');

  const [hookUrl, setHookUrl] = useState('');
  const [hookDesc, setHookDesc] = useState('');
  const [hookEvents, setHookEvents] = useState<string[]>(['order.created']);

  const loadKeys = useCallback(async () => {
    const r = await adminApiKeys();
    if (r.status === 200) setKeys(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load API keys' });
  }, []);
  const loadHooks = useCallback(async () => {
    const r = await adminWebhookEndpoints();
    if (r.status === 200) setHooks(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load webhook endpoints' });
  }, []);
  useEffect(() => { loadKeys(); loadHooks(); }, [loadKeys, loadHooks]);

  const toggle = (list: string[], v: string) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyScopes.length) { setMsg({ kind: 'error', text: 'Choose at least one scope.' }); return; }
    setBusy(true);
    setFreshKey(null);
    const r = await adminCreateApiKey({ name: keyName.trim(), scopes: keyScopes, expiresAt: keyExpiry || undefined });
    if (r.status === 201) {
      setFreshKey(r.data.key);
      setMsg({ kind: 'ok', text: 'Key created. Copy it now: it cannot be shown again.' });
      setKeyName(''); setKeyExpiry(''); setKeyScopes(['orders:read']);
      await loadKeys();
    } else setMsg({ kind: 'error', text: r.error ?? 'Could not create the key' });
    setBusy(false);
  };

  const createHook = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFreshSecret(null);
    const r = await adminCreateWebhookEndpoint({ url: hookUrl.trim(), description: hookDesc.trim() || undefined, events: hookEvents.length ? hookEvents : undefined });
    if (r.status === 201) {
      setFreshSecret(r.data.secret);
      setMsg({ kind: 'ok', text: 'Endpoint added. Copy the signing secret now: it cannot be shown again.' });
      setHookUrl(''); setHookDesc(''); setHookEvents(['order.created']);
      await loadHooks();
    } else setMsg({ kind: 'error', text: r.error ?? 'Could not add the endpoint' });
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Integrations</h1>
        <p className="mt-1 text-sm text-gray-600">
          Connect the store to an ERP, warehouse, accounting tool or your own scripts. Keys are scoped and revocable;
          webhooks tell your endpoint when something happens.
        </p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <div className="flex gap-2">
        <Button variant={tab === 'keys' ? 'primary' : 'ghost'} onClick={() => setTab('keys')}>API keys</Button>
        <Button variant={tab === 'webhooks' ? 'primary' : 'ghost'} onClick={() => setTab('webhooks')}>Webhooks</Button>
      </div>

      {tab === 'keys' && (
        <>
          {freshKey && (
            <Card title="Your new key">
              <p className="mb-2 text-sm text-gray-600">Copy this now. It is stored hashed, so it can never be shown again.</p>
              <code className="block break-all rounded-md bg-gray-900 px-3 py-2 font-mono text-xs text-green-300">{freshKey}</code>
              <p className="mt-2 text-xs text-gray-500">Send it as <code className="rounded bg-gray-100 px-1">Authorization: Bearer &lt;key&gt;</code> to <code className="rounded bg-gray-100 px-1">/api/v1/…</code></p>
            </Card>
          )}

          <Card title="New API key">
            <form onSubmit={createKey} className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-gray-700">Name
                <input required maxLength={80} className={`${inputCls} mt-1 w-full`} placeholder="Acme ERP" value={keyName} onChange={e => setKeyName(e.target.value)} />
              </label>
              <label className="text-sm text-gray-700">Expires <span className="text-xs text-gray-500">(optional)</span>
                <input type="date" className={`${inputCls} mt-1 w-full`} value={keyExpiry} onChange={e => setKeyExpiry(e.target.value)} />
              </label>
              <fieldset className="sm:col-span-2">
                <legend className="text-sm text-gray-700">Scopes</legend>
                <div className="mt-2 grid gap-1 sm:grid-cols-2">
                  {(keys?.availableScopes ?? []).map(s => (
                    <label key={s} className="flex items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={keyScopes.includes(s)} onChange={() => setKeyScopes(prev => toggle(prev, s))} />
                      {SCOPE_LABELS[s] ?? s} <span className="text-xs text-gray-400">{s}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="sm:col-span-2"><Button disabled={busy}>Create key</Button></div>
            </form>
          </Card>

          <Card title="Keys">
            {!keys ? <Empty>Loading&hellip;</Empty> : keys.keys.length === 0 ? <Empty>No keys yet.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Name</th><th className="pr-4">Key</th><th className="pr-4">Scopes</th><th className="pr-4">Last used</th><th className="pr-4">Expires</th><th className="pr-4">Status</th><th /></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {keys.keys.map(k => (
                      <tr key={k.keyid}>
                        <td className="py-2 pr-4 font-medium">{k.name}</td>
                        <td className="pr-4 font-mono text-xs">{k.key_prefix}…</td>
                        <td className="pr-4 text-xs">{k.scopes === '*' ? 'all' : k.scopes}</td>
                        <td className="pr-4 text-xs text-gray-500">{k.last_used_at ? when(k.last_used_at) : 'never'}</td>
                        <td className="pr-4 text-xs text-gray-500">{k.expires_at ? String(k.expires_at).slice(0, 10) : '—'}</td>
                        <td className="pr-4"><Badge value={k.active ? 'Confirmed' : 'Cancelled'} /></td>
                        <td className="space-x-2 text-right whitespace-nowrap">
                          <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateApiKey(k.keyid, { active: !k.active }), k.active ? 'Key revoked' : 'Key enabled')) loadKeys(); }}>{k.active ? 'Revoke' : 'Enable'}</Button>
                          <Button variant="danger" onClick={async () => { if (confirm(`Delete “${k.name}”? Anything using it will stop working.`) && await run(setMsg, () => adminDeleteApiKey(k.keyid), 'Key deleted')) loadKeys(); }}>Delete</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'webhooks' && (
        <>
          {freshSecret && (
            <Card title="Your signing secret">
              <p className="mb-2 text-sm text-gray-600">
                Verify every request by computing an HMAC-SHA256 of the raw body with this secret and comparing it to the
                <code className="mx-1 rounded bg-gray-100 px-1">X-Webhook-Signature</code> header (prefixed <code className="rounded bg-gray-100 px-1">sha256=</code>).
                It cannot be shown again.
              </p>
              <code className="block break-all rounded-md bg-gray-900 px-3 py-2 font-mono text-xs text-green-300">{freshSecret}</code>
            </Card>
          )}

          <Card title="New endpoint">
            <form onSubmit={createHook} className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-gray-700 sm:col-span-2">Endpoint URL
                <input required maxLength={500} className={`${inputCls} mt-1 w-full`} placeholder="https://erp.example.com/webhooks/store" value={hookUrl} onChange={e => setHookUrl(e.target.value)} />
              </label>
              <label className="text-sm text-gray-700">Description <span className="text-xs text-gray-500">(optional)</span>
                <input maxLength={120} className={`${inputCls} mt-1 w-full`} placeholder="Acme ERP" value={hookDesc} onChange={e => setHookDesc(e.target.value)} />
              </label>
              <fieldset className="sm:col-span-2">
                <legend className="text-sm text-gray-700">Events</legend>
                <div className="mt-2 grid gap-1 sm:grid-cols-3">
                  {(hooks?.availableEvents ?? []).map(ev => (
                    <label key={ev} className="flex items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={hookEvents.includes(ev)} onChange={() => setHookEvents(prev => toggle(prev, ev))} />
                      {ev}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-500">Select none to receive every event.</p>
              </fieldset>
              <div className="sm:col-span-2"><Button disabled={busy}>Add endpoint</Button></div>
            </form>
          </Card>

          <Card title="Endpoints" action={<Button variant="ghost" onClick={async () => { const r = await adminDispatchWebhooks(); if (r.status === 200) setMsg({ kind: 'ok', text: `Delivered ${r.data.delivered} of ${r.data.attempted} pending webhook(s).` }); await loadHooks(); }}>Send pending now</Button>}>
            {!hooks ? <Empty>Loading&hellip;</Empty> : hooks.endpoints.length === 0 ? <Empty>No endpoints yet.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">URL</th><th className="pr-4">Events</th><th className="pr-4">Pending</th><th className="pr-4">Last delivered</th><th className="pr-4">Status</th><th /></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {hooks.endpoints.map(e => (
                      <tr key={e.endpointid}>
                        <td className="py-2 pr-4">
                          <div className="break-all font-medium">{e.url}</div>
                          {e.description && <div className="text-xs text-gray-500">{e.description}</div>}
                        </td>
                        <td className="pr-4 text-xs">{e.events === '*' ? 'all events' : e.events.split(',').join(', ')}</td>
                        <td className="pr-4">{e.pending}{e.abandoned > 0 && <span className="text-red-600"> ({e.abandoned} given up)</span>}</td>
                        <td className="pr-4 text-xs text-gray-500">{e.last_delivered ? when(e.last_delivered) : 'never'}</td>
                        <td className="pr-4"><Badge value={e.active ? 'Confirmed' : 'Cancelled'} /></td>
                        <td className="space-x-2 text-right whitespace-nowrap">
                          <Button variant="ghost" onClick={async () => { await run(setMsg, () => adminTestWebhookEndpoint(e.endpointid), 'Test event sent'); await loadHooks(); }}>Test</Button>
                          <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateWebhookEndpoint(e.endpointid, { active: !e.active }), e.active ? 'Endpoint paused' : 'Endpoint enabled')) loadHooks(); }}>{e.active ? 'Pause' : 'Enable'}</Button>
                          <Button variant="danger" onClick={async () => { if (confirm('Delete this endpoint and its delivery history?') && await run(setMsg, () => adminDeleteWebhookEndpoint(e.endpointid), 'Endpoint deleted')) loadHooks(); }}>Delete</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Recent deliveries">
            {!hooks || hooks.recent.length === 0 ? <Empty>Nothing sent yet.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Event</th><th className="pr-4">Status</th><th className="pr-4">Tries</th><th className="pr-4">Code</th><th className="pr-4">When</th><th>Error</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {hooks.recent.map(d => (
                      <tr key={d.deliveryid}>
                        <td className="py-2 pr-4 font-mono text-xs">{d.event}</td>
                        <td className="pr-4"><Badge value={d.status === 'delivered' ? 'Delivered' : d.status === 'abandoned' ? 'Failed' : d.status === 'failed' ? 'Processing' : 'Pending'} /></td>
                        <td className="pr-4">{d.attempts}</td>
                        <td className="pr-4 text-xs">{d.response_code ?? '—'}</td>
                        <td className="pr-4 text-xs text-gray-500">{when(d.created_at)}</td>
                        <td className="text-xs text-red-600">{d.last_error ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
