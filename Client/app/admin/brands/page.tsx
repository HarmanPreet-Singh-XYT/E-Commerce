"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { Badge } from '@/components/Admin/ui';
import { adminBrands, adminCreateBrand, adminDeleteBrand, adminUpdateBrand } from '@/app/api/admin';

const pick = (d: any) => d.brands;
export default function AdminBrands() {
  return <ResourceManager title="Brands" intro="Group products by maker. Shoppers can browse each brand at /brands. Deleting a brand keeps its products." noun="brand" idKey="brandid" load={adminBrands} pick={pick}
    create={adminCreateBrand} update={adminUpdateBrand} remove={adminDeleteBrand}
    fields={[
      { key: 'name', label: 'Name', required: true },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'featured', label: 'Featured', type: 'checkbox', help: 'Listed first on the brands page.' },
    ]}
    columns={[
      { label: 'Name', render: r => <a className="text-primary-700 hover:underline" href={`/brands/${r.slug}`}>{r.name}</a> },
      { label: 'Products', render: r => r.products }, { label: 'Featured', render: r => r.featured ? <Badge value="Confirmed" /> : '—' },
    ]} />;
}
