import Link from 'next/link';
import { STORE_NAME, SOCIALS, SUPPORT_EMAIL } from '@/Helpers/store';
import { SupportLink } from '../PolicyPage/ContactBlock';
import React from 'react'
import ContactForm from './ContactForm'

const Contact = () => {
  return (
    <div className='border-t'>
        <div className="container mx-auto px-4 py-8 w-[80%] border rounded-xl mt-5">
            <h1 className="text-4xl font-bold border-b border-gray-300 pb-2 mb-8">Contact Us</h1>

            <section className="mb-8">
                <p className='max-w-[1000px]'>We're here to help! At {STORE_NAME}, we value open communication and are committed to providing you with the best possible service. Whether you have a question, need assistance, or want to share feedback, we encourage you to get in touch with us.</p>
            </section>

            <section className="mb-8 flex flex-col gap-5">
                <h2 className="text-2xl font-semibold mb-2">How to Reach Us</h2>
                <div>
                    <h3 className="text-xl font-semibold mb-1">Customer Support:</h3>
                    <p className='max-w-[1000px]'>Our dedicated customer support team is ready to assist you with any inquiries you may have. You can reach us via the following methods:</p>
                </div>
                <div>
                    <h4 className="text-lg font-semibold mb-1">Email:</h4>
                    {SUPPORT_EMAIL
                        ? <>
                            <p>For general inquiries, order status, and support: <SupportLink/></p>
                            <p>For returns and refunds: <SupportLink/></p>
                        </>
                        : <p>Use the form below and we will reply by email.</p>}
                </div>
                {SOCIALS.length > 0 && <div>
                    <h4 className="text-lg font-semibold mb-1">Social Media:</h4>
                    <p className='max-w-[1000px]'>Connect with us on our social media channels for the latest updates, promotions, and support:</p>
                    <ul className="list-disc list-inside ml-4">
                        {SOCIALS.map(s => <li key={s.name}><a href={s.url} className="text-primary-700 hover:underline" target="_blank" rel="noopener noreferrer">{s.label}</a></li>)}
                    </ul>
                </div>}
            </section>

            <section className="mb-8">
                <h2 className="text-2xl font-semibold mb-2">Frequently Asked Questions (FAQ)</h2>
                <p>For quick answers to common questions, visit our <Link href="/faq" className="text-primary-700">FAQ</Link> page. You might find the information you need without waiting for a response.</p>
            </section>

            <section className="mb-8">
                <h2 className="text-2xl font-semibold mb-2">Feedback</h2>
                <p className='max-w-[1000px]'>We are always looking for ways to improve and would love to hear your thoughts. Whether it’s about our products, services, or website, your feedback is invaluable to us. Please send your comments and suggestions to <SupportLink/>.</p>
            </section>
            <p>Thank you for choosing {STORE_NAME}. We look forward to assisting you!</p>
        </div>
        <ContactForm/>
    </div>
  )
}

export default Contact