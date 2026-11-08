import { cookies } from 'next/headers';

/**
 * The one place the session cookie is written.
 *  - httpOnly: page scripts (and so XSS) can't read it.
 *  - sameSite=lax: not sent on cross-site POSTs, which blunts CSRF.
 *  - maxAge is in SECONDS. "Remember me" keeps it a week; otherwise it is a
 *    browser-session cookie. (The JWT inside expires on its own regardless.)
 *  - secure only in production, so http://localhost still works in dev.
 */
export async function setSessionCookie(token: string, remember = true) {
  (await cookies()).set({
    name: 'sessionhold',
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(remember ? { maxAge: 7 * 24 * 60 * 60 } : {}),
  });
}
