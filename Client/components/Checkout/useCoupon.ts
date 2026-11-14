import { money, moneyWithBase } from '@/components/Admin/format';
import { useCallback, useRef, useState } from 'react';

export interface Pricing { subtotal: number; discount: number; shipping: number; codFee: number; tax: number; total: number; giftCard: number; storeCredit: number; pointsDiscount: number; due: number }
type Method = 'cod' | 'card';
type QuoteFn = (couponCode: string | null, giftCardCode: string | null, method: Method | 'gift') => Promise<{ status: number; data?: any }>;
type Note = { kind: 'error' | 'ok'; text: string } | null;

/**
 * Coupon and gift-card entry plus the server's authoritative price breakdown for a checkout.
 * The displayed total always comes from the same pricing code that charges the card.
 * `covered` means the gift card pays for the whole order, so no card or cash is needed.
 */
export default function useCoupon(quoteFn: QuoteFn, onChange: () => void) {
  const [input, setInput] = useState('');
  const [coupon, setCoupon] = useState<string | null>(null);
  const couponRef = useRef<string | null>(null);
  const [message, setMessage] = useState<Note>(null);
  const [giftInput, setGiftInput] = useState('');
  const [gift, setGift] = useState<string | null>(null);
  const giftRef = useRef<string | null>(null);
  const [giftMessage, setGiftMessage] = useState<Note>(null);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [covered, setCovered] = useState(false);
  const coveredRef = useRef(false);
  const [busy, setBusy] = useState(false);

  /** Quotes for `method`; when a gift card would cover everything, quotes again as a gift-only order so the numbers shown are the ones that will be charged. */
  const quoteFor = useCallback(async (coupon: string | null, giftCode: string | null, method: Method) => {
    let r = await quoteFn(coupon, giftCode, method);
    let isCovered = false;
    if (r.status === 200 && giftCode && r.data.pricing.total > 0 && r.data.pricing.due === 0) {
      const g = await quoteFn(coupon, giftCode, 'gift');
      if (g.status === 200) { r = g; isCovered = true; }
    }
    return { r, isCovered };
  }, [quoteFn]);

  const take = (r: { data?: any }, isCovered: boolean) => {
    setPricing(r.data.pricing);
    coveredRef.current = isCovered;
    setCovered(isCovered);
  };

  const refresh = useCallback(async (method: Method) => {
    const { r, isCovered } = await quoteFor(couponRef.current, giftRef.current, method);
    if (r.status === 200) take(r, isCovered);
  }, [quoteFor]);

  const apply = useCallback(async (method: Method) => {
    const code = input.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    const { r, isCovered } = await quoteFor(code, giftRef.current, method);
    if (r.status === 200) {
      couponRef.current = code;
      setCoupon(code);
      take(r, isCovered);
      setMessage({ kind: 'ok', text: `${code} applied: you save ${money(r.data.coupon?.discount ?? 0)}${r.data.coupon?.freeShipping ? ' + free shipping' : ''}` });
      onChange();
    } else {
      setMessage({ kind: 'error', text: r.data?.error ?? 'That code could not be applied' });
    }
    setBusy(false);
  }, [input, quoteFor, onChange]);

  const remove = useCallback(async (method: Method) => {
    couponRef.current = null;
    setCoupon(null);
    setInput('');
    setMessage(null);
    await refresh(method);
    onChange();
  }, [refresh, onChange]);

  const applyGift = useCallback(async (method: Method) => {
    const code = giftInput.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    const { r, isCovered } = await quoteFor(couponRef.current, code, method);
    if (r.status === 200) {
      giftRef.current = code;
      setGift(code);
      take(r, isCovered);
      const used = Number(r.data.giftCard?.amount ?? 0);
      setGiftMessage({ kind: 'ok', text: isCovered ? `Gift card applied: it covers your whole order (${moneyWithBase(used)})` : `Gift card applied: ${moneyWithBase(used)} off this order` });
      onChange();
    } else {
      setGiftMessage({ kind: 'error', text: r.data?.error ?? 'That gift card could not be applied' });
    }
    setBusy(false);
  }, [giftInput, quoteFor, onChange]);

  const removeGift = useCallback(async (method: Method) => {
    giftRef.current = null;
    setGift(null);
    setGiftInput('');
    setGiftMessage(null);
    coveredRef.current = false;
    setCovered(false);
    await refresh(method);
    onChange();
  }, [refresh, onChange]);

  return {
    input, setInput, coupon, couponRef, message, pricing, busy, refresh, apply, remove,
    giftInput, setGiftInput, gift, giftRef, giftMessage, applyGift, removeGift, covered, coveredRef,
  };
}
