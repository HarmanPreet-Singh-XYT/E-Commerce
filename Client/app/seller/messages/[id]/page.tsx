"use client"
import { useParams } from 'next/navigation'
import Thread from '@/components/Messages/Thread'

export default function SellerConversation() {
  const { id } = useParams<{ id: string }>()
  return <Thread who="seller" id={Number(id)} back="/seller/messages" />
}
