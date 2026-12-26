"use client"
import { useEffect, useState } from 'react';
import { adminSaveSettings, adminSettings } from '@/app/api/admin';
import { Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';

const FIELDS: { key: string; label: string; help: string; step?: string; blankMeans?: string; max?: string; toggle?: boolean }[] = [
  { key: 'shippingFlat', label: 'Flat shipping charge', help: 'Charged on every order unless a shipping rate for the country, a coupon, or the free-shipping threshold applies.', step: '0.01' },
  { key: 'freeShippingThreshold', label: 'Free shipping over', help: 'Orders at or above this amount (after discounts) ship free.', step: '0.01', blankMeans: 'Never' },
  { key: 'codFee', label: 'Cash on delivery fee', help: 'Added to cash-on-delivery orders.', step: '0.01' },
  { key: 'taxRatePercent', label: 'Sales tax (%)', help: 'Added to every order, e.g. 8.5.', step: '0.01', max: '100' },
  { key: 'taxReducedPercent', label: 'Reduced tax rate (%)', help: 'Rate for products in the reduced tax class (e.g. food or books).', step: '0.01', max: '100' },
  { key: 'riskMediumThreshold', label: 'Risk score: medium at', help: 'Orders scoring at or above this are marked medium risk.', step: '1', max: '100' },
  { key: 'riskHighThreshold', label: 'Risk score: high at', help: 'Orders scoring at or above this are marked high risk.', step: '1', max: '100' },
  { key: 'riskHoldThreshold', label: 'Risk score: hold orders at', help: 'Orders scoring at or above this are held for review before fulfilment.', step: '1', max: '100' },
  { key: 'returnWindowDays', label: 'Return window (days)', help: 'How long after delivery a customer can request a return.', step: '1' },
  { key: 'deliveryDays', label: 'Delivery estimate (days)', help: 'Used for the estimated delivery date on new orders.', step: '1' },
  { key: 'fxMarkupPercent', label: 'Currency conversion markup (%)', help: 'Added to the exchange rate when a customer pays in another currency, to cover the card network’s conversion cost. 0 charges the plain rate.', step: '0.1', max: '100' },
  { key: 'commissionPercent', label: 'Seller commission (%)', help: 'The share of each seller item’s price the store keeps. A seller can have their own rate, and a change only affects new orders.', step: '0.01', max: '100' },
  { key: 'lowStockThreshold', label: 'Low-stock warning at', help: 'Products at or below this many units show up under “Low stock”.', step: '1' },
  { key: 'newsletterDoubleOptIn', label: 'Newsletter double opt-in', help: 'When on, new subscribers must click a confirmation link before they count as subscribed.', step: '1', toggle: true },
  { key: 'vendorRegistrationOpen', label: 'Seller applications open', help: '0 closes the “Sell on this store” application form. Existing sellers keep working.', step: '1', toggle: true },
  { key: 'vendorRequirePlan', label: 'Require a vendor plan when applying', help: 'When on, applicants must choose a plan before their application is accepted.', step: '1', toggle: true },
  { key: 'affiliateCommissionPercent', label: 'Affiliate commission (%)', help: 'The default share of a referred order’s goods value an affiliate earns. Each affiliate can have their own rate.', step: '0.01', max: '100' },
  { key: 'affiliateCookieDays', label: 'Affiliate referral window (days)', help: 'How long a referral link keeps credit if the visitor orders later.', step: '1' },
  { key: 'referralRewardCredit', label: 'Referrer store credit', help: 'Credit the referrer earns when a friend’s first order reaches the minimum.', step: '0.01' },
  { key: 'referralFriendCredit', label: 'Friend store credit', help: 'Credit the new customer gets after that same first order.', step: '0.01' },
  { key: 'referralMinOrder', label: 'Referral minimum order', help: 'The friend’s first order (goods value) must reach this before rewards are given.', step: '0.01' },
  { key: 'storeCreditMaxPercent', label: 'Store credit limit (% of order)', help: 'The most of an order that can be paid with store credit. 0 turns credit off at checkout.', step: '0.01', max: '100' },
  { key: 'settlementScheduleDays', label: 'Automatic settlement runs (days)', help: '0 keeps runs manual. A number creates a draft settlement run every N days for the previous N days.', step: '1' },
  { key: 'maintenanceMode', label: 'Maintenance mode', help: 'When on, shoppers see a maintenance screen. The admin area and API keep working.', step: '1', toggle: true },
];

export default function AdminSettings() {
  const [data, setData] = useState<any>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [text, setText] = useState({ announcementText: '', announcementLink: '', announcementActive: false, ga4Id: '', gtmId: '', metaPixelId: '', tiktokPixelId: '', plausibleDomain: '' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const applyText = (t: any) => {
    if (!t) return;
    const val = (k: string) => t[k]?.value ?? '';
    const active = val('announcementActive');
    setText({
      announcementText: val('announcementText'), announcementLink: val('announcementLink'), announcementActive: active === '1' || active === 1 || active === true,
      ga4Id: val('ga4Id'), gtmId: val('gtmId'), metaPixelId: val('metaPixelId'), tiktokPixelId: val('tiktokPixelId'), plausibleDomain: val('plausibleDomain'),
    });
  };
  const apply = (s: any) => {
    if (!s) return;
    setData(s);
    setF(Object.fromEntries(FIELDS.map(x => [x.key, s[x.key]?.value == null ? '' : String(s[x.key].value)])));
  };
  useEffect(() => { adminSettings().then(r => { if (r.status !== 200) return setMsg({ kind: 'error', text: r.error ?? 'Could not load settings' }); apply(r.data.settings); applyText(r.data.text); }); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    // Only send what changed, so untouched settings keep following the server's configuration.
    const body: Record<string, number | string | null> = {};
    for (const x of FIELDS) {
      const cur = data[x.key].value === null ? '' : String(data[x.key].value);
      if (f[x.key] !== cur) body[x.key] = f[x.key] === '' ? (x.blankMeans ? '' : null) : Number(f[x.key]);
    }
    if (Object.keys(body).length === 0) { setMsg({ kind: 'ok', text: 'Nothing changed.' }); setBusy(false); return; }
    let next: any = null;
    const ok = await run(setMsg, async () => { const r = await adminSaveSettings(body); if (r.status === 200) next = r.data.settings; return r; }, 'Settings saved. They apply to new orders straight away.');
    if (ok && next) apply(next);
    setBusy(false);
  };
  const reset = async (key: string) => {
    setBusy(true);
    let next: any = null;
    if (await run(setMsg, async () => { const r = await adminSaveSettings({ [key]: null }); if (r.status === 200) next = r.data.settings; return r; }, 'Back to the server default')) apply(next);
    setBusy(false);
  };
  const saveText = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      announcementText: text.announcementText,
      announcementLink: text.announcementLink,
      announcementActive: text.announcementActive ? '1' : '0',
      ga4Id: text.ga4Id, gtmId: text.gtmId, metaPixelId: text.metaPixelId, tiktokPixelId: text.tiktokPixelId, plausibleDomain: text.plausibleDomain,
    };
    let next: any = null;
    if (await run(setMsg, async () => { const r = await adminSaveSettings(body); if (r.status === 200) next = r.data.text; return r; }, 'Saved. Storefront changes apply on the next page load.')) applyText(next);
    setBusy(false);
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Store settings</h1><p className="mt-1 text-sm text-gray-600">Amounts are in {data ? 'your store currency' : '…'}. Currency itself is set in the server configuration.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && <Card><form onSubmit={save} className="space-y-4">
        {FIELDS.map(x => (
          <div key={x.key}>
            <label className="block text-sm font-medium text-gray-800" htmlFor={x.key}>{x.label}</label>
            <div className="mt-1 flex items-center gap-3">
              {x.toggle
                ? <input id={x.key} type="checkbox" role="switch" className="h-5 w-5 accent-primary-600" checked={f[x.key] === '1'} onChange={e => setF({ ...f, [x.key]: e.target.checked ? '1' : '0' })} />
                : <input id={x.key} type="number" min="0" max={x.max} step={x.step} className={`${inputCls} w-40`} value={f[x.key] ?? ''} placeholder={x.blankMeans ?? ''} onChange={e => setF({ ...f, [x.key]: e.target.value })} />}
              <span className="text-xs text-gray-500">{data[x.key]?.source === 'admin' ? 'Set here' : data[x.key]?.source === 'environment' ? 'From server config' : 'Default'}</span>
              {data[x.key]?.source === 'admin' && <button type="button" disabled={busy} className="text-xs font-medium text-primary-700 hover:underline disabled:opacity-50" onClick={() => reset(x.key)}>Use server default</button>}
            </div>
            <p className="mt-1 text-xs text-gray-500">{x.help}{x.blankMeans ? ` Leave blank for: ${x.blankMeans}.` : ''}</p>
          </div>
        ))}
        <Button disabled={busy}>Save settings</Button>
      </form></Card>}
      {data && <Card title="Announcement bar">
        <form onSubmit={saveText} className="space-y-4">
          <label className="flex items-center gap-2 text-sm text-gray-800">
            <input type="checkbox" checked={text.announcementActive} onChange={e => setText({ ...text, announcementActive: e.target.checked })} /> Show the announcement bar above the navigation
          </label>
          <div>
            <label className="block text-sm font-medium text-gray-800" htmlFor="announcementText">Message</label>
            <input id="announcementText" maxLength={500} className={`${inputCls} mt-1 w-full`} value={text.announcementText} onChange={e => setText({ ...text, announcementText: e.target.value })} placeholder="Free shipping on orders over $50" />
            <p className="mt-1 text-xs text-gray-500">Keep it short; it is shown on one line on phones.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-800" htmlFor="announcementLink">Link (optional)</label>
            <input id="announcementLink" maxLength={255} className={`${inputCls} mt-1 w-full`} value={text.announcementLink} onChange={e => setText({ ...text, announcementLink: e.target.value })} placeholder="/categories/phones" />
            <p className="mt-1 text-xs text-gray-500">A path like <code className="rounded-sm bg-gray-100 px-1">/collections/sale</code> or a full https link. Leave blank for plain text.</p>
          </div>
          <Button disabled={busy}>Save announcement</Button>
        </form>
      </Card>}
      {data && <Card title="Analytics & pixels">
        <form onSubmit={saveText} className="space-y-3">
          <p className="text-xs text-gray-500">Tags load only after a shopper accepts analytics. Leave a field blank to turn that tag off.</p>
          {([
            ['ga4Id', 'Google Analytics 4 measurement ID', 'G-XXXXXXXXXX'],
            ['gtmId', 'Google Tag Manager container', 'GTM-XXXXXXX'],
            ['metaPixelId', 'Meta pixel ID', '1234567890'],
            ['tiktokPixelId', 'TikTok pixel ID', 'XXXXXXXXXXXX'],
            ['plausibleDomain', 'Plausible domain', 'example.com'],
          ] as [keyof typeof text, string, string][]).map(([k, label, placeholder]) => (
            <label key={k} className="block text-sm font-medium text-gray-800">{label}
              <input maxLength={120} className={`${inputCls} mt-1 w-full`} value={String(text[k] ?? '')} placeholder={placeholder} onChange={e => setText({ ...text, [k]: e.target.value })} />
            </label>
          ))}
          <Button disabled={busy}>Save tags</Button>
        </form>
      </Card>}
    </div>
  );
}
