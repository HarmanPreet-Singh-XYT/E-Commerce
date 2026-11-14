"use client"
import { useParams } from 'next/navigation';
import Common from '@/components/CommonPage/Common';
import BalancePay from '@/components/Checkout/BalancePay';

function BalancePage() {
  const { orderID } = useParams<{ orderID: string }>();
  const id = Number(orderID);
  if (!Number.isInteger(id) || id < 1) return <main className="p-10 text-center text-sm text-red-700">That order link is not valid.</main>;
  return <BalancePay orderID={id} />;
}

export default function Page() {
  return <Common Component={BalancePage} />;
}
