import React, { useLayoutEffect, useState } from 'react'
import Link from 'next/link'
import Loading from '../Loading';
import articlesDataHandler from '@/app/api/articleData';
import formatDate from '@/app/api/dateConvert';

interface Article {
  article_id: number;
  category: string;
  title: string;
  imglink: string;
  imgalt: string;
  author: string;
  published_date: string;
  content: string;
}

const BlogPage = () => {
  const [loading, setloading] = useState(true);
  const [articles, setArticles] = useState<Article[]>([]);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    articlesDataHandler().then(r => {
      if (r.status === 200) setArticles(r.data.data); else setFailed(true);
      setloading(false);
    });
  }, [])

  return (
    <div className='w-[85%] mt-10 mb-10 relative'>
      <h1 className='text-3xl font-bold mb-8'>Blog</h1>
      {loading && <div className='w-full h-[300px]'><div className='absolute left-0 right-0 z-50'><Loading/></div></div>}
      {!loading && failed && <p role='alert' className='text-red-600'>We could not load the articles right now. Please try again shortly.</p>}
      {!loading && !failed && articles.length === 0 && <p className='text-silver'>No articles yet. Check back soon.</p>}
      <div className='flex gap-8 flex-wrap'>
        {articles.map(each => (
          <article key={each.article_id} className='flex flex-col gap-4 w-[300px]'>
            <Link href={`/blog/${each.article_id}`}><img width={300} className='rounded-xl' src={each.imglink} alt={each.imgalt || each.title} /></Link>
            <div className='flex flex-col'>
              <p className='text-primary-700'>{each.category}</p>
              <h2 className='font-semibold tracking-normal text-lg mb-2'><Link href={`/blog/${each.article_id}`} className='hover:underline'>{each.title}</Link></h2>
              <p className='text-silver tracking-wider'>By <span className='text-davysilver'>{each.author}</span> / {formatDate(each.published_date)}</p>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

export default BlogPage
