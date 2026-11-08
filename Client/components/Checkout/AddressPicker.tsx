import React, { useState } from 'react'
import Link from 'next/link'
import { userAddressDefaultHandler } from '@/app/api/userUpdate'

export interface PickableAddress {
  addressID: number; userName: string; addressLine1: string; city: string; state: string; postalCode: string; country: string; is_default: boolean;
}

/** Choose where this order ships. The chosen address becomes the default, which is what the order uses. */
const AddressPicker = ({ addresses, userID, onChanged, returnTo }: { addresses: PickableAddress[]; userID: number; onChanged: () => Promise<void> | void; returnTo: string }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = addresses.find(a => a.is_default)?.addressID ?? addresses[0]?.addressID;

  const change = async (id: number) => {
    if (id === current) return;
    setBusy(true); setError(null);
    const r = await userAddressDefaultHandler(id, userID);
    if (r.status === 200) await onChanged(); else setError('We could not switch the delivery address. Please try again.');
    setBusy(false);
  };

  return (
    <div className="mb-6">
      <label htmlFor="ship-to" className="mb-2 block text-sm font-medium text-gray-900">Deliver to</label>
      <div className="flex flex-wrap items-center gap-3">
        <select id="ship-to" disabled={busy} value={current} onChange={e => change(Number(e.target.value))} className="block w-full max-w-md rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:opacity-60">
          {addresses.map(a => <option key={a.addressID} value={a.addressID}>{a.userName}, {a.addressLine1}, {a.city} {a.postalCode}{a.is_default ? ' (current)' : ''}</option>)}
        </select>
        <Link href={`/account-settings?next=${encodeURIComponent(returnTo)}`} className="text-sm font-medium text-primary-700 hover:underline">Add a new address</Link>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
};

export default AddressPicker;
