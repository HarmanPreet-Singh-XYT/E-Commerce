import React from 'react'
import Image from 'next/image'
import Link from 'next/link'
const NoProduct = ({ query }:{ query?:string }) => {
  return (
    <section className="bg-white">
        <div className="py-8 px-4 mx-auto max-w-(--breakpoint-xl) lg:py-16 lg:px-6">
            <div className="mx-auto max-w-(--breakpoint-sm) text-center">
                <h1 className="mb-4 text-4xl tracking-tight font-extrabold lg:text-4xl text-primary-700">{query ? `No results for “${query}”` : 'No products'}</h1>
                <p className="mb-4 text-2xl tracking-tight font-bold text-gray-900 md:text-3xl">{query ? 'Check the spelling, try a more general word, or browse the categories.' : 'Nothing here yet. Try another category or head back to the home page.'}</p>
                <Link href="/" className="inline-flex text-white bg-primary-600 hover:bg-primary-800 focus:ring-4 focus:outline-hidden focus:ring-primary-300 font-medium rounded-lg text-sm px-5 py-2.5 text-center my-4">Back to Home Page</Link>
                <Image alt='truck with parcels' className='mx-auto' height={200} width={400} src='/deliveryboxes.png'/>
            </div>
        </div>
    </section>
  )
}

export default NoProduct