import { createHash } from 'crypto';
import { client } from '../data/DB';

const clean = (v: unknown, max = 255) => String(v ?? '').trim().slice(0, max);
const hostOf = (referrer: string): string => {
  try { return new URL(referrer).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};
const sourceOf = (referrer: string): string => {
  const host = hostOf(referrer);
  if (!host) return 'direct';
  if (/google\./.test(host)) return 'Google';
  if (/bing\./.test(host)) return 'Bing';
  if (/facebook\.|fb\./.test(host)) return 'Facebook';
  if (/instagram\./.test(host)) return 'Instagram';
  if (/tiktok\./.test(host)) return 'TikTok';
  if (/twitter\.|x\.com$/.test(host)) return 'X';
  if (/pinterest\./.test(host)) return 'Pinterest';
  return host;
};
const deviceOf = (ua: string): string => /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'Mobile' : 'Desktop';

/** A one-way daily visitor hash; no raw address is stored. */
const visitorHash = (ip: string, ua: string) =>
  createHash('sha256').update(`${new Date().toISOString().slice(0, 10)}|${ip}|${ua}|${process.env.API_SECRET ?? ''}`).digest('hex');

export const recordView = async (p: { path: string; sessionId?: string; referrer?: string; ip?: string; userAgent?: string; country?: string }): Promise<void> => {
  const path = clean(p.path, 255) || '/';
  const referrer = clean(p.referrer, 255) || null;
  const ua = String(p.userAgent ?? '');
  await client.query(
    `INSERT INTO page_views (path, visitor_hash, session_id, referrer, source, country, device)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [path, visitorHash(String(p.ip ?? ''), ua), clean(p.sessionId, 64) || null, referrer,
      sourceOf(referrer ?? ''), clean(p.country, 2).toUpperCase() || null, deviceOf(ua)]);
};

export interface AnalyticsSummary {
  days: number;
  views: number;
  visitors: number;
  sessions: number;
  daily: { day: string; views: number; visitors: number }[];
  pages: { path: string; views: number }[];
  sources: { source: string; views: number }[];
  countries: { country: string | null; views: number }[];
  devices: { device: string | null; views: number }[];
}

export const analyticsSummary = async (days: number): Promise<AnalyticsSummary> => {
  const since = Math.max(1, Math.min(365, Math.trunc(days)));
  const [totals, daily, pages, sources, countries, devices] = await Promise.all([
    client.query(
      `SELECT COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors, COUNT(DISTINCT session_id)::int AS sessions
       FROM page_views WHERE createdat > now() - make_interval(days => $1)`, [since]),
    client.query(
      `SELECT to_char(date_trunc('day', createdat), 'YYYY-MM-DD') AS day, COUNT(*)::int AS views,
              COUNT(DISTINCT visitor_hash)::int AS visitors
       FROM page_views WHERE createdat > now() - make_interval(days => $1)
       GROUP BY 1 ORDER BY 1`, [since]),
    client.query(`SELECT path, COUNT(*)::int AS views FROM page_views WHERE createdat > now() - make_interval(days => $1) GROUP BY path ORDER BY views DESC LIMIT 15`, [since]),
    client.query(`SELECT COALESCE(source, 'direct') AS source, COUNT(*)::int AS views FROM page_views WHERE createdat > now() - make_interval(days => $1) GROUP BY 1 ORDER BY views DESC LIMIT 10`, [since]),
    client.query(`SELECT country, COUNT(*)::int AS views FROM page_views WHERE createdat > now() - make_interval(days => $1) GROUP BY country ORDER BY views DESC LIMIT 15`, [since]),
    client.query(`SELECT device, COUNT(*)::int AS views FROM page_views WHERE createdat > now() - make_interval(days => $1) GROUP BY device ORDER BY views DESC`, [since]),
  ]);
  return {
    days: since, views: totals.rows[0].views, visitors: totals.rows[0].visitors, sessions: totals.rows[0].sessions,
    daily: daily.rows, pages: pages.rows, sources: sources.rows, countries: countries.rows, devices: devices.rows,
  };
};

export const pruneAnalytics = async (days = 365): Promise<void> => {
  await client.query(`DELETE FROM page_views WHERE createdat < now() - make_interval(days => $1)`, [days]);
};
