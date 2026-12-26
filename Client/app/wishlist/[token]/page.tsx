import Link from 'next/link';
import { notFound } from 'next/navigation';
import { sharedWishlist } from '@/app/api/wishlistShare';
import { money, percentOff } from '@/components/Admin/format';
import Price from '@/components/Price';
import { imgProps } from '@/Helpers/images';
import Common from '@/components/CommonPage/Common';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Wishlist', robots: { index: false, follow: false } };

export default async function SharedWishlist({ params }: { params: Promise<{ token: string }> }) {
  const r = await sharedWishlist((await params).token);
  if (r.status !== 200) notFound();
  const { owner, items } = r.data;
  return (
    <Common>
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <Link href="/" className="text-sm text-primary-700 hover:underline">&larr; Home</Link>
      <h1 className="mt-3 text-3xl font-semibold text-gray-900">{owner ? `${owner}’s wishlist` : 'Wishlist'}</h1>
      {items.length === 0 ? <p className="py-16 text-center text-gray-500">Nothing here yet.</p> : (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {items.map((p: any) => {
            const off = percentOff(p.price, p.discount);
            return (
              <li key={p.productid} className="overflow-hidden rounded-xl border bg-white">
                <Link href={`/product/${p.productid}`}>
                  <img {...imgProps(p.imglink, '(min-width:1024px) 25vw, (min-width:768px) 33vw, 50vw')} alt={p.imgalt || p.title} className="aspect-square w-full object-cover" />
                  <div className="space-y-1 p-3">
                    <p className="truncate text-sm font-medium text-gray-900">{p.title}</p>
                    <p className="flex items-baseline gap-2"><span className="font-bold"><Price value={p.discount} /></span>{off > 0 && <span className="text-sm text-gray-400 line-through"><Price value={p.price} /></span>}</p>
                    {p.stock <= 0 && <p className="text-xs font-medium text-red-600">Sold out</p>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
    </Common>
  );
}
