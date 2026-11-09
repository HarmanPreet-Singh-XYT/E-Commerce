import React from 'react';

export interface Shipment { sender: string; status: string; items: string[]; trackingnumber: string | null; carrier: string | null; trackingurl: string | null }

/** One line per parcel when an order is shipped by more than one seller. Renders nothing for a single parcel with no extra detail. */
const Shipments = ({ shipments }: { shipments?: Shipment[] | null }) => {
  if (!shipments || shipments.length < 2) return null;
  return (
    <section aria-label="Shipments" className="mt-4 rounded-lg border border-gray-200 p-3">
      <p className="text-sm font-semibold text-gray-900">Your order ships in {shipments.length} parcels</p>
      <ul className="mt-2 divide-y divide-gray-100 text-sm">
        {shipments.map((s, i) => (
          <li key={i} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">From {s.sender}</span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">{s.status === 'Pending' ? 'Being prepared' : s.status}</span></div>
            <div className="text-gray-600">{s.items.join(', ')}</div>
            {s.trackingnumber && <div className="text-gray-700">{s.carrier ?? 'Tracking'} number: <span className="font-mono font-medium">{s.trackingnumber}</span>{s.trackingurl && <> &middot; <a href={s.trackingurl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 hover:underline">Track parcel</a></>}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
};
export default Shipments;
