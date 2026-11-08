import { beforeEach, describe, expect, it } from 'vitest';
import { drainEmails, notifyOrder, renderTemplate, sendTemplate, setTransport, type OrderEmailData } from '../lib/mailer';
import { db, emailsSent, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);

const data = (over: Partial<OrderEmailData> = {}): OrderEmailData => ({
  orderid: 42, username: 'Ada', email: 'ada@test.local', total: 55, status: 'Confirmed',
  items: [{ title: 'Widget', quantity: 2, unit_price: 25 }], ...over,
});

describe('email templates', () => {
  it('escapes HTML in user-controlled fields', () => {
    const { html } = renderTemplate('order_confirmation', data({
      username: '<script>alert(1)</script>', items: [{ title: '"><img src=x onerror=1>', quantity: 1, unit_price: 1 }],
    }));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes the return note and tracking number too', () => {
    expect(renderTemplate('return_update', data({ extra: { returnStatus: 'Rejected', note: '<b>x</b>' } })).html).not.toContain('<b>x</b>');
    expect(renderTemplate('order_shipped', data({ trackingnumber: '<i>1</i>' })).html).not.toContain('<i>1</i>');
  });

  it('puts the order number, line totals and grand total in the message', () => {
    const { subject, html } = renderTemplate('order_confirmation', data());
    expect(subject).toContain('#42');
    expect(html).toContain('$50.00'); // 2 x 25
    expect(html).toContain('$55.00');
  });

  it('renders every template with a subject', () => {
    for (const t of ['order_confirmation', 'order_shipped', 'order_delivered', 'order_cancelled', 'refund_issued', 'payment_failed', 'return_update'] as const) {
      expect(renderTemplate(t, data()).subject.length).toBeGreaterThan(5);
    }
  });
});

describe('sending', () => {
  it('logs "skipped" instead of failing when SMTP is not configured', async () => {
    setTransport(null);
    expect(await sendTemplate('order_confirmation', data())).toBe('skipped');
    expect(await emailsSent()).toEqual([{ template: 'order_confirmation', status: 'skipped', recipient: 'ada@test.local' }]);
  });

  it('never throws when the mail server is down, and records the error', async () => {
    setTransport({ sendMail: async () => { throw new Error('ECONNREFUSED'); } } as any);
    await expect(sendTemplate('order_confirmation', data())).resolves.toBe('failed');
    const row = (await db.query(`SELECT status, error FROM email_log`)).rows[0];
    expect(row).toEqual({ status: 'failed', error: 'ECONNREFUSED' });
  });

  it('sends from the configured sender to the customer', async () => {
    process.env.SMTP_USER = 'shop@example.com';
    process.env.SMTP_SENDERNAME = 'Shop';
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any);
    await sendTemplate('order_delivered', data());
    expect(sent[0]).toMatchObject({ to: 'ada@test.local', from: '"Shop" <shop@example.com>' });
  });

  it('a mail outage does not fail checkout', async () => {
    setTransport({ sendMail: async () => { throw new Error('smtp down'); } } as any);
    const { api } = await import('./helpers');
    const u = await makeUser();
    const p = await makeProduct();
    const res = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    await drainEmails();
    expect(res.status).toBe(200);
    expect((await emailsSent())[0].status).toBe('failed');
  });

  it('notifyOrder ignores orders that do not exist', async () => {
    notifyOrder('order_confirmation', 123456789);
    await drainEmails();
    expect(await emailsSent()).toEqual([]);
  });
});
