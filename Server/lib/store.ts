/** Who the store is, for emails and documents. All overridable from the environment. */
export const storeName = (): string => process.env.STORE_NAME || process.env.SMTP_SENDERNAME || 'H-Commerce';
export const supportEmail = (): string | undefined => process.env.SMTP_SUPPORT || process.env.SMTP_USER || undefined;
export const siteUrl = (): string => (process.env.NEXT_PUBLIC_DOMAIN || process.env.FRONTEND_SERVER_ORIGIN || '').replace(/\/$/, '');
