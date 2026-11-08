"use client"
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Common from '@/components/CommonPage/Common';
import Loading from '@/components/Loading';
import { articleByIdHandler } from '@/app/api/articleData';
import formatDate from '@/app/api/dateConvert';

const View = () => {
  const { id } = useParams<{ id: string }>();
  const [a, setA] = useState<any>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading');
  useEffect(() => {
    articleByIdHandler(id).then(r => { if (r.status === 200) { setA(r.data.data); setState('ok'); } else setState('missing'); });
  }, [id]);
  if (state === 'loading') return <div className='h-[300px] relative'><Loading/></div>;
  if (state === 'missing') return (
    <div className='my-20 text-center'>
      <h1 className='text-2xl font-bold'>Article not found</h1>
      <p className='mt-2 text-silver'>It may have been removed.</p>
      <Link href='/blog' className='mt-4 inline-block text-primary-700 underline'>Back to the blog</Link>
    </div>
  );
  return (
    <article className='max-w-3xl w-[90%] my-10'>
      <Link href='/blog' className='text-sm text-silver hover:underline'>&larr; All articles</Link>
      <p className='mt-4 text-primary-700'>{a.category}</p>
      <h1 className='text-3xl font-bold mt-1'>{a.title}</h1>
      <p className='text-silver mt-2'>By <span className='text-davysilver'>{a.author}</span> / {formatDate(a.published_date)}</p>
      <img src={a.imglink} alt={a.imgalt || a.title} className='rounded-xl mt-6 w-full' />
      <div className='mt-6 whitespace-pre-line leading-7 text-gray-800'>{a.content}</div>
    </article>
  );
};

export default function ArticleClient() { return <Common Component={View} />; }
