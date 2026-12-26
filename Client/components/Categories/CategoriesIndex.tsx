"use client"
import Link from 'next/link'
import { allCategories } from '@/app/data'

export default function CategoriesIndex() {
  return (
    <section className='w-[90%] max-w-5xl py-8'>
      <nav aria-label='Breadcrumb' className='mb-4 flex items-center gap-2 text-sm'>
        <Link href='/' className='hover:underline'>Home</Link>
        <span aria-hidden>&gt;</span>
        <span className='font-medium'>Categories</span>
      </nav>
      <h1 className='mb-6 text-3xl font-semibold'>Shop by category</h1>
      <ul className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4'>
        {allCategories.map(c => (
          <li key={c.link}>
            <Link href={c.link} className='flex h-28 items-center justify-center rounded-xl border bg-white px-4 text-center font-medium text-primary-700 transition-shadow hover:shadow-md'>
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
