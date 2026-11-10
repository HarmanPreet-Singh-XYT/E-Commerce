import { SupportLink } from './ContactBlock';
import React from 'react'

const SECTIONS: [string, string][] = [
  ['1. Who these terms are for', 'These terms apply to anyone who sells products through this store as a seller. By applying you confirm you have read them and are allowed to enter into them for yourself or your business.'],
  ['2. Your listings', 'You are responsible for what you list: the descriptions, photos, prices and stock must be accurate, and you must have the right to sell and to use the images. Counterfeit, unsafe or unlawful goods are not allowed. We may hide a listing, or suspend your account, if these rules are broken.'],
  ['3. Orders and shipping', 'When a customer orders your product you ship it yourself, promptly and as described, and add the tracking number so the customer can follow the parcel. If you cannot supply an item, cancel it so the customer is refunded.'],
  ['4. Fees and payouts', 'The store keeps a commission on each item sold; the rate is shown in your seller dashboard and may be agreed per account. Earnings become payable after delivery and once the return window has passed, and are paid to the method you gave us. Refunds and returns reduce your earnings by your share of the refunded amount.'],
  ['5. Returns and refunds', 'Customers can return items within the return window. You handle returns of your own products in line with the store’s refund policy and our return process.'],
  ['6. Customer data', 'You receive a customer’s name, delivery address and contact details only to fulfil their order. Do not use them for anything else, share them, or contact customers for marketing.'],
  ['7. Ending the arrangement', 'You can close your seller account when your open orders are complete. We may suspend or end your account if you break these terms. Orders already placed, and earnings already owed, are still settled.'],
  ['8. Changes', 'We may update these terms. If we make a material change we will tell you, and continuing to sell afterwards means you accept it.'],
];

const SellerTerms = () => (
  <div className='flex justify-center border-t'>
    <div className="container mx-auto px-4 py-8 w-[80%]">
      <h1 className="text-4xl font-bold border-b-2 border-gray-300 pb-2 mb-8">Seller Terms</h1>
      {SECTIONS.map(([h, b]) => (
        <section key={h} className="mb-8"><h2 className="text-2xl font-semibold mb-2">{h}</h2><p>{b}</p></section>
      ))}
      <section className="mb-8"><h2 className="text-2xl font-semibold mb-2">Questions</h2><p>Contact us at <SupportLink />.</p></section>
    </div>
  </div>
)
export default SellerTerms
