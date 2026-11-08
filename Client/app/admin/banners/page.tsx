"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { adminCreateItem, adminDeleteItem, adminList, adminUpdateItem } from '@/app/api/admin';
import { money } from '@/components/Admin/ui';

const load = () => adminList('banners');
const pick = (d: any) => d.banners;
export default function AdminBanners() {
  return <ResourceManager title="Homepage banners" intro="The large promotional slides at the top of the home page." noun="banner" idKey="bannerid" load={load} pick={pick}
    create={b => adminCreateItem('banners', b)} update={(id, b) => adminUpdateItem('banners', id, b)} remove={id => adminDeleteItem('banners', id)}
    fields={[
      { key: 'toptitle', label: 'Top line', required: true }, { key: 'middletitle', label: 'Headline', required: true }, { key: 'bottomtitle', label: 'Bottom line', required: true },
      { key: 'buttontitle', label: 'Button text', required: true, placeholder: 'Shop now' },
      { key: 'imglink', label: 'Image link', type: 'url', required: true, wide: true, placeholder: 'https://…' },
      { key: 'startprice', label: 'Starting price', type: 'number', step: '0.01', required: true },
      { key: 'redirect_link', label: 'Button goes to', help: 'A page like /categories/men, or a full link', placeholder: '/categories/men' },
    ]}
    columns={[
      { label: 'Banner', render: r => <div className="flex items-center gap-3"><img src={r.imglink} alt="" className="h-12 w-20 rounded object-cover" /><div><div className="font-medium">{r.middletitle}</div><div className="text-xs text-gray-500">{r.toptitle} · {r.bottomtitle}</div></div></div> },
      { label: 'From', render: r => money(r.startprice) }, { label: 'Button', render: r => <span>{r.buttontitle} <span className="text-xs text-gray-500">→ {r.redirect_link || '—'}</span></span> },
    ]} />;
}
