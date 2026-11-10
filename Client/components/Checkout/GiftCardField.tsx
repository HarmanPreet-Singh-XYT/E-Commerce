import { money } from '@/components/Admin/format';
import { displayCtx, formatCtx, presentPricing } from '@/Helpers/presentment';
import type useCoupon from './useCoupon';

type Coupon = ReturnType<typeof useCoupon>;

/** Gift card entry for checkout, next to the promo code field. */
export function GiftCardField({ cp, method }: { cp: Coupon; method: 'card' | 'cod' }) {
  return (
    <div className="mt-6">
      <label htmlFor="gift-card" className="mb-2 block text-sm font-medium text-gray-900"> Have a gift card? </label>
      <div className="flex max-w-md items-center gap-4">
        <input
          type="text" id="gift-card" value={cp.giftInput} disabled={!!cp.gift} autoComplete="off"
          onChange={e => cp.setGiftInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); cp.applyGift(method); } }}
          className="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm uppercase text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:opacity-60"
          placeholder="GC-XXXX-XXXX-XXXX"
        />
        {cp.gift
          ? <button type="button" aria-label="Remove gift card" onClick={() => cp.removeGift(method)} className="flex items-center justify-center rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100">Remove</button>
          : <button type="button" aria-label="Apply gift card" disabled={cp.busy || !cp.giftInput.trim()} onClick={() => cp.applyGift(method)} className="flex items-center justify-center rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-800 focus:outline-hidden focus:ring-4 focus:ring-primary-300 disabled:opacity-50">Apply</button>}
      </div>
      {cp.giftMessage && <p role={cp.giftMessage.kind === 'error' ? 'alert' : 'status'} className={`mt-2 text-sm ${cp.giftMessage.kind === 'error' ? 'text-red-600' : 'text-green-600'}`}>{cp.giftMessage.text}</p>}
    </div>
  );
}

/** Summary rows: what the gift card pays and what is still due. Renders nothing without a gift card. */
export function GiftCardSummary({ cp }: { cp: Coupon }) {
  if (!cp.gift || !cp.pricing || cp.pricing.giftCard <= 0) return null;
  const ctx = displayCtx();
  const view = presentPricing(cp.pricing, ctx);
  const show = (n: number) => formatCtx(n, ctx);
  return (
    <>
      <dl className="flex items-center justify-between gap-4 py-3">
        <dt className="text-base font-normal text-gray-500">Gift card</dt>
        <dd className="text-base font-medium text-green-500">-{show(view.giftCard)}</dd>
      </dl>
      <dl className="flex items-center justify-between gap-4 py-3">
        <dt className="text-base font-bold text-gray-900">To pay now</dt>
        <dd className="text-base font-bold text-gray-900">{show(view.due)}</dd>
      </dl>
    </>
  );
}
