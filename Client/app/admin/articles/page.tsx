"use client"
import ResourceManager from '@/components/Admin/ResourceManager';
import { adminCreateItem, adminDeleteItem, adminList, adminUpdateItem } from '@/app/api/admin';

const load = () => adminList('articles');
const pick = (d: any) => d.articles;
export default function AdminArticles() {
  return <ResourceManager title="Blog articles" intro="Posts shown on the Blog page." noun="article" idKey="article_id" load={load} pick={pick}
    create={b => adminCreateItem('articles', b)} update={(id, b) => adminUpdateItem('articles', id, b)} remove={id => adminDeleteItem('articles', id)}
    fields={[
      { key: 'title', label: 'Title', required: true, wide: true }, { key: 'author', label: 'Author', required: true }, { key: 'category', label: 'Category', placeholder: 'News' },
      { key: 'imglink', label: 'Image link', type: 'url', placeholder: 'https://…' }, { key: 'imgalt', label: 'Image description' },
      { key: 'content', label: 'Content', type: 'textarea', required: true },
    ]}
    columns={[
      { label: 'Title', render: r => <span className="font-medium">{r.title}</span> }, { label: 'Author', render: r => r.author },
      { label: 'Category', render: r => r.category ?? '—' }, { label: 'Published', render: r => r.published_date ? new Date(r.published_date).toLocaleDateString() : '—' },
    ]} />;
}
