import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminMe } from '@/app/api/admin';

export const metadata = { title: 'Admin | H-Commerce', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const NAV = [
  ['/admin', 'Dashboard'], ['/admin/finance', 'Finance'], ['/admin/expenses', 'Expenses'], ['/admin/payments', 'Payments'],
  ['/admin/orders', 'Orders'], ['/admin/drafts', 'Draft orders'], ['/admin/pos', 'POS'], ['/admin/dispatch', 'Dispatch'], ['/admin/riders', 'Riders'], ['/admin/preorders', 'Pre-orders'], ['/admin/quotes', 'Quotes'], ['/admin/abandoned-checkouts', 'Abandoned checkouts'], ['/admin/customers', 'Customers'], ['/admin/messages', 'Messages'], ['/admin/products', 'Products & stock'],
  ['/admin/products/new', 'Add product'], ['/admin/inventory', 'Inventory'], ['/admin/variants', 'Variant presets'], ['/admin/categories', 'Categories'], ['/admin/brands', 'Brands'], ['/admin/collections', 'Collections'], ['/admin/returns', 'Returns'], ['/admin/risk', 'Risk review'], ['/admin/coupons', 'Coupons'], ['/admin/gift-cards', 'Gift cards'], ['/admin/shipping', 'Shipping'], ['/admin/tax', 'Tax rates'], ['/admin/currencies', 'Currencies'],
  ['/admin/banners', 'Banners'], ['/admin/campaigns', 'Campaigns'], ['/admin/email-campaigns', 'Email campaigns'], ['/admin/deals', 'Deals'], ['/admin/articles', 'Blog'], ['/admin/reviews', 'Reviews'], ['/admin/search', 'Search insights'], ['/admin/newsletter', 'Newsletter'], ['/admin/sellers', 'Sellers'], ['/admin/vendor-plans', 'Vendor plans'], ['/admin/affiliates', 'Affiliates'], ['/admin/loyalty', 'Loyalty'], ['/admin/onboarding', 'Seller onboarding'], ['/admin/access-requests', 'Access requests'], ['/admin/settlements', 'Settlements'], ['/admin/staff', 'Team'], ['/admin/conversations', 'Seller chats'], ['/admin/invoices', 'Invoices'], ['/admin/integrations', 'Integrations'], ['/admin/settings', 'Settings'], ['/admin/analytics', 'Traffic'], ['/admin/channels', 'Social inbox'], ['/admin/notifications', 'Notifications'], ['/admin/ai', 'AI Studio'], ['/admin/activity', 'Activity'],
] as const;

/** What support staff can use; the server enforces the same list. */
const SUPPORT_NAV = new Set(['/admin', '/admin/orders', '/admin/customers', '/admin/messages', '/admin/returns', '/admin/conversations', '/admin/reviews', '/admin/pos']);

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await adminMe();
  if (me.status === 401) redirect('/sign-in');
  if (me.status !== 200) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md rounded-lg bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-gray-900">{me.status === 403 ? 'Admins only' : 'Something went wrong'}</h1>
          <p className="mt-2 text-sm text-gray-600">
            {me.status === 403 ? 'Your account does not have access to the admin area.' : 'The admin service is unavailable. Please try again.'}
          </p>
          <Link href="/" className="mt-4 inline-block text-sm text-primary-700 hover:underline">Back to store</Link>
        </div>
      </main>
    );
  }
  return (
    <div className="min-h-screen bg-gray-50 md:flex">
      <nav aria-label="Admin" className="border-b border-gray-200 bg-white md:min-h-screen md:w-56 md:border-b-0 md:border-r">
        <div className="px-4 py-4 text-lg font-semibold text-gray-900">{me.data?.role === 'support' ? 'Support' : 'Admin'}</div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:block md:space-y-1 md:pb-0">
          {NAV.filter(([href]) => me.data?.role !== 'support' || SUPPORT_NAV.has(href)).map(([href, label]) => (
            <li key={href}><Link href={href} className="block whitespace-nowrap rounded-md px-3 py-2 text-sm text-gray-700 hover:bg-gray-100">{label}</Link></li>
          ))}
          <li><Link href="/" className="block whitespace-nowrap rounded-md px-3 py-2 text-sm text-gray-500 hover:bg-gray-100">&larr; Store</Link></li>
        </ul>
      </nav>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
