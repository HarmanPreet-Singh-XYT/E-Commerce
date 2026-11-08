import { randomBytes, randomInt } from 'crypto';
import bcrypt from 'bcrypt';
import { withTransaction } from '../data/DB';
import { issueToken } from './auth';
import { addItemsToCart, CartInput } from './cartItems';

export interface GuestInput {
  email: string;
  name: string;
  phone: string;
  address: { line1: string; line2?: string; city: string; state: string; country: string; postalcode: string };
}

/**
 * Starts a guest checkout session. Every call makes a brand-new guest account
 * with a synthetic address nobody can sign in to, and returns a 2-hour session
 * for it. Nothing links one guest session to another or to a registered
 * account, so knowing someone's email gets you nothing.
 */
export const startGuest = async (g: GuestInput, cart: CartInput[] = []): Promise<{ userid: number; token: string; cart: { added: number; skipped: number } }> => {
  let cartResult = { added: 0, skipped: 0 };
  const userid = await withTransaction(async conn => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = randomInt(1, 2_147_483_647);
      const synthetic = `guest-${randomBytes(9).toString('hex')}@guest.invalid`;
      const mobile = String(randomInt(1_000_000_000, 9_999_999_999)); // satisfies the unique 10-char column
      await conn.query('SAVEPOINT guest_try');
      try {
        await conn.query(
          `INSERT INTO users (userid, username, email, password, mobile_number, dob, role, promotional, is_guest, guest_contact_email, email_verified_at)
           VALUES ($1,$2,$3,$4,$5,'1970-01-01','customer',false,true,$6,now())`,
          [id, g.name, synthetic, bcrypt.hashSync(randomBytes(24).toString('hex'), 4), mobile, g.email]);
        await conn.query(
          `INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, is_default)
           VALUES ($1,'Home',$2,$3,$4,$5,$6,$7,$8,$9,true)`,
          [id, g.name, g.phone, g.address.line1, g.address.line2 ?? '', g.address.city, g.address.state, g.address.country, g.address.postalcode]);
        if (cart.length) cartResult = await addItemsToCart(conn, id, cart);
        return id;
      } catch (err: any) {
        if (err.code !== '23505') throw err; // only retry id / phone collisions
        await conn.query('ROLLBACK TO SAVEPOINT guest_try');
      }
    }
    throw new Error('Could not allocate a guest account');
  });
  return { userid, token: await issueToken(userid, '2h'), cart: cartResult };
};
