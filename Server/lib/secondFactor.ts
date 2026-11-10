import { client } from '../data/DB';
import { findRecovery, matchStep, openSecret } from './totp';

/**
 * Checks the second step of a sign-in (or a security-sensitive action) for a user with two-step turned on: either the
 * current authenticator code or an unused recovery code. A code is accepted once: the step it matched is remembered, and a
 * recovery code is removed as it is spent. Returns true when the code was good (and has now been used up).
 */
export const checkSecondFactor = async (userid: number, code: unknown): Promise<boolean> => {
  if (typeof code !== 'string' || !code.trim()) return false;
  const u = (await client.query(`SELECT totp_secret, totp_last_step, totp_recovery FROM users WHERE userid = $1 AND totp_enabled_at IS NOT NULL`, [userid])).rows[0];
  if (!u?.totp_secret) return false;
  const step = matchStep(openSecret(u.totp_secret), code.trim());
  if (step !== null) {
    // Atomic: two requests carrying the same code cannot both pass.
    const r = await client.query(`UPDATE users SET totp_last_step = $2 WHERE userid = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)`, [userid, step]);
    return r.rowCount === 1;
  }
  const i = findRecovery(u.totp_recovery, code);
  if (i < 0) return false;
  const spent = u.totp_recovery[i] as string;
  const r = await client.query(`UPDATE users SET totp_recovery = array_remove(totp_recovery, $2) WHERE userid = $1 AND $2 = ANY(totp_recovery)`, [userid, spent]);
  return r.rowCount === 1;
};

export const hasSecondFactor = async (userid: number): Promise<boolean> =>
  !!(await client.query(`SELECT 1 FROM users WHERE userid = $1 AND totp_enabled_at IS NOT NULL`, [userid])).rowCount;
