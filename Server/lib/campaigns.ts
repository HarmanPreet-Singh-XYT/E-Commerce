import { client } from '../data/DB';
import { accountMail, campaignMail } from './mailer';
import { getConfig } from './config';
import { signNewsletterToken } from './auth';
import { siteUrl, storeName } from './store';

/**
 * Email campaigns.
 *
 * A campaign is built once, then sent in batches. Each recipient is a row, so a send
 * can be resumed after a restart, an admin can see exactly who got it, and the same
 * address can never be mailed twice by one campaign.
 */

export type Audience = 'all' | 'customers' | 'subscribers' | 'promotional';

export interface Campaign {
  campaignid: number;
  title: string;
  subject: string;
  body: string;
  audience: Audience;
  status: 'draft' | 'sending' | 'sent' | 'cancelled';
  sent_count: number;
  failed_count: number;
  matched_count: number;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * Who the campaign is for. Every audience is a set of live email addresses, and every
 * one of them is someone who has not opted out of promotional email.
 */
export const audienceEmails = async (audience: Audience): Promise<{ email: string; userid: number | null }[]> => {
  if (audience === 'subscribers') {
    // The newsletter list only: confirmed subscribers who have not unsubscribed.
    const { rows } = await client.query(
      `SELECT lower(email) AS email, NULL::integer AS userid
       FROM newsletter_subscribers
       WHERE unsubscribed_at IS NULL AND status = 'confirmed'
       ORDER BY email`);
    return rows;
  }
  if (audience === 'customers') {
    // Anyone who has an account, whether or not they joined the newsletter.
    const { rows } = await client.query(
      `SELECT lower(email) AS email, userid
       FROM users
       WHERE email IS NOT NULL AND NOT is_guest AND deleted_at IS NULL
       ORDER BY userid`);
    return rows;
  }
  // 'all' and 'promotional' are the same union, deduplicated: an account's own list membership
  // must not turn into two copies of the same email.
  const { rows } = await client.query(
    `WITH list AS (
       SELECT lower(u.email) AS email, u.userid, u.promotional
       FROM users u
       WHERE u.email IS NOT NULL AND NOT u.is_guest AND u.deleted_at IS NULL
       UNION ALL
       SELECT lower(s.email) AS email, NULL::integer AS userid, true AS promotional
       FROM newsletter_subscribers s
       WHERE s.unsubscribed_at IS NULL AND s.status = 'confirmed'
     )
     SELECT email, min(userid) AS userid
     FROM list
     WHERE ($1 <> 'promotional' OR promotional)
     GROUP BY email
     ORDER BY email`, [audience]);
  return rows;
};

/**
 * Builds the recipient list for a campaign without sending anything, so the admin can
 * see the real size before committing. Safe to call twice: it is idempotent.
 */
export const prepareCampaign = async (campaignid: number): Promise<{ matched: number; added: number }> => {
  const c = (await client.query(`SELECT campaignid, audience, status FROM email_campaigns WHERE campaignid = $1`, [campaignid])).rows[0];
  if (!c) throw new Error('CAMPAIGN_NOT_FOUND');
  if (c.status !== 'draft') throw new Error('INVALID_STATE');
  const people = await audienceEmails(c.audience as Audience);

  // Respect an explicit opt-out even when the account itself wasn't filtered out.
  const optedOut = new Set((await client.query(
    `SELECT lower(email) AS email FROM newsletter_subscribers WHERE unsubscribed_at IS NOT NULL`)).rows.map(r => r.email as string));
  const wanted = people.filter(p => p.email && !optedOut.has(p.email));

  if (wanted.length) {
    await client.query(
      `INSERT INTO email_campaign_recipients (campaignid, email, userid)
       SELECT $1, x.email, x.userid FROM unnest($2::text[], $3::int[]) AS x(email, userid)
       ON CONFLICT (campaignid, email) DO NOTHING`,
      [campaignid, wanted.map(p => p.email), wanted.map(p => p.userid)]);
  }
  const matched = (await client.query(`SELECT count(*)::int AS n FROM email_campaign_recipients WHERE campaignid = $1`, [campaignid])).rows[0].n as number;
  await client.query(`UPDATE email_campaigns SET matched_count = $2 WHERE campaignid = $1`, [campaignid, matched]);
  return { matched, added: wanted.length };
};

export const renderCampaign = (c: Pick<Campaign, 'subject' | 'body' | 'title'>, email: string) => {
  const unsubscribe = `${siteUrl()}/unsubscribe?newsletter=${encodeURIComponent(signNewsletterToken(email))}`;
  return {
    subject: c.subject,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">${esc(c.title)}</h2>
  <div style="white-space:pre-line;line-height:1.6">${esc(c.body)}</div>
  <p style="color:#999;font-size:12px;margin-top:30px;border-top:1px solid #eee;padding-top:12px">
    You are receiving this because you asked to hear from ${esc(storeName())}.
    <a href="${esc(unsubscribe)}" style="color:#666">Unsubscribe</a> in one click.
  </p>
</div>`,
  };
};

/**
 * Sends one batch and returns how many went out. Called repeatedly by the route and by
 * housekeeping, so a large list never blocks a single request.
 */
export const sendCampaignBatch = async (campaignid: number, batchSize = 50): Promise<{ sent: number; failed: number; remaining: number; done: boolean }> => {
  const c = (await client.query(`SELECT * FROM email_campaigns WHERE campaignid = $1`, [campaignid])).rows[0] as Campaign | undefined;
  if (!c) throw new Error('CAMPAIGN_NOT_FOUND');
  if (c.status === 'cancelled' || c.status === 'sent') return { sent: 0, failed: 0, remaining: 0, done: true };
  if (c.status === 'draft') {
    await prepareCampaign(campaignid);
    await client.query(`UPDATE email_campaigns SET status = 'sending', started_at = COALESCE(started_at, now()) WHERE campaignid = $1`, [campaignid]);
  }

  const batch = (await client.query(
    `SELECT recipientid, email FROM email_campaign_recipients
     WHERE campaignid = $1 AND status = 'pending'
     ORDER BY recipientid LIMIT $2`, [campaignid, batchSize])).rows;

  let sent = 0, failed = 0;
  for (const r of batch) {
    const ok = await campaignMail(campaignid, r.email, renderCampaign(c, r.email));
    await client.query(
      `UPDATE email_campaign_recipients SET status = $2::varchar,
              sent_at = CASE WHEN $2::varchar = 'sent' THEN now() END, error = $3
       WHERE recipientid = $1`,
      [r.recipientid, ok ? 'sent' : 'failed', ok ? null : 'The mail server did not accept it']);
    if (ok) sent++; else failed++;
  }

  const [counts, remaining] = await Promise.all([
    client.query(`SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE status = 'failed')::int AS failed
                  FROM email_campaign_recipients WHERE campaignid = $1`, [campaignid]),
    client.query(`SELECT count(*)::int AS n FROM email_campaign_recipients WHERE campaignid = $1 AND status = 'pending'`, [campaignid]),
  ]);
  const left = remaining.rows[0].n as number;
  await client.query(
    `UPDATE email_campaigns SET sent_count = $2, failed_count = $3, status = CASE WHEN $4 = 0 THEN 'sent' ELSE status END,
            finished_at = CASE WHEN $4 = 0 THEN now() ELSE finished_at END
     WHERE campaignid = $1`,
    [campaignid, counts.rows[0].sent, counts.rows[0].failed, left]);
  return { sent, failed, remaining: left, done: left === 0 };
};

/** Resumes any campaign left mid-send (a restart, a crashed request). */
export const resumeCampaigns = async (batchSize = 50): Promise<number> => {
  const running = (await client.query(
    `SELECT campaignid FROM email_campaigns WHERE status = 'sending'
     AND EXISTS (SELECT 1 FROM email_campaign_recipients r WHERE r.campaignid = campaignid AND r.status = 'pending')
     ORDER BY campaignid LIMIT 5`)).rows;
  let done = 0;
  for (const c of running) {
    const r = await sendCampaignBatch(c.campaignid, batchSize);
    if (r.done) done++;
  }
  return done;
};

/** A plain test send to one address, so the admin can check it before mailing everyone. */
export const sendCampaignTest = async (campaignid: number, email: string): Promise<boolean> => {
  const c = (await client.query(`SELECT * FROM email_campaigns WHERE campaignid = $1`, [campaignid])).rows[0] as Campaign | undefined;
  if (!c) throw new Error('CAMPAIGN_NOT_FOUND');
  return accountMail('campaign_test', email, `[Test] ${c.subject}`, renderCampaign(c, email).html);
};
