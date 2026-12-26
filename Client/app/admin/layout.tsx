import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminMe } from '@/app/api/admin';
import { AdminNav, AdminTopBar, type NavGroup } from '@/components/Admin/AdminNav';

export const metadata = { title: { absolute: 'Admin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const GROUPS = [
  { title: 'Overview', items: [['/admin', 'Dashboard']] },
  { title: 'Orders', items: [['/admin/orders', 'Orders'], ['/admin/drafts', 'Draft orders'], ['/admin/pos', 'POS'], ['/admin/preorders', 'Pre-orders'], ['/admin/quotes', 'Quotes'], ['/admin/abandoned-checkouts', 'Abandoned checkouts'], ['/admin/returns', 'Returns'], ['/admin/risk', 'Risk review'], ['/admin/invoices', 'Invoices']] },
  { title: 'Delivery', items: [['/admin/dispatch', 'Dispatch'], ['/admin/riders', 'Riders'], ['/admin/shipping', 'Shipping']] },
  { title: 'Products', items: [['/admin/products', 'Products & stock'], ['/admin/products/new', 'Add product'], ['/admin/inventory', 'Inventory'], ['/admin/variants', 'Variant presets'], ['/admin/categories', 'Categories'], ['/admin/brands', 'Brands'], ['/admin/collections', 'Collections']] },
  { title: 'Customers', items: [['/admin/customers', 'Customers'], ['/admin/messages', 'Messages'], ['/admin/reviews', 'Reviews'], ['/admin/conversations', 'Seller chats']] },
  { title: 'Finance', items: [['/admin/finance', 'Finance'], ['/admin/payments', 'Payments'], ['/admin/expenses', 'Expenses'], ['/admin/tax', 'Tax rates'], ['/admin/currencies', 'Currencies'], ['/admin/settlements', 'Settlements']] },
  { title: 'Marketing', items: [['/admin/coupons', 'Coupons'], ['/admin/gift-cards', 'Gift cards'], ['/admin/deals', 'Deals'], ['/admin/banners', 'Banners'], ['/admin/campaigns', 'Campaigns'], ['/admin/email-campaigns', 'Email campaigns'], ['/admin/articles', 'Blog'], ['/admin/newsletter', 'Newsletter'], ['/admin/affiliates', 'Affiliates'], ['/admin/loyalty', 'Loyalty'], ['/admin/search', 'Search insights'], ['/admin/analytics', 'Traffic'], ['/admin/channels', 'Social inbox']] },
  { title: 'Marketplace', items: [['/admin/sellers', 'Sellers'], ['/admin/vendor-plans', 'Vendor plans'], ['/admin/onboarding', 'Seller onboarding'], ['/admin/access-requests', 'Access requests']] },
  { title: 'Store', items: [['/admin/settings', 'Settings'], ['/admin/staff', 'Team'], ['/admin/integrations', 'Integrations'], ['/admin/notifications', 'Notifications'], ['/admin/ai', 'AI Studio'], ['/admin/activity', 'Activity']] },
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
  const groups: NavGroup[] = GROUPS
    .map(g => ({ title: g.title, items: g.items.filter(([href]) => me.data?.role !== 'support' || (SUPPORT_NAV.has(href) && (href !== '/admin/pos' || me.data?.posAccess))) }))
    .filter(g => g.items.length > 0);
  return (
    <div className="min-h-screen bg-gray-50 md:flex">
      <AdminNav title={me.data?.role === 'support' ? 'Support' : 'Admin'} groups={groups} />
      <div className="min-w-0 flex-1">
        <AdminTopBar groups={groups} />
        <main className="p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
