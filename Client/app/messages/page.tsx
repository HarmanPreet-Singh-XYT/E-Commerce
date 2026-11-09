"use client"
import Common from '@/components/CommonPage/Common'
import Inbox from '@/components/Messages/Inbox'

const Page = () => (
  <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
    <h1 className="mb-4 text-2xl font-semibold text-gray-900">Messages</h1>
    <Inbox who="customer" base="/messages" />
  </main>
)
export default function Messages() { return <Common Component={Page} /> }
