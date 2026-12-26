import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { accountMail } from '../lib/mailer';
import { siteUrl, storeName } from '../lib/store';

/** Store staff: support accounts with a department, section permissions and a POS flag. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const SECTIONS = ['orders', 'customers', 'returns', 'messages', 'reviews'] as const;
const permissions = {
  in: ['body' as const], optional: true as const,
  custom: {
    options: (v: unknown) => v === null || (typeof v === 'object' && !Array.isArray(v) && Object.entries(v as Record<string, unknown>).every(([k, x]) => (SECTIONS as readonly string[]).includes(k) && typeof x === 'boolean')),
    errorMessage: `Permissions are booleans for: ${SECTIONS.join(', ')}`,
  },
};
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

router.get('/staff', async (_req: Request, res: Response) => {
  try {
    res.json({ staff: (await client.query(
      `SELECT u.userid, u.username, u.email, u.role, u.createdat,
              sm.staffid, sm.department, sm.permissions, sm.pos_access,
              COALESCE(sm.active, true) AS active, (sm.staffid IS NOT NULL) AS managed
       FROM users u LEFT JOIN staff_members sm ON sm.userid = u.userid
       WHERE (u.role IN ('support','admin') OR sm.staffid IS NOT NULL) AND NOT u.is_guest AND u.deleted_at IS NULL
       ORDER BY (u.role = 'admin') DESC, u.username`)).rows });
  } catch (err) { fail(res, err); }
});

router.post('/staff', checkSchema({
  email: { in: ['body'], isEmail: true, trim: true, isLength: { options: { max: 128 } } },
  department: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 60 } } },
  permissions, posAccess: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the staff details' });
  const d = matchedData(req);
  try {
    const u = (await client.query(`SELECT userid, role FROM users WHERE lower(email) = lower($1) AND NOT is_guest AND deleted_at IS NULL`, [d.email])).rows[0];
    if (!u) return res.status(404).json({ error: 'No customer account uses that email. Ask them to sign up first.' });
    if (u.role === 'admin') return res.status(400).json({ error: 'That account is already an administrator.' });
    if (u.role !== 'support') await client.query(`UPDATE users SET role = 'support' WHERE userid = $1`, [u.userid]);
    await client.query(
      `INSERT INTO staff_members (userid, department, permissions, pos_access) VALUES ($1,$2,$3::jsonb,$4)
       ON CONFLICT (userid) DO UPDATE SET department = EXCLUDED.department, permissions = EXCLUDED.permissions, pos_access = EXCLUDED.pos_access, active = true`,
      [u.userid, d.department ?? null, JSON.stringify(d.permissions ?? {}), d.posAccess ?? false]);
    await accountMail('staff_added', d.email, `You are on the ${storeName()} support team`,
      `<p>Your account now has support access to ${storeName()}.</p><p><a href="${siteUrl()}/admin">Open the admin area</a></p>`);
    res.status(201).json({ userid: u.userid });
  } catch (err) { fail(res, err); }
});

router.patch('/staff/:id', checkSchema({
  id,
  department: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 60) } },
  permissions, posAccess: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the staff details' });
  const b = req.body ?? {};
  const userid = matchedData(req).id as number;
  try {
    const u = (await client.query(`SELECT role FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [userid])).rows[0];
    if (!u || u.role !== 'support') return res.status(404).json({ error: 'Support account not found' });
    const sets: string[] = [];
    const args: unknown[] = [userid];
    if (b.department !== undefined) { args.push(b.department ? String(b.department).trim() : null); sets.push(`department = $${args.length}`); }
    if (b.permissions !== undefined) { args.push(JSON.stringify(b.permissions ?? {})); sets.push(`permissions = $${args.length}::jsonb`); }
    if (b.posAccess !== undefined) { args.push(Boolean(b.posAccess)); sets.push(`pos_access = $${args.length}`); }
    if (b.active !== undefined) { args.push(Boolean(b.active)); sets.push(`active = $${args.length}`); }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    await client.query(
      `INSERT INTO staff_members (userid, department, permissions, pos_access, active) SELECT $1, NULL, '{}'::jsonb, false, true
       WHERE NOT EXISTS (SELECT 1 FROM staff_members WHERE userid = $1)`, [userid]);
    await client.query(`UPDATE staff_members SET ${sets.join(', ')} WHERE userid = $1`, args);
    if (b.active === false) await client.query(`UPDATE users SET token_version = token_version + 1 WHERE userid = $1`, [userid]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.delete('/staff/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const userid = matchedData(req).id as number;
  if (userid === req.adminId) return res.status(400).json({ error: 'You cannot remove your own account here.' });
  try {
    const u = (await client.query(`SELECT role FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [userid])).rows[0];
    if (!u) return res.status(404).json({ error: 'Account not found' });
    if (u.role === 'admin') return res.status(400).json({ error: 'Administrators are not managed here.' });
    await client.query(`UPDATE users SET role = 'customer', token_version = token_version + 1 WHERE userid = $1`, [userid]);
    await client.query(`DELETE FROM staff_members WHERE userid = $1`, [userid]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
