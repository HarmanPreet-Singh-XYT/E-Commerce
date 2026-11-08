import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { trackingUrl } from '../lib/carriers';
import { formatMoney } from '../lib/money';
import { drainEmails, renderTemplate, setTransport, type OrderEmailData } from '../lib/mailer';
import { loadInvoice, renderInvoicePdf } from '../lib/invoice';
import { api, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);
afterEach(() => { delete process.env.CURRENCY; delete process.env.LOCALE; });

describe('carrier tracking links', () => {
  it('builds each carrier\'s tracking URL', () => {
    expect(trackingUrl('UPS', '1Z999AA10123456784')).toBe('https://www.ups.com/track?tracknum=1Z999AA10123456784');
    expect(trackingUrl('FedEx', '123456789012')).toContain('fedex.com/fedextrack/?trknbr=123456789012');
    expect(trackingUrl('USPS', '9400111899223197428490')).toContain('tools.usps.com');
    expect(trackingUrl('DHL', 'JD0146000012345')).toContain('dhl.com');
    expect(trackingUrl('Royal Mail', 'AB123456789GB')).toContain('royalmail.com');
  });

  it('returns nothing for unknown carriers or numbers that could break out of the URL', () => {
    expect(trackingUrl('Other', 'ABC12345')).toBeNull();
    expect(trackingUrl(null, 'ABC12345')).toBeNull();
    expect(trackingUrl('UPS', null)).toBeNull();
    expect(trackingUrl('Pigeon Post', 'ABC12345')).toBeNull();
    for (const evil of ['x"onmouseover="alert(1)', 'a b c', '1Z/../../evil', 'ab', 'x'.repeat(41), '<script>']) {
      expect(trackingUrl('UPS', evil), evil).toBeNull();
    }
  });

  it('flows from the admin\'s shipment form to the customer, the email and the guest page', async () => {
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any);
    const admin = await makeUser('admin', false);
    const u = await makeUser();
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    const id = body.orderid;

    // Not shipped yet: no tracking exposed.
    expect((await api.post('/api/user/orders/timeline', { orderID: id }, u.token)).body.shipping).toBeNull();

    expect((await api.patch(`/api/admin/orders/${id}/status`, { status: 'Shipped', trackingnumber: '1Z999AA10123456784', carrier: 'UPS' }, admin.token)).status).toBe(200);
    await drainEmails();
    const mail = sent.find(m => /shipped/i.test(m.subject));
    expect(mail.html).toContain('UPS tracking number');
    expect(mail.html).toContain('https://www.ups.com/track?tracknum=1Z999AA10123456784');

    const tl = (await api.post('/api/user/orders/timeline', { orderID: id }, u.token)).body.shipping;
    expect(tl).toEqual({ carrier: 'UPS', trackingnumber: '1Z999AA10123456784', trackingurl: 'https://www.ups.com/track?tracknum=1Z999AA10123456784' });
    expect((await api.get(`/api/admin/orders/${id}`, admin.token)).body.order.carrier).toBe('UPS');
  });

  it('rejects an unknown carrier name, and works without a carrier (plain tracking number)', async () => {
    const admin = await makeUser('admin', false);
    const u = await makeUser();
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    expect((await api.patch(`/api/admin/orders/${body.orderid}/status`, { status: 'Shipped', carrier: 'Pigeon Post' }, admin.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/orders/${body.orderid}/status`, { status: 'Shipped', trackingnumber: 'LOCAL-123' }, admin.token)).status).toBe(200);
    const s = (await api.post('/api/user/orders/timeline', { orderID: body.orderid }, u.token)).body.shipping;
    expect(s).toMatchObject({ trackingnumber: 'LOCAL-123', trackingurl: null });
  });
});

describe('store currency', () => {
  it('formats in the configured currency and locale', () => {
    expect(formatMoney(1234.5)).toBe('$1,234.50');
    process.env.CURRENCY = 'eur'; process.env.LOCALE = 'de-DE';
    expect(formatMoney(1234.5).replace(/\s/g, ' ')).toBe('1.234,50 €');
    process.env.CURRENCY = 'gbp'; process.env.LOCALE = 'en-GB';
    expect(formatMoney(9.99)).toBe('£9.99');
    process.env.CURRENCY = 'zzz'; delete process.env.LOCALE;
    expect(formatMoney(5)).toMatch(/5\.00/); // unknown code still renders readably
  });

  it('is used by emails and invoices, and sent to Stripe', async () => {
    process.env.CURRENCY = 'gbp'; process.env.LOCALE = 'en-GB';
    const data: OrderEmailData = { orderid: 7, username: 'Ada', email: 'a@test.local', total: 55, status: 'Confirmed', items: [{ title: 'Widget', quantity: 1, unit_price: 50 }] };
    const { html } = renderTemplate('order_confirmation', data);
    expect(html).toContain('£55.00');
    expect(html).not.toContain('$55.00');

    const u = await makeUser();
    const p = await makeProduct({ price: 40 });
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    const inv = await loadInvoice(db, body.orderid);
    expect((await renderInvoicePdf(inv!)).subarray(0, 5).toString()).toBe('%PDF-');

    const { fakeStripe } = await import('./fakeStripe');
    await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid });
    expect(fakeStripe.paymentIntents.create.mock.calls.at(-1)![0].currency).toBe('gbp');
  });
});
