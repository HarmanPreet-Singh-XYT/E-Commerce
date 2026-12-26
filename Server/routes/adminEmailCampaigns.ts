import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import {
  audienceEmails, prepareCampaign, resumeCampaigns, sendCampaignBatch, sendCampaignTest,
} from '../lib/campaigns';

/** Email campaigns. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

const badState = (res: Response, err: unknown) => {
  const msg = (err as Error)?.message;
  if (msg === 'CAMPAIGN_NOT_FOUND') return res.status(404).json({ error: 'Campaign not found' });
  if (msg === 'INVALID_STATE') return res.status(409).json({ error: 'This campaign has already been sent or cancelled.' });
  return fail(res, err);
};

const listOne = async (campaignid: number) => (await client.query(
  `SELECT campaignid, title, subject, body, audience, status, sent_count, failed_count, matched_count, createdat, started_at, finished_at
   FROM email_campaigns WHERE campaignid = $1`, [campaignid])).rows[0];

router.get('/email-campaigns', async (_req: Request, res: Response) => {
  try {
    const campaigns = (await client.query(
      `SELECT campaignid, title, subject, audience, status, sent_count, failed_count, matched_count, createdat, started_at, finished_at
       FROM email_campaigns ORDER BY createdat DESC LIMIT 100`)).rows;
    // How large each audience is right now, so the admin knows what a send would reach.
    const sizes = {
      all: (await audienceEmails('all')).length,
      customers: (await audienceEmails('customers')).length,
      subscribers: (await audienceEmails('subscribers')).length,
    };
    res.json({ campaigns, audienceSizes: { ...sizes, promotional: sizes.all } });
  } catch (err) { fail(res, err); }
});

router.get('/email-campaigns/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const campaign = await listOne(matchedData(req).id as number);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    const recipients = (await client.query(
      `SELECT recipientid, email, status, error, sent_at FROM email_campaign_recipients
       WHERE campaignid = $1 ORDER BY recipientid LIMIT 200`, [campaign.campaignid])).rows;
    res.json({ campaign, recipients });
  } catch (err) { fail(res, err); }
});

router.post('/email-campaigns', checkSchema({
  title: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 160 } } },
  subject: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 200 } } },
  body: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 20000 } } },
  audience: { in: ['body'], optional: true, isIn: { options: [['all', 'customers', 'subscribers', 'promotional']] } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Fill in a title, subject and message.' });
  const d = matchedData(req);
  try {
    const row = (await client.query(
      `INSERT INTO email_campaigns (title, subject, body, audience, created_by) VALUES ($1,$2,$3,$4,$5)
       RETURNING campaignid`, [d.title, d.subject, d.body, d.audience ?? 'all', req.adminId ?? null])).rows[0];
    res.status(201).json({ campaign: await listOne(row.campaignid) });
  } catch (err) { fail(res, err); }
});

router.patch('/email-campaigns/:id', checkSchema({
  id,
  title: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 1, max: 160 } } },
  subject: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 1, max: 200 } } },
  body: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 1, max: 20000 } } },
  audience: { in: ['body'], optional: true, isIn: { options: [['all', 'customers', 'subscribers', 'promotional']] } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const cur = (await client.query(`SELECT status FROM email_campaigns WHERE campaignid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Campaign not found' });
    if (cur.status !== 'draft') return res.status(409).json({ error: 'Only a draft can be changed.' });
    await client.query(
      `UPDATE email_campaigns SET title = COALESCE($2, title), subject = COALESCE($3, subject),
              body = COALESCE($4, body), audience = COALESCE($5, audience) WHERE campaignid = $1`,
      [d.id, d.title ?? null, d.subject ?? null, d.body ?? null, d.audience ?? null]);
    // The audience may have changed, so any list built for the old one is stale.
    await client.query(`DELETE FROM email_campaign_recipients WHERE campaignid = $1 AND status = 'pending'`, [d.id]);
    res.json({ campaign: await listOne(d.id as number) });
  } catch (err) { fail(res, err); }
});

// Builds the recipient list without sending, so the admin sees exactly who would get it.
router.post('/email-campaigns/:id/prepare', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const result = await prepareCampaign(matchedData(req).id as number);
    res.json({ ...result, campaign: await listOne(matchedData(req).id as number) });
  } catch (err) { badState(res, err); }
});

router.post('/email-campaigns/:id/test', checkSchema({
  id, email: { in: ['body'], isEmail: true, trim: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Enter a valid email address' });
  const d = matchedData(req);
  try {
    const sent = await sendCampaignTest(d.id as number, d.email as string);
    if (!sent) return res.status(503).json({ error: 'The mail server is not configured, so nothing could be sent.' });
    res.json({ message: `Test sent to ${d.email}` });
  } catch (err) { badState(res, err); }
});

router.post('/email-campaigns/:id/send', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    // One batch per call keeps the request short; the admin screen calls again while
    // `done` is false, and housekeeping resumes anything abandoned.
    const result = await sendCampaignBatch(matchedData(req).id as number);
    res.json({ ...result, campaign: await listOne(matchedData(req).id as number) });
  } catch (err) { badState(res, err); }
});

// Sends the whole remaining list in this one request. Only sensible for modest lists.
router.post('/email-campaigns/:id/send-all', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const campaignid = matchedData(req).id as number;
  try {
    let sent = 0, failed = 0, guard = 0;
    let result = await sendCampaignBatch(campaignid, 50);
    sent += result.sent; failed += result.failed;
    while (!result.done && guard++ < 200) {
      result = await sendCampaignBatch(campaignid, 50);
      sent += result.sent; failed += result.failed;
    }
    res.json({ sent, failed, done: result.done, campaign: await listOne(campaignid) });
  } catch (err) { badState(res, err); }
});

router.post('/email-campaigns/:id/cancel', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const campaignid = matchedData(req).id as number;
  try {
    const r = await client.query(
      `UPDATE email_campaigns SET status = 'cancelled', finished_at = now()
       WHERE campaignid = $1 AND status IN ('draft','sending') RETURNING campaignid`, [campaignid]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This campaign is not running.' });
    await client.query(`UPDATE email_campaign_recipients SET status = 'skipped' WHERE campaignid = $1 AND status = 'pending'`, [campaignid]);
    res.json({ campaign: await listOne(campaignid) });
  } catch (err) { fail(res, err); }
});

router.delete('/email-campaigns/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    // A campaign that has gone out is a record of what was mailed: keep it.
    const r = await client.query(
      `DELETE FROM email_campaigns WHERE campaignid = $1 AND status IN ('draft','cancelled') RETURNING campaignid`,
      [matchedData(req).id]);
    if (!r.rows[0]) return res.status(409).json({ error: 'A campaign that has been sent is kept as a record and cannot be deleted.' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// Resumes anything a restart left half-sent.
router.post('/email-campaigns/resume', async (_req: Request, res: Response) => {
  try { res.json({ finished: await resumeCampaigns() }); }
  catch (err) { fail(res, err); }
});

export default router;
