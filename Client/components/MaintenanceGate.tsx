'use client'
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fetchStoreInfo } from '@/app/api/storeInfo';
import { STORE_NAME } from '@/Helpers/store';

/** Shows the maintenance screen to shoppers while leaving the admin area reachable. */
export default function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [maintenance, setMaintenance] = useState(false);
  useEffect(() => {
    fetchStoreInfo().then((info: any) => setMaintenance(!!info?.maintenance));
  }, []);
  const bypass = path.startsWith('/admin') || path === '/sign-in' || path === '/sign-up';
  if (maintenance && !bypass) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 dark:bg-gray-950">
        <div className="max-w-md rounded-xl bg-white p-8 text-center shadow-sm dark:bg-gray-900">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{STORE_NAME} is getting an update</h1>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">We are making a few improvements and will be back shortly. Thanks for your patience.</p>
          <a href="/admin" className="mt-4 inline-block text-sm text-primary-700 underline dark:text-primary-300">Store staff sign in</a>
        </div>
      </main>
    );
  }
  return <>{children}</>;
}
