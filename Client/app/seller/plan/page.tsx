"use client"
import { useCallback, useEffect, useState } from 'react';
import { sellerBillingPortal, sellerCancelPlan, sellerPlan, sellerPlanCheckout } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, money } from '@/components/Admin/ui';

export default function SellerPlan() {
  const [data, setData] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    const r = await sellerPlan();
    if (r.status === 200) setData(r.data); else setLoadError(r.error ?? 'Could not load your plan');
  }, []);
  useEffect(() => { load(); }, [load]);

  const choose = async (planid: number) => {
    setBusy(true);
    setMsg(null);
    const r = await sellerPlanCheckout(planid);
    if (r.status === 200 && r.data?.url) { window.location.href = r.data.url; return; }
    if (r.status === 200) { setMsg({ kind: 'ok', text: 'Plan updated.' }); await load(); }
    else setMsg({ kind: 'error', text: r.error ?? 'Could not change your plan' });
    setBusy(false);
  };

  const cancel = async () => {
    if (!confirm('Cancel your seller plan? A paid plan stays active until the end of the period you have paid for.')) return;
    setBusy(true);
    const r = await sellerCancelPlan();
    if (r.status === 200) {
      setMsg({ kind: 'ok', text: r.data?.atPeriodEnd ? 'Cancelled. Your plan stays active until the current period ends.' : 'Plan cancelled.' });
      await load();
    } else setMsg({ kind: 'error', text: r.error ?? 'Could not cancel your plan' });
    setBusy(false);
  };

  const billing = async () => {
    setBusy(true);
    const r = await sellerBillingPortal();
    if (r.status === 200 && r.data?.url) { window.location.href = r.data.url; return; }
    setMsg({ kind: 'error', text: r.error ?? 'Could not open billing' });
    setBusy(false);
  };

  const plan = data?.plan;
  const usage = data?.usage;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Your plan</h1>
        <p className="mt-1 text-sm text-gray-600">Monthly fee, commission and listing limits. A change applies from now on; past orders keep their original rate.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {loadError && <Notice kind="error">{loadError} <button type="button" onClick={load} className="ml-2 underline">Try again</button></Notice>}
      {!data && !loadError ? <Empty>Loading&hellip;</Empty> : !data ? null : <>
        <Card title="Current plan">
          <div className="grid gap-3 text-sm sm:grid-cols-4">
            <div><div className="text-gray-500">Plan</div><div className="text-lg font-semibold">{plan.name ?? 'No plan'}</div><Badge value={plan.status === 'trial' ? 'Requested' : plan.status === 'past_due' ? 'Rejected' : 'Confirmed'} /></div>
            <div><div className="text-gray-500">Monthly fee</div><div className="text-lg font-semibold">{money(plan.monthlyFee)}</div></div>
            <div><div className="text-gray-500">Commission</div><div className="text-lg font-semibold">{plan.commissionPercent === null ? 'Store default' : `${plan.commissionPercent}%`}</div></div>
            <div><div className="text-gray-500">Products</div><div className="text-lg font-semibold">{usage.products}{plan.productLimit !== null ? ` / ${plan.productLimit}` : ''}</div></div>
            <div><div className="text-gray-500">Team</div><div className="text-lg font-semibold">{usage.staff}{plan.staffLimit !== null ? ` / ${plan.staffLimit}` : ''}</div></div>
          </div>
          {plan.trialEnds && <p className="mt-3 text-xs text-gray-500">Trial ends {plan.trialEnds}.</p>}
          {plan.cancelAtPeriodEnd
            ? <p className="mt-3 text-xs text-amber-700">Your plan is cancelled and ends on {plan.currentPeriodEnd ?? 'the end of the period'}.</p>
            : plan.planid !== null && <div className="mt-3 flex flex-wrap gap-2"><Button variant="ghost" disabled={busy} onClick={cancel}>Cancel plan</Button>{plan.monthlyFee > 0 && <Button variant="ghost" disabled={busy} onClick={billing}>Manage billing</Button>}</div>}
        </Card>
        <div className="grid gap-4 md:grid-cols-3">
          {data.plans.map((p: any) => (
            <Card key={p.planid} title={p.name}>
              <p className="text-2xl font-semibold">{money(p.monthly_fee)}<span className="text-sm font-normal text-gray-500">/month</span></p>
              <ul className="mt-2 space-y-1 text-sm text-gray-600">
                <li>{Number(p.commission_percent)}% commission</li>
                <li>{p.product_limit ?? 'Unlimited'} products</li>
                <li>{p.staff_limit ?? 'Unlimited'} staff</li>
                {Number(p.trial_days) > 0 && <li>{p.trial_days}-day trial for new sellers</li>}
              </ul>
              <div className="mt-3">
                {plan.planid === p.planid
                  ? <Button variant="ghost" disabled>Current plan</Button>
                  : <Button disabled={busy} onClick={() => choose(p.planid)}>{Number(p.monthly_fee) > 0 ? 'Subscribe' : 'Choose plan'}</Button>}
              </div>
            </Card>
          ))}
        </div>
      </>}
    </div>
  );
}
