/** Turns an audited request ("PATCH /api/admin/orders/16/status") into a sentence a shop owner can read. */
const RULES: [method: string, path: RegExp, say: (m: RegExpMatchArray) => string][] = [
  ['AI', /generate$/, () => 'Wrote text with AI Studio'],
  ['POST', /\/orders\/(\d+)\/refund$/, m => `Refunded order #${m[1]}`],
  ['PATCH', /\/orders\/(\d+)\/status$/, m => `Changed the status of order #${m[1]}`],
  ['POST', /\/orders\/(\d+)\/notes?$/, m => `Added a note to order #${m[1]}`],
  ['POST', /\/dispatch$/, () => 'Assigned an order to a rider'],
  ['PATCH', /\/assignments\/(\d+)$/, () => 'Updated a delivery'],
  ['POST', /\/riders\/(\d+)\/decision$/, m => `Decided on rider application #${m[1]}`],
  ['POST', /\/delivery-zones$/, () => 'Created a delivery zone'],
  ['POST', /\/products$/, () => 'Created a product'],
  ['PATCH', /\/products\/(\d+)$/, m => `Edited product #${m[1]}`],
  ['POST', /\/products\/(\d+)\/stock$/, m => `Adjusted stock of product #${m[1]}`],
  ['POST', /\/products\/(\d+)\/duplicate$/, m => `Duplicated product #${m[1]}`],
  ['POST', /\/coupons$/, () => 'Created a coupon'],
  ['PATCH', /\/coupons\/(\d+)$/, m => `Edited coupon #${m[1]}`],
  ['DELETE', /\/coupons\/(\d+)$/, m => `Deleted coupon #${m[1]}`],
  ['POST', /\/coupons\/(\d+)\/assign$/, m => `Gave coupon #${m[1]} to customers`],
  ['PATCH', /\/settings$/, () => 'Changed store settings'],
  ['PUT', /\/settings$/, () => 'Changed store settings'],
  ['PATCH', /\/returns\/(\d+)$/, m => `Updated return #${m[1]}`],
];

const noun = (path: string) => {
  const parts = path.replace(/^\/api\/admin\/?/, '').split('/').filter(p => p && !/^\d+$/.test(p));
  return (parts[0] ?? 'record').replace(/-/g, ' ');
};
const ID = (path: string) => path.match(/\/(\d+)(?:\/|$)/)?.[1];

export function describeAction(method: string, path: string): string {
  const clean = path.split('?')[0];
  for (const [m, re, say] of RULES) {
    if (m !== method.toUpperCase()) continue;
    const hit = clean.match(re);
    if (hit) return say(hit);
  }
  const verb = ({ POST: 'Created', PUT: 'Replaced', PATCH: 'Edited', DELETE: 'Deleted' } as Record<string, string>)[method.toUpperCase()] ?? method;
  const id = ID(clean);
  return `${verb} ${noun(clean)}${id ? ` #${id}` : ''}`;
}
