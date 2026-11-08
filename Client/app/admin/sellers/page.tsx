"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { adminCreateItem, adminDeleteItem, adminList, adminUpdateItem } from '@/app/api/admin';

const load = () => adminList('sellers');
const pick = (d: any) => d.sellers;
export default function AdminSellers() {
  return <ResourceManager title="Sellers" intro="The “By …” name on product pages. Assign a seller to a product from its edit page." noun="seller" idKey="seller_id" load={load} pick={pick}
    create={b => adminCreateItem('sellers', b)} update={(id, b) => adminUpdateItem('sellers', id, b)} remove={id => adminDeleteItem('sellers', id)}
    fields={[
      { key: 'company_name', label: 'Company name', required: true }, { key: 'name', label: 'Contact name' },
      { key: 'email', label: 'Email', type: 'email' }, { key: 'phone_number', label: 'Phone' }, { key: 'store_url', label: 'Website', type: 'url', placeholder: 'https://…' },
    ]}
    columns={[
      { label: 'Company', render: r => <span className="font-medium">{r.company_name}</span> }, { label: 'Contact', render: r => [r.name, r.email].filter(Boolean).join(' · ') || '—' },
      { label: 'Products', render: r => r.products },
    ]} />;
}
