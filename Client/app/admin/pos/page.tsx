"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminPosCustomers, adminPosProducts, adminPosSale } from '@/app/api/admin';
import { Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

type P = { productid: number; title: string; sku?: string | null; barcode?: string | null; stock: number; discount: string; tax_class: string; imglink?: string | null };
type Line = { product: P; quantity: number };

export default function AdminPos() {
  const [q, setQ] = useState('');
  const [barcode, setBarcode] = useState('');
  const [products, setProducts] = useState<P[]>([]);
  const [cart, setCart] = useState<Line[]>([]);
  const [customerQ, setCustomerQ] = useState('');
  const [customers, setCustomers] = useState<any[]>([]);
  const [customer, setCustomer] = useState<any>(null);
  const [payment, setPayment] = useState<'cash' | 'card' | 'transfer'>('cash');
  const [sale, setSale] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const search = useCallback(async (term: string) => {
    const r = await adminPosProducts(term);
    if (r.status === 200) setProducts(r.data.products); else setMsg({ kind: 'error', text: r.error ?? 'Could not search products' });
  }, []);
  useEffect(() => { search(''); }, [search]);

  const add = (p: P) => setCart(c => {
    const found = c.find(l => l.product.productid === p.productid);
    return found ? c.map(l => l === found ? { ...l, quantity: l.quantity + 1 } : l) : [...c, { product: p, quantity: 1 }];
  });
  const setQty = (id: number, qty: number) => setCart(c => c.map(l => l.product.productid === id ? { ...l, quantity: Math.max(1, Math.min(999, qty)) } : l));
  const remove = (id: number) => setCart(c => c.filter(l => l.product.productid !== id));
  const subtotal = Math.round(cart.reduce((n, l) => n + Number(l.product.discount) * l.quantity, 0) * 100) / 100;

  const scan = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = barcode.trim();
    if (!term) return;
    const r = await adminPosProducts(term);
    if (r.status !== 200) return setMsg({ kind: 'error', text: r.error ?? 'Could not search' });
    if (r.data.products.length === 1) { add(r.data.products[0]); setBarcode(''); setMsg({ kind: 'ok', text: `${r.data.products[0].title} added` }); }
    else setProducts(r.data.products);
  };

  const searchCustomers = async () => {
    const r = await adminPosCustomers(customerQ);
    if (r.status === 200) setCustomers(r.data.customers);
  };

  const complete = async () => {
    if (cart.length === 0) return;
    setBusy(true);
    let out: any = null;
    if (await run(setMsg, async () => {
      const r = await adminPosSale({ payment_method: payment, customer_userid: customer?.userid, items: cart.map(l => ({ productid: l.product.productid, quantity: l.quantity })) });
      out = r;
      return r;
    }, 'Sale completed')) {
      if (out?.status === 201) { setSale(out.data); setCart([]); search(''); }
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Point of sale</h1><p className="mt-1 text-sm text-gray-600">In-store sale. Stock is taken from the catalogue immediately; the receipt is printable.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        <form onSubmit={scan} className="flex flex-wrap gap-2">
          <input aria-label="Scan barcode or SKU" autoFocus className={`${inputCls} w-64`} placeholder="Scan barcode / type SKU" value={barcode} onChange={e => setBarcode(e.target.value)} />
          <Button>Add</Button>
          <input aria-label="Search products" className={`${inputCls} w-64`} placeholder="Search products" value={q} onChange={e => { setQ(e.target.value); search(e.target.value); }} />
        </form>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title={`Products${products.length ? ` (${products.length})` : ''}`}>
            {products.length === 0 ? <Empty>No matching products.</Empty> : (
              <div className="grid max-h-[26rem] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {products.map(p => (
                  <button key={p.productid} type="button" onClick={() => add(p)} disabled={Number(p.stock) <= 0} className="rounded-lg border border-gray-200 p-2 text-left text-sm hover:border-primary-400 disabled:opacity-40 dark:border-gray-800">
                    {p.imglink ? <img src={p.imglink} alt="" className="mb-1 h-16 w-full rounded object-cover" /> : null}
                    <div className="line-clamp-2 font-medium text-gray-900 dark:text-gray-100">{p.title}</div>
                    <div className="mt-1 text-xs text-gray-500">{money(p.discount)} · {p.stock} in stock</div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
        <div>
          <Card title="Sale">
            <div className="space-y-2">
              {cart.length === 0 ? <Empty>Add a product.</Empty> : cart.map(l => (
                <div key={l.product.productid} className="rounded-md border border-gray-200 p-2 text-sm dark:border-gray-800">
                  <div className="flex justify-between gap-2"><span className="line-clamp-1">{l.product.title}</span><button type="button" className="text-xs text-red-600" onClick={() => remove(l.product.productid)}>Remove</button></div>
                  <div className="mt-1 flex items-center justify-between gap-2"><input aria-label={`Quantity for ${l.product.title}`} type="number" min="1" max="999" className={`${inputCls} w-20`} value={l.quantity} onChange={e => setQty(l.product.productid, Number(e.target.value))} /><span>{money(Number(l.product.discount) * l.quantity)}</span></div>
                </div>
              ))}
              <div className="flex justify-between border-t border-gray-200 pt-2 text-sm font-semibold dark:border-gray-800"><span>Subtotal</span><span>{money(subtotal)}</span></div>
              <p className="text-xs text-gray-500">Tax is calculated by the server when the sale is completed.</p>

              <div className="border-t border-gray-200 pt-2 dark:border-gray-800">
                <label className="text-xs text-gray-600">Customer (optional)</label>
                <div className="mt-1 flex gap-2"><input className={`${inputCls} min-w-0 flex-1`} placeholder="Email or name" value={customerQ} onChange={e => setCustomerQ(e.target.value)} /><Button type="button" variant="ghost" onClick={searchCustomers}>Find</Button></div>
                {customer && <p className="mt-1 text-xs text-gray-700 dark:text-gray-300">{customer.username} · {customer.email} <button type="button" className="ml-2 text-red-600" onClick={() => setCustomer(null)}>Clear</button></p>}
                {customers.length > 0 && !customer && <ul className="mt-1 max-h-28 overflow-y-auto text-xs">{customers.map(c => <li key={c.userid}><button type="button" className="w-full py-1 text-left hover:underline" onClick={() => { setCustomer(c); setCustomers([]); }}>{c.username} · {c.email}</button></li>)}</ul>}
              </div>

              <label className="block text-xs text-gray-600">Payment<select className={`${inputCls} mt-1 w-full`} value={payment} onChange={e => setPayment(e.target.value as any)}><option value="cash">Cash</option><option value="card">Card</option><option value="transfer">Transfer</option></select></label>
              <Button className="w-full" disabled={busy || cart.length === 0} onClick={complete}>Complete sale</Button>
            </div>
          </Card>
        </div>
      </div>

      {sale && (
        <Card title={`Receipt #${sale.sale.saleid}`} action={<Button variant="ghost" onClick={() => window.print()}>Print</Button>}>
          <div className="text-sm">
            <p className="text-xs text-gray-500">{new Date(sale.sale.createdat).toLocaleString()}</p>
            <table className="mt-2 w-full text-left"><tbody>{sale.items.map((i: any) => <tr key={i.productid}><td className="py-1">{i.title} × {i.quantity}</td><td className="text-right">{money(i.unit_price * i.quantity)}</td></tr>)}</tbody></table>
            <dl className="mt-2 space-y-1 border-t border-gray-200 pt-2 dark:border-gray-800"><div className="flex justify-between"><dt>Subtotal</dt><dd>{money(sale.sale.subtotal)}</dd></div><div className="flex justify-between"><dt>Tax</dt><dd>{money(sale.sale.tax)}</dd></div><div className="flex justify-between font-semibold"><dt>Total</dt><dd>{money(sale.sale.total)}</dd></div><div className="flex justify-between text-xs text-gray-500"><dt>Paid by</dt><dd className="capitalize">{sale.sale.payment_method}</dd></div></dl>
          </div>
        </Card>
      )}
    </div>
  );
}
