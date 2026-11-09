"use client"
import { useParams } from 'next/navigation'
import Common from '@/components/CommonPage/Common'
import Thread from '@/components/Messages/Thread'

const Page = () => {
  const { id } = useParams<{ id: string }>()
  return <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8"><Thread who="customer" id={Number(id)} back="/messages" /></main>
}
export default function Conversation() { return <Common Component={Page} /> }
