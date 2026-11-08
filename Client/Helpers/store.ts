// Who the store is. Set these in the environment; the defaults keep a fresh checkout presentable.
export const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME || 'H-Commerce';
export const COMPANY_NAME = process.env.NEXT_PUBLIC_COMPANY_NAME || STORE_NAME;
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || '';
export const COMPANY_ADDRESS = process.env.NEXT_PUBLIC_COMPANY_ADDRESS || '';
export const SUPPORT_PHONE = process.env.NEXT_PUBLIC_SUPPORT_PHONE || '';

/** Social profiles, from NEXT_PUBLIC_SOCIAL_<NAME> env vars. Unset ones are not shown (no buttons that go nowhere). */
export const SOCIALS: { name: string; label: string; url: string }[] = ([
  ['facebook', 'Facebook', process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK],
  ['instagram', 'Instagram', process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM],
  ['x-twitter', 'X (Twitter)', process.env.NEXT_PUBLIC_SOCIAL_TWITTER],
  ['linkedin', 'LinkedIn', process.env.NEXT_PUBLIC_SOCIAL_LINKEDIN],
] as const).filter(([, , url]) => !!url && /^https?:\/\//.test(url)).map(([name, label, url]) => ({ name, label, url: url as string }));
