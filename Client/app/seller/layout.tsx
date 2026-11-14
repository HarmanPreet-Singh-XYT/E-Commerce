import Link from 'next/link';
import { redirect } from 'next/navigation';
import { sellerMe } from '@/app/api/seller';
import { msgList } from '@/app/api/messages';

export const metadata = { title: 'Seller dashboard', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV = [
  ['/seller', 'Dashboard'], ['/seller/orders', 'Orders'], ['/seller/products', 'Products'], ['/seller/products/new', 'Add product'],
  ['/seller/messages', 'Messages'], ['/seller/returns', 'Returns'], ['/seller/earnings', 'Earnings'], ['/seller/reports', 'Reports'], ['/seller/coupons', 'Coupons'], ['/seller/boosts', 'Boosts'], ['/seller/ai', 'AI assistant'], ['/seller/reviews', 'Reviews'], ['/seller/plan', 'Plan'], ['/seller/access', 'Access'], ['/seller/team', 'Team'], ['/seller/profile', 'Profile'],
] as const;

const SECTION: Record<string, string> = {
  '/seller/orders': 'orders', '/seller/returns': 'returns', '/seller/products': 'products', '/seller/products/new': 'products',
  '/seller/messages': 'messages', '/seller/coupons': 'coupons', '/seller/reports': 'reports', '/seller/earnings': 'earnings',
  '/seller/reviews': 'reports', '/seller/profile': 'profile',
};

export default async function SellerLayout({ children }: { children: React.ReactNode }) {
  const me = await sellerMe();
  if (me.status === 401) redirect('/sign-in?next=/seller');
  if (me.status === 404) redirect('/sell');
  if (me.status !== 200) {
    return <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6"><div className="max-w-md rounded-lg bg-white p-8 text-center shadow-sm"><h1 className="text-xl font-semibold">Something went wrong</h1><p className="mt-2 text-sm text-gray-600">The seller service is unavailable. Please try again.</p></div></main>;
  }
  const s = me.data.seller;
  const inbox = await msgList('seller');
  const unread: number = inbox.status === 200 ? inbox.data?.unread ?? 0 : 0;
  if (s.status === 'pending' || s.status === 'rejected') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div role="status" className="max-w-md rounded-lg bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-gray-900">{s.status === 'pending' ? 'Application under review' : 'Application not approved'}</h1>
          <p className="mt-2 text-sm text-gray-600">{s.status === 'pending' ? `Thanks for applying with ${s.company_name}. We will email you as soon as it has been reviewed.` : `We could not approve ${s.company_name}.`}</p>
          {s.decision_note && <p className="mt-2 text-sm text-gray-600">Note from the store: {s.decision_note}</p>}
          <Link href="/" className="mt-4 inline-block text-sm text-primary-700 hover:underline">Back to store</Link>
        </div>
      </main>
    );
  }
  const nav = NAV.filter(([href]) => {
    if (!s.is_staff) return true;
    // Staff see only the sections the owner allowed, and cannot manage the team or request capabilities.
    if (href === '/seller/team' || href === '/seller/access' || href === '/seller/boosts' || href === '/seller/ai') return false;
    const section = SECTION[href] ?? (href.startsWith('/seller/products') ? 'products' : null);
    return section ? s.permissions?.[section] === true : true;
  });
  return (
    <div className="min-h-screen bg-gray-50 md:flex">
      <nav aria-label="Seller" className="border-b border-gray-200 bg-white md:min-h-screen md:w-56 md:border-b-0 md:border-r">
        <div className="px-4 py-4"><div className="text-lg font-semibold text-gray-900">Seller</div><div className="truncate text-xs text-gray-500">{s.company_name}{s.is_staff && <span className="ml-2 rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-medium text-primary-700">Staff</span>}</div></div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:block md:space-y-1 md:pb-0">
          {nav.map(([href, label]) => <li key={href}><Link href={href} className="block whitespace-nowrap rounded-md px-3 py-2 text-sm text-gray-700 hover:bg-gray-100">{label}{href === '/seller/messages' && unread > 0 && <span className="ml-2 rounded-full bg-primary-600 px-2 text-xs text-white">{unread}</span>}</Link></li>)}
          <li><Link href={`/sellers/${s.seller_id}`} className="block whitespace-nowrap rounded-md px-3 py-2 text-sm text-gray-500 hover:bg-gray-100">View my store</Link></li>
          <li><Link href="/" className="block whitespace-nowrap rounded-md px-3 py-2 text-sm text-gray-500 hover:bg-gray-100">&larr; Shop</Link></li>
        </ul>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        {s.status === 'closed' && <div role="status" className="mb-4 rounded-md bg-gray-100 px-4 py-3 text-sm text-gray-700">Your seller account is closed and your listings are hidden. Orders, earnings and payouts stay available here. To start selling again, contact the store.</div>}
        {s.status === 'suspended' && <div role="alert" className="mb-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">Your seller account is suspended. Your listings are hidden, but you can still fulfil existing orders and see your earnings.{s.decision_note ? ` Note from the store: ${s.decision_note}` : ''}</div>}
        {['past_due', 'cancelled'].includes(s.subscription_status) && (
          <div role="alert" className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Your seller plan is {s.subscription_status === 'past_due' ? 'past due' : 'cancelled'}. New products and changes are paused; existing orders still work.{' '}
            <Link href="/seller/plan" className="font-medium underline">Update your plan</Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
