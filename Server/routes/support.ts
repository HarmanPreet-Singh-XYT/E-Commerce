import express, { Request, Response } from 'express';
import { botGuard } from '../lib/botguard';
import { matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { badRequest } from '../lib/http';
import { sendContactToSupport } from '../lib/mailer';
import { contactSchema } from '../validators/supportValidation';

const router = express.Router();

// The message is always kept (the admin inbox is the source of truth); forwarding it by email is best-effort.
router.post('/contact', botGuard, contactSchema, async (req: Request, res: Response) => {
  const result = validationResult(req);
  if (!result.isEmpty()) return badRequest(res, result);
  const { name, email, phone, method, message } = matchedData(req);
  try {
    const inserted = await client.query(
      `INSERT INTO contact_queries(name,email,number,method,message) VALUES ($1,$2,$3,$4,$5) RETURNING queryid`,
      [name, email, phone, method, message]);
    const id: number = inserted.rows[0].queryid;
    const mail = await sendContactToSupport({ id, name, email, phone, method, message });
    await client.query(`UPDATE contact_queries SET mail_status = $2 WHERE queryid = $1`, [id, mail]);
    res.status(200).json({ id });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
});
export default router;
