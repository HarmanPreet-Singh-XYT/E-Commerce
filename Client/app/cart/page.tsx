import type { Metadata } from 'next';
import Common from '@/components/CommonPage/Common';
import CartPage from '@/components/Cart/CartPage';

export const metadata: Metadata = { title: 'Shopping cart', robots: { index: false, follow: false } };

export default function Cart() {
  return <Common Component={CartPage} />;
}
