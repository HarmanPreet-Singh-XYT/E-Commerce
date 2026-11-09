"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { adminCreateItem, adminDeleteItem, adminList, adminUpdateItem } from '@/app/api/admin';
import { Badge, money } from '@/components/Admin/ui';

const load = () => adminList('banners');
const pick = (d: any) => d.banners;
export default function AdminBanners() {
  return <ResourceManager title="Homepage banners" intro="The large promotional slides at the top of the home page. Hide a banner to take it off the site without deleting it." noun="banner" idKey="bannerid" load={load} pick={pick}
    create={b => adminCreateItem('banners', b)} update={(id, b) => adminUpdateItem('banners', id, b)} remove={id => adminDeleteItem('banners', id)}
    toggle={{ key: 'active', onLabel: 'Show', offLabel: 'Hide' }}
    fields={[
      { key: 'active', label: 'Show this banner on the home page', type: 'checkbox' },
      { key: 'toptitle', label: 'Top line', required: true }, { key: 'middletitle', label: 'Headline', required: true }, { key: 'bottomtitle', label: 'Bottom line', required: true },
      { key: 'buttontitle', label: 'Button text', required: true, placeholder: 'Shop now' },
      { key: 'imglink', label: 'Banner image', type: 'image', required: true, help: 'A wide picture works best.' },
      { key: 'startprice', label: 'Starting price', type: 'number', step: '0.01', required: true },
      { key: 'redirect_link', label: 'Button goes to', help: 'A page like /categories/men, or a full link', placeholder: '/categories/men' },
    ]}
    columns={[
      { label: 'Banner', render: r => <div className="flex items-center gap-3"><img src={r.imglink} alt="" className="h-12 w-20 rounded object-cover" /><div><div className="font-medium">{r.middletitle}</div><div className="text-xs text-gray-500">{r.toptitle} · {r.bottomtitle}</div></div></div> },
      { label: 'Status', render: r => r.active ? <><Badge value="Confirmed" /> <span className="text-xs text-gray-500">Live</span></> : <><Badge value="Pending" /> <span className="text-xs text-gray-500">Hidden</span></> },
      { label: 'From', render: r => money(r.startprice) }, { label: 'Button', render: r => <span>{r.buttontitle} <span className="text-xs text-gray-500">→ {r.redirect_link || '—'}</span></span> },
    ]} />;
}
