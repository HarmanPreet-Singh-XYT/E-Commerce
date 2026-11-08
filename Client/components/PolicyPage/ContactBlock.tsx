import Link from 'next/link';
import { COMPANY_ADDRESS, COMPANY_NAME, SUPPORT_EMAIL } from '@/Helpers/store';

/** Contact details from the store's configuration. Anything not configured is simply left out, never faked. */
export const SupportLink = ({ label }: { label?: string }) =>
  SUPPORT_EMAIL
    ? <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary-700">{label ?? SUPPORT_EMAIL}</a>
    : <Link href="/contact" className="text-primary-700">{label ?? 'our contact page'}</Link>;

export const ContactBlock = () => (
  <address className="not-italic">
    {COMPANY_NAME}<br />
    {COMPANY_ADDRESS && <>{COMPANY_ADDRESS.split('|').map((l, i) => <span key={i}>{l.trim()}<br /></span>)}</>}
    {SUPPORT_EMAIL ? <>Email: <SupportLink /><br /></> : <>Contact: <SupportLink /><br /></>}
  </address>
);
