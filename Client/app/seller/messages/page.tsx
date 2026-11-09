"use client"
import Inbox from '@/components/Messages/Inbox'

export default function SellerMessages() {
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Messages</h1><p className="mt-1 text-sm text-gray-600">Questions from shoppers about your products and orders.</p></div>
      <Inbox who="seller" base="/seller/messages" />
    </div>
  )
}
