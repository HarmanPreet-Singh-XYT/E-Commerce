"use client"
import { useSyncExternalStore } from 'react';
import { getState, subscribe } from '@/Helpers/currencyStore';
import CurrencyPicker from '@/components/CurrencyPicker';

/** Shown at checkout when the shopper is looking at another currency: what they will actually be charged in, and at what rate. */
export default function CurrencyNotice({ online }: { online: boolean }) {
  const st = useSyncExternalStore(subscribe, getState, getState);
  const c = st.selected;
  return (
    <div className="space-y-2">
      {/* Checkout has no top bar, so the currency can be changed here (the payment then starts again in the new currency). */}
      <CurrencyPicker />
      {c && !c.base && (
        <p role="note" className="rounded-md bg-gray-50 p-3 text-xs text-gray-600">
          Prices are shown in {c.code} (1 {st.base} = {c.rate.toPrecision(4)} {c.code}). {online
            ? <>Your card will be charged in <strong>{c.code}</strong> at this rate; your bank may add its own conversion fee.</>
            : <>You pay <strong>{c.code}</strong> on delivery, at this rate.</>}
        </p>
      )}
    </div>
  );
}
