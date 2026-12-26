"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { Badge } from '@/components/Admin/ui';
import { adminCreateItem, adminDeleteItem, adminList, adminUpdateItem } from '@/app/api/admin';

const load = () => adminList('deals');
const pick = (d: any) => d.deals;
export default function AdminDeals() {
  return <ResourceManager title="Deal of the Day" intro="Shown on the home page until the end time passes. With no live deal the section is hidden." noun="deal" idKey="dealid" load={load} pick={pick}
    create={b => adminCreateItem('deals', b)} update={(id, b) => adminUpdateItem('deals', id, { end_time: b.end_time, available: b.available, sold: b.sold })} remove={id => adminDeleteItem('deals', id)}
    fields={[
      { key: 'productid', label: 'Product ID', type: 'number', required: true, fixedOnEdit: true, help: 'The number in the product’s admin address (/admin/products/ID). Fixed once the deal exists.' },
      { key: 'end_time', label: 'Ends', type: 'datetime', required: true },
      { key: 'available', label: 'Units on offer', type: 'number', required: true }, { key: 'sold', label: 'Already sold', type: 'number', help: 'Blank = 0' },
    ]}
    columns={[
      { label: 'Product', render: r => <a className="text-primary-700 hover:underline" href={`/admin/products/${r.productid}`}>#{r.productid} {r.title}</a> },
      { label: 'Ends', render: r => new Date(r.end_time).toLocaleString() }, { label: 'Sold / offered', render: r => `${r.sold ?? 0} / ${r.available ?? 0}` },
      { label: 'Status', render: r => r.live ? <Badge value="Confirmed" /> : <Badge value="Cancelled" /> },
    ]} />;
}
