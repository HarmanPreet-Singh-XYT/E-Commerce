"use client"
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { adminInvoiceSettings, adminSaveInvoiceSettings } from '@/app/api/admin';
import { Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';

export default function InvoiceSettingsPage() {
  const [f, setF] = useState({ header: '', footer: '', accent: '#e8607c', showTaxId: true });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    adminInvoiceSettings().then(r => {
      if (r.status !== 200) return setMsg({ kind: 'error', text: r.error ?? 'Could not load invoice settings' });
      const s = r.data.settings;
      setF({ header: s.header ?? '', footer: s.footer ?? '', accent: s.accent ?? '#e8607c', showTaxId: s.showTaxId !== false });
      setLoaded(true);
    });
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^#[0-9a-fA-F]{6}$/.test(f.accent)) { setMsg({ kind: 'error', text: 'Use a hex colour like #e8607c' }); return; }
    setBusy(true);
    await run(setMsg, () => adminSaveInvoiceSettings({ header: f.header.trim() || null, footer: f.footer.trim() || null, accent: f.accent, showTaxId: f.showTaxId }), 'Invoice settings saved');
    setBusy(false);
  };

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Invoices &amp; receipts</h1>
        <p className="mt-1 text-sm text-gray-600">Dressing used by the 80mm POS receipt and the parcel sticker. Print any document from an order.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!loaded && !msg && <Notice kind="ok">Loading the current invoice settings…</Notice>}
      <Card title="Invoice header &amp; footer">
        <form onSubmit={save} className="space-y-4">
          <label className="block text-sm text-gray-700">Header<input maxLength={200} className={`${inputCls} mt-1 w-full`} value={f.header} onChange={e => setF({ ...f, header: e.target.value })} placeholder="Thanks for shopping with us" /></label>
          <label className="block text-sm text-gray-700">Footer<textarea rows={2} maxLength={500} className={`${inputCls} mt-1 w-full`} value={f.footer} onChange={e => setF({ ...f, footer: e.target.value })} placeholder="Returns within 30 days · support@example.com" /></label>
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm text-gray-700">Accent colour<input type="color" className="mt-1 block h-10 w-20 rounded border border-gray-300" value={f.accent} onChange={e => setF({ ...f, accent: e.target.value })} /></label>
            <label className="flex items-center gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.showTaxId} onChange={e => setF({ ...f, showTaxId: e.target.checked })} /> Show the store tax id</label>
          </div>
          <Button disabled={busy || !loaded}>{!loaded ? 'Loading…' : 'Save'}</Button>
        </form>
      </Card>
      <Card title="Printing">
        <p className="text-sm text-gray-600">Open an order and use <strong>Invoice</strong>, <strong>POS receipt</strong> or <strong>Sticker</strong>. <Link href="/admin/orders" className="text-primary-700 hover:underline">Go to orders</Link>.</p>
      </Card>
    </div>
  );
}
