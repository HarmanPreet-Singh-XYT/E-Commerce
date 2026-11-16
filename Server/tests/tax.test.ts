import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { setTransport } from '../lib/mailer';
import { resolveTaxRates, taxFor } from '../lib/tax';
import { computePricing } from '../lib/pricing';

/**
 * Tax used to be two global percentages: a sale to Germany and a sale to Texas were
 * taxed identically, and computePricing never saw the address. These pin the rules
 * that replaced it, including the fallback that keeps a single-jurisdiction store
 * charging exactly what it charged before.
 */
const noEmail = () => setTransport(undefined);

const clearRates = async () => { await db.query(`DELETE FROM tax_rates`); };

/** Builds the address the order is taxed against: the customer's default one. */
const withAddress = async (userid: number, country: string, state = '') => {
  await db.query(`INSERT INTO addresses (addresstype, contactnumber, addressline1, city, state, country, postalcode, username, userid, is_default)
                  VALUES ('HOME','+15551234567','1 Test St','Town',$2,$1,'90210','Tester',$3,true)`, [country, state, userid]);
};

describe('tax rates by destination', () => {
  beforeEach(async () => { await resetData(); await clearRates(); noEmail(); });

  it('falls back to the configured percentages when no rate matches', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    const rates = await resolveTaxRates(db as any, { country: 'FR' });
    // No row for FR: the store's own setting applies, and it is flagged as not from the table.
    expect(rates.get('standard')).toMatchObject({ fromTable: false, ratePercent: 10 });
  });

  it('uses a country rate when one exists, and beats the configured fallback', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    const rates = await resolveTaxRates(db as any, { country: 'DE' });
    expect(rates.get('standard')).toMatchObject({ ratePercent: 19, label: 'VAT', fromTable: true });
    // A different country is unaffected.
    expect((await resolveTaxRates(db as any, { country: 'FR' })).get('standard')?.fromTable).toBe(false);
  });

  it('prefers a region rate over the country rate', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('US','standard',8)`);
    await db.query(`INSERT INTO tax_rates (country, region, tax_class, rate_percent) VALUES ('US','California','standard',9.5)`);
    expect((await resolveTaxRates(db as any, { country: 'US', region: 'California' })).get('standard')?.ratePercent).toBe(9.5);
    expect((await resolveTaxRates(db as any, { country: 'US', region: 'Texas' })).get('standard')?.ratePercent).toBe(8);
    // Region matching ignores case and spacing.
    expect((await resolveTaxRates(db as any, { country: 'us', region: '  california ' })).get('standard')?.ratePercent).toBe(9.5);
  });

  it('prefers a country rate over the * fallback', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('*','standard',5)`);
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('GB','standard',20)`);
    expect((await resolveTaxRates(db as any, { country: 'GB' })).get('standard')?.ratePercent).toBe(20);
    expect((await resolveTaxRates(db as any, { country: 'IT' })).get('standard')?.ratePercent).toBe(5);
  });

  it('ignores inactive and not-yet-effective rates', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, active) VALUES ('ES','standard',21,false)`);
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, effective_from) VALUES ('PT','standard',23,CURRENT_DATE + 30)`);
    expect((await resolveTaxRates(db as any, { country: 'ES' })).get('standard')?.fromTable).toBe(false);
    expect((await resolveTaxRates(db as any, { country: 'PT' })).get('standard')?.fromTable).toBe(false);
  });

  it('taxes an exempt customer at zero whatever the destination says', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    const rates = await resolveTaxRates(db as any, { country: 'DE', exempt: true });
    expect(rates.get('standard')?.ratePercent).toBe(0);
  });

  it('always prices zero-rated and exempt products at 0%', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('DE','zero',19)`);
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('DE','exempt',19)`);
    const rates = await resolveTaxRates(db as any, { country: 'DE' });
    expect(rates.get('zero')?.ratePercent).toBe(0);
    expect(rates.get('exempt')?.ratePercent).toBe(0);
  });

  it('splits tax by class and the rows add up to the total', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','reduced',7,'VAT')`);
    const rates = await resolveTaxRates(db as any, { country: 'DE' });
    const { total, rows } = taxFor(
      [{ taxClass: 'standard', subtotal: 100 }, { taxClass: 'reduced', subtotal: 50 }], 150, 150, rates);
    expect(total).toBe(22.5); // 19 + 3.5
    expect(rows.find(r => r.taxClass === 'standard')?.amount).toBe(19);
    expect(rows.find(r => r.taxClass === 'reduced')?.amount).toBe(3.5);
    expect(rows.reduce((s, r) => s + Math.round(r.amount * 100), 0)).toBe(Math.round(total * 100));
  });

  it('lowers each class\'s tax when a discount is applied', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('DE','standard',19)`);
    const rates = await resolveTaxRates(db as any, { country: 'DE' });
    const full = taxFor([{ taxClass: 'standard', subtotal: 100 }], 100, 100, rates);
    const discounted = taxFor([{ taxClass: 'standard', subtotal: 100 }], 50, 100, rates);
    expect(full.total).toBe(19);
    expect(discounted.total).toBe(9.5);
  });

  it('computePricing carries the breakdown onto the pricing result', async () => {
    const rates = await resolveTaxRates(db as any, { country: 'DE' });
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    const withRate = await resolveTaxRates(db as any, { country: 'DE' });
    const p = computePricing({ subtotal: 100, taxLines: [{ taxClass: 'standard', subtotal: 100 }], taxRates: withRate });
    expect(p.tax).toBe(19);
    expect(p.taxBreakdown[0]).toMatchObject({ taxClass: 'standard', label: 'VAT', ratePercent: 19, amount: 19 });
    expect(rates.get('standard')?.fromTable).toBe(false);
  });

  it('charges two destinations differently for the same basket', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('US','standard',8.25,'Sales tax')`);
    const de = computePricing({ subtotal: 100, taxLines: [{ taxClass: 'standard', subtotal: 100 }], taxRates: await resolveTaxRates(db as any, { country: 'DE' }) });
    const us = computePricing({ subtotal: 100, taxLines: [{ taxClass: 'standard', subtotal: 100 }], taxRates: await resolveTaxRates(db as any, { country: 'US' }) });
    expect(de.tax).toBe(19);
    expect(us.tax).toBe(8.25);
    expect(de.total).not.toBe(us.total);
  });
});

