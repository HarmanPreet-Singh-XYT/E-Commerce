import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
const NoOrders = () => {
  return (
    <section className="bg-white">
        <div className="py-8 px-4 mx-auto max-w-(--breakpoint-xl) lg:py-16 lg:px-6">
            <div className="mx-auto max-w-(--breakpoint-sm) text-center">
                <h1 className="mb-4 text-7xl tracking-tight font-extrabold lg:text-5xl text-primary-700">No orders yet</h1>
                <p className="mb-4 text-3xl tracking-tight font-bold text-gray-900 md:text-4xl">Your orders will show up here once you place one</p>
                <Link href="/" className="inline-flex text-white bg-primary-600 hover:bg-primary-800 focus:ring-4 focus:outline-hidden focus:ring-primary-300 font-medium rounded-lg text-sm px-5 py-2.5 text-center my-4">Back to Home Page</Link>
                <Image alt='guy with checklist and parcels' className='mx-auto' height={200} width={400} src='/deliveryguy.png'/>
            </div>   
        </div>
    </section>
  )
}

export default NoOrders