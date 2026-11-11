"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import type { Field } from '@/components/Admin/ResourceManager';
import { Badge } from '@/components/Admin/ui';
import { adminCollections, adminDeleteCollection, adminSaveCollection } from '@/app/api/admin';

const pick = (d: any) => d.collections.map((c: any) => ({ ...c, productIds: (c.product_ids ?? []).join(', ') }));
export default function AdminCollections() {
  return <ResourceManager title="Collections" intro="Hand-picked sets of products, such as “Summer picks”. A product can be in several. Shown at /collections/name." noun="collection" idKey="collectionid" load={adminCollections} pick={pick}
    create={b => adminSaveCollection(null, b as any)} update={(id, b) => adminSaveCollection(id, b as any)} remove={adminDeleteCollection}
    toggle={{ key: 'active', onLabel: 'Hide', offLabel: 'Show' }}
    fields={([
      { key: 'name', label: 'Name', required: true },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'productIds', label: 'Product IDs', wide: true, placeholder: '12, 15, 40', help: 'Comma-separated. The number in each product’s admin address (/admin/products/ID). Saving replaces the whole list.' },
      { key: 'active', label: 'Visible in the shop', type: 'checkbox' },
    ] as Field[])}
    columns={[
      { label: 'Name', render: r => <a className="text-primary-700 hover:underline" href={`/collections/${r.slug}`}>{r.name}</a> },
      { label: 'Products', render: r => r.products }, { label: 'Status', render: r => r.active ? <Badge value="Confirmed" /> : <Badge value="Cancelled" /> },
    ]} />;
}
