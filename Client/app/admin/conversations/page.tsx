"use client"
import Inbox from '@/components/Messages/Inbox'

export default function AdminConversations() {
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Seller conversations</h1><p className="mt-1 text-sm text-gray-600">Every conversation between a shopper and a seller. Step in when something needs the store.</p></div>
      <Inbox who="admin" base="/admin/conversations" showFilter />
    </div>
  )
}