describe('tax rates through checkout', () => {
  beforeEach(async () => { await resetData(); await clearRates(); noEmail(); });

  it('saves the breakdown and the destination on the order', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent, label) VALUES ('DE','standard',19,'VAT')`);
    const u = await makeUser('customer', false);
    await withAddress(u.userid, 'DE');
    const p = await makeProduct({ price: 100, variants: false });

    const q = await api.post('/api/checkout/quote', {
      userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0, quantity: 1, method: 'cod',
    }, u.token);
    expect(q.status).toBe(200);
    expect(q.body.pricing.tax).toBe(19);

    const order = await api.post('/api/payment-on-delivery/create-order', {
      userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0, quantity: 1,
    }, u.token);
    expect(order.status).toBe(200);
    const row = (await db.query(`SELECT tax_amount, tax_breakdown, tax_country FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(row.tax_amount)).toBe(19);
    expect(row.tax_country).toBe('DE');
    expect(row.tax_breakdown[0]).toMatchObject({ taxClass: 'standard', ratePercent: 19, amount: 19 });
  });

  it('charges an exempt customer no tax', async () => {
    await db.query(`INSERT INTO tax_rates (country, tax_class, rate_percent) VALUES ('DE','standard',19)`);
    const u = await makeUser('customer', false);
    await withAddress(u.userid, 'DE');
    await db.query(`UPDATE users SET tax_exempt = true WHERE userid = $1`, [u.userid]);
    const p = await makeProduct({ price: 100, variants: false });
    const q = await api.post('/api/checkout/quote', { userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0, quantity: 1, method: 'cod' }, u.token);
    expect(q.body.pricing.tax).toBe(0);
  });
});

describe('tax rate admin', () => {
  beforeEach(async () => { await resetData(); await clearRates(); noEmail(); });

  it('creates, edits and deletes a rate', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/tax-rates', { country: 'de', taxClass: 'standard', ratePercent: 19, label: 'VAT' }, a.token);
    expect(created.status).toBe(201);
    const id = created.body.rate.taxrateid;
    expect(created.body.rate.country).toBe('DE'); // normalised

    const patched = await api.patch(`/api/admin/tax-rates/${id}`, { ratePercent: 20 }, a.token);
    expect(Number(patched.body.rate.rate_percent)).toBe(20);

    expect((await api.delete(`/api/admin/tax-rates/${id}`, {}, a.token)).status).toBe(200);
    expect((await api.patch(`/api/admin/tax-rates/${id}`, { ratePercent: 5 }, a.token)).status).toBe(404);
  });

  it('refuses a second active rate for the same destination and class', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/tax-rates', { country: 'DE', taxClass: 'standard', ratePercent: 19 }, a.token);
    const again = await api.post('/api/admin/tax-rates', { country: 'DE', taxClass: 'standard', ratePercent: 21 }, a.token);
    expect(again.status).toBe(409);
  });

  it('rejects a rate outside 0-100 or a bad country', async () => {
    const a = await makeUser('admin', false);
    expect((await api.post('/api/admin/tax-rates', { country: 'DE', taxClass: 'standard', ratePercent: 140 }, a.token)).status).toBe(400);
    expect((await api.post('/api/admin/tax-rates', { country: 'Germany', taxClass: 'standard', ratePercent: 19 }, a.token)).status).toBe(400);
    expect((await api.post('/api/admin/tax-rates', { country: 'DE', taxClass: 'nonsense', ratePercent: 19 }, a.token)).status).toBe(400);
  });

  it('is admin-only', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/tax-rates', u.token)).status).toBe(403);
    expect((await api.post('/api/admin/tax-rates', { country: 'DE', taxClass: 'standard', ratePercent: 19 }, u.token)).status).toBe(403);
  });

  it('flags a customer exempt', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    const res = await api.post(`/api/admin/customers/${u.userid}/tax-exempt`, { exempt: true, taxId: 'DE123456789' }, a.token);
    expect(res.status).toBe(200);
    expect(res.body.customer.tax_exempt).toBe(true);
    expect(res.body.customer.tax_id).toBe('DE123456789');
  });
});
