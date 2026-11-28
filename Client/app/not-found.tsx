import Common from '@/components/CommonPage/Common';
import NotFoundContent from '@/components/NotFoundContent';

export const metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return <Common Component={NotFoundContent} />;
}
