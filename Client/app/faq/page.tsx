import type { Metadata } from 'next';
import { STORE_NAME } from '@/Helpers/store';
import Common from '@/components/CommonPage/Common';
import FaqContent from '@/components/Faq/FaqContent';

export const metadata: Metadata = { title: 'Frequently asked questions', description: `Answers about ordering, delivery, payment, returns and your account at ${STORE_NAME}.` };

export default function Faq() {
  return <Common Component={FaqContent} />;
}
