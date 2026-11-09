"use client"
import { useParams } from 'next/navigation'
import Thread from '@/components/Messages/Thread'

export default function AdminConversation() {
  const { id } = useParams<{ id: string }>()
  return <Thread who="admin" id={Number(id)} back="/admin/conversations" />
}
