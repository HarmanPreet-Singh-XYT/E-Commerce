/**
 * Start-up checks on the environment. In production a missing or placeholder secret stops the server (a guessable
 * JWT key lets anyone sign in as anyone); settings that only switch features off are reported as warnings.
 */
type Env = Record<string, string | undefined>;

const PLACEHOLDER = /^(your_|change[-_ ]?me|secret$|password$|test$|xxx)/i;
const weak = (v: string | undefined, min: number): boolean => !v || v.length < min || PLACEHOLDER.test(v);

export const preflight = (env: Env = process.env): { errors: string[]; warnings: string[] } => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const prod = env.NODE_ENV === 'production';
  const bad = (msg: string) => (prod ? errors : warnings).push(msg);

  if (weak(env.JWT_ENCRYPTION_KEY, 32)) bad('JWT_ENCRYPTION_KEY is missing, a placeholder, or shorter than 32 characters.');
  if (weak(env.API_SECRET, 24)) bad('API_SECRET is missing, a placeholder, or shorter than 24 characters.');
  if (!env.DB_PASS || env.DB_PASS === 'postgres') bad('DB_PASS is empty or the default "postgres".');
  if (!env.STRIPE_SECRET_KEY || PLACEHOLDER.test(env.STRIPE_SECRET_KEY)) warnings.push('STRIPE_SECRET_KEY is not set: card payments will not work.');
  else if (prod && env.STRIPE_SECRET_KEY.startsWith('sk_test_')) warnings.push('STRIPE_SECRET_KEY is a test key.');
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) bad('STRIPE_WEBHOOK_SECRET is not set: card payments would be taken but never confirmed.');
  if (!env.SMTP_HOST || !env.SMTP_USER) warnings.push('SMTP is not configured: no emails (order updates, verification, messages) will be sent.');
  if (!env.FRONTEND_SERVER_ORIGIN) bad('FRONTEND_SERVER_ORIGIN is not set: CORS would accept any origin.');
  return { errors, warnings };
};

/** Logs the findings and returns false when the server should not start. */
export const runPreflight = (env: Env = process.env): boolean => {
  const { errors, warnings } = preflight(env);
  for (const w of warnings) console.warn(`[config]: WARNING ${w}`);
  for (const e of errors) console.error(`[config]: ERROR ${e}`);
  if (errors.length) console.error('[config]: refusing to start in production with the settings above. Fix them, or run with NODE_ENV unset for development.');
  return errors.length === 0;
};
