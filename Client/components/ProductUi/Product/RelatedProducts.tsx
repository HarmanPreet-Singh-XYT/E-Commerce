import Link from 'next/link';
import { imgProps } from '@/Helpers/images';
import { money, percentOff } from '@/components/Admin/format';

export interface Related { productid: number; title: string; price: string; discount: string; stars: number; imglink: string; imgalt: string }

/** "You may also like": other products from the same category. Renders nothing when there are none. */
const RelatedProducts = ({ items }: { items?: Related[] }) => {
  if (!items || items.length === 0) return null;
  return (
    <section aria-label="You may also like" className="mt-12 w-full">
      <h2 className="mb-4 text-xl font-semibold text-gray-900">You may also like</h2>
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {items.map(p => {
          const off = percentOff(p.price, p.discount);
          return (
            <li key={p.productid} className="overflow-hidden rounded-xl border bg-white">
              <Link href={`/product/${p.productid}`}>
                <img {...imgProps(p.imglink, '(min-width:768px) 25vw, 50vw')} alt={p.imgalt || p.title} className="aspect-square w-full object-cover" loading="lazy" />
                <div className="space-y-1 p-3">
                  <p className="truncate text-sm font-medium text-gray-900">{p.title}</p>
                  <p className="flex items-baseline gap-2"><span className="font-bold">{money(p.discount)}</span>{off > 0 && <span className="text-sm text-gray-400 line-through">{money(p.price)}</span>}</p>
                  {Number(p.stars) > 0 && <p className="text-xs text-gray-500"><span aria-hidden className="text-amber-500">&#9733;</span> {Number(p.stars).toFixed(1)}</p>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
export default RelatedProducts;
