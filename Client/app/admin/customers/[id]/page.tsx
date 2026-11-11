"use client"
import Link from 'next/link';
import { useStaffRole } from '@/components/Admin/useStaffRole';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { adminAssignCoupon, adminCoupons, adminCustomer, adminDeleteCustomer, adminEditCustomer, adminResendVerification, adminUnassignCoupon, adminSetCustomerDisabled, adminSetCustomerRole, adminResetTwoFactor } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

export default function AdminCustomer() {
  const support = useStaffRole() === 'support';
  const { id } = useParams<{ id: string }>();
  const uid = Number(id);
  const [d, setD] = useState<any>(null);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [pick, setPick] = useState('');
  const [edit, setEdit] = useState<{ username: string; email: string; mobile_number: string; dob: string } | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await adminCustomer(uid);
    if (r.status === 200) setD(r.data); else setLoadError(r.status === 404 ? 'Customer not found' : r.error ?? 'Could not load this customer');
  }, [uid]);
  useEffect(() => { load(); adminCoupons().then(r => r.status === 200 && setCoupons(r.data.coupons.filter((c: any) => !c.is_public))); }, [load]);
  const act = async (fn: () => Promise<any>, ok: string, after?: () => void) => { if (await run(setMsg, fn, ok)) { after?.(); load(); } };

  if (loadError) return <div className="space-y-3"><Notice kind="error">{loadError}</Notice><Link className="text-sm text-primary-700" href="/admin/customers">&larr; Customers</Link></div>;
  if (!d) return <p className="text-sm text-gray-500">Loading&hellip;</p>;
  const c = d.customer;
  const isAdmin = c.role === 'admin' || c.role === 'support';
  return (
    <div className="max-w-4xl space-y-4">
      <Link className="text-sm text-primary-700 hover:underline" href="/admin/customers">&larr; Customers</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">{c.username}</h1>
        {isAdmin && <Badge value="Processing" />}{isAdmin && <span className="text-sm text-gray-500">{c.role === 'support' ? 'Support staff' : 'Admin'}</span>}
        {c.disabled && <><Badge value="Cancelled" /><span className="text-sm text-gray-500">Disabled</span></>}
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Account">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-gray-500">Email</dt><dd>{c.email} {c.verified ? <Badge value="Confirmed" /> : <Badge value="Pending" />} <span className="text-xs text-gray-500">{c.verified ? 'Verified' : 'Not verified'}</span></dd></div>
          <div><dt className="text-gray-500">Two-step sign-in</dt><dd>{c.two_factor ? 'On' : 'Off'}</dd></div>
          <div><dt className="text-gray-500">Phone</dt><dd>{c.mobile_number}</dd></div>
          <div><dt className="text-gray-500">Joined</dt><dd>{when(c.createdat)}</dd></div>
          <div><dt className="text-gray-500">Marketing emails</dt><dd>{c.promotional ? 'Yes' : 'No'}</dd></div>
        </dl>
        {edit && (
          <form className="mt-4 grid gap-3 rounded-md border border-gray-200 p-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); act(() => adminEditCustomer(uid, { username: edit.username, email: edit.email, mobile_number: edit.mobile_number, ...(edit.dob ? { dob: edit.dob } : {}) }), 'Customer updated', () => setEdit(null)); }}>
            <label className="text-sm text-gray-700">Name<input required minLength={2} maxLength={64} className={`${inputCls} mt-1 w-full`} value={edit.username} onChange={e => setEdit({ ...edit, username: e.target.value })} /></label>
            <label className="text-sm text-gray-700">Phone<input required className={`${inputCls} mt-1 w-full`} value={edit.mobile_number} onChange={e => setEdit({ ...edit, mobile_number: e.target.value })} /></label>
            <label className="text-sm text-gray-700">Email<input required type="email" className={`${inputCls} mt-1 w-full`} value={edit.email} onChange={e => setEdit({ ...edit, email: e.target.value })} /><span className="text-xs text-gray-500">Changing it asks the customer to confirm the new address.</span></label>
            <label className="text-sm text-gray-700">Date of birth<input type="date" className={`${inputCls} mt-1 w-full`} value={edit.dob} onChange={e => setEdit({ ...edit, dob: e.target.value })} /></label>
            <div className="flex gap-2 sm:col-span-2"><Button>Save changes</Button><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
          </form>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {!support && !edit && <Button variant="ghost" onClick={() => setEdit({ username: c.username, email: c.email, mobile_number: String(c.mobile_number ?? ''), dob: /^\d{4}-\d{2}-\d{2}/.test(String(c.dob ?? '')) ? String(c.dob).slice(0, 10) : '' })}>Edit details</Button>}
          {!support && c.two_factor && <Button variant="ghost" onClick={() => { if (confirm(`Switch off two-step sign-in for ${c.username}? Use this only when they have lost their phone and recovery codes. They are signed out everywhere.`)) act(() => adminResetTwoFactor(uid), 'Two-step sign-in switched off'); }}>Reset two-step sign-in</Button>}
          {!c.verified && <Button variant="ghost" onClick={() => act(() => adminResendVerification(uid), 'Verification email sent')}>Resend verification email</Button>}
          {!support && (isAdmin
            ? <Button variant="ghost" onClick={() => { if (confirm(`Remove staff rights from ${c.username}?`)) act(() => adminSetCustomerRole(uid, 'customer'), 'Staff rights removed'); }}>Remove staff rights</Button>
            : <>
                <Button variant="ghost" onClick={() => { if (confirm(`Give ${c.username} full admin access to the store?`)) act(() => adminSetCustomerRole(uid, 'admin'), 'Now an admin'); }}>Make admin</Button>
                <Button variant="ghost" onClick={() => { if (confirm(`Make ${c.username} support staff? They can handle orders, returns and messages, but not money, products or settings.`)) act(() => adminSetCustomerRole(uid, 'support'), 'Now support staff'); }}>Make support staff</Button>
              </>)}
          {!support && (c.disabled
            ? <Button onClick={() => act(() => adminSetCustomerDisabled(uid, false), 'Account enabled')}>Enable account</Button>
            : <Button variant="danger" disabled={isAdmin} title={isAdmin ? 'Remove staff rights first' : undefined} onClick={() => { if (confirm(`Disable ${c.username}? They are signed out immediately and cannot sign in.`)) act(() => adminSetCustomerDisabled(uid, true), 'Account disabled'); }}>Disable account</Button>)}
        </div>
      </Card>
      <Card title={`Orders (${d.orders.length})`}>
        {d.orders.length === 0 ? <Empty>No orders yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Placed</th><th className="pr-4">Status</th><th className="text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{d.orders.map((o: any) => (
              <tr key={o.orderid}><td className="py-2 pr-4"><Link className="text-primary-700 hover:underline" href={`/admin/orders/${o.orderid}`}>#{o.orderid}</Link></td><td className="pr-4">{when(o.createdat)}</td><td className="pr-4"><Badge value={o.orderstatus} /></td><td className="text-right">{money(o.totalamount)}</td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
      <Card title="Addresses">
        {d.addresses.length === 0 ? <Empty>No saved addresses.</Empty> : (
          <ul className="grid gap-3 sm:grid-cols-2">{d.addresses.map((a: any, i: number) => (
            <li key={i} className="rounded-md border border-gray-200 p-3 text-sm"><div className="font-medium">{a.username} · {a.addresstype}{a.is_default && ' · default'}</div>
              <div>{a.addressline1}{a.addressline2 ? `, ${a.addressline2}` : ''}</div><div>{a.city}, {a.state} {a.postalcode}, {a.country}</div><div className="text-gray-500">{a.contactnumber}</div></li>
          ))}</ul>
        )}
      </Card>
      {!support && <Card title="Delete account">
        <p className="text-sm text-gray-600">Erases this person’s details, addresses and cart. Orders stay on record without their name. Not possible while they have orders in progress, are an admin, or have a seller profile.</p>
        <div className="mt-3"><Button variant="danger" disabled={isAdmin} onClick={() => { if (confirm(`Delete ${c.username}'s account for good? This cannot be undone.`)) run(setMsg, () => adminDeleteCustomer(uid), 'Account deleted').then(ok => { if (ok) window.location.href = '/admin/customers'; }); }}>Delete account</Button></div>
      </Card>}
      {!support && <Card title="Private coupons">
        {d.coupons.length === 0 ? <p className="text-sm text-gray-700">None assigned.</p> : (
          <ul className="flex flex-wrap gap-2 text-sm">{d.coupons.map((x: any) => <li key={x.couponid} className="flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1 font-mono">{x.code}
            <button type="button" aria-label={`Take back ${x.code}`} className="text-xs font-sans font-medium text-red-600 hover:underline" onClick={() => { if (confirm(`Take ${x.code} back from ${c.username}?`)) act(() => adminUnassignCoupon(x.couponid, uid), 'Coupon taken back'); }}>Take back</button></li>)}</ul>
        )}
        {coupons.length > 0 && <div className="mt-3 flex gap-2">
          <select aria-label="Coupon to assign" className={inputCls} value={pick} onChange={e => setPick(e.target.value)}><option value="">Choose a coupon…</option>{coupons.map(x => <option key={x.couponid} value={x.couponid}>{x.code}</option>)}</select>
          <Button disabled={!pick} onClick={() => act(() => adminAssignCoupon(Number(pick), uid), 'Coupon assigned')}>Give coupon</Button>
        </div>}
      </Card>}
    </div>
  );
}
