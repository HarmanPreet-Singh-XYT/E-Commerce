"use client"
import { useParams, useRouter } from 'next/navigation';
import GuestForm from '@/components/Checkout/GuestForm';

export default function GuestCheckout() {
  const { productID, sizeID, colorID } = useParams<{ productID: string; sizeID: string; colorID: string }>();
  const router = useRouter();
  // The quantity chosen on the product page rides along as ?qty= (read client-side to avoid a Suspense boundary).
  const qs = () => { const q = Number(new URLSearchParams(window.location.search).get('qty')); return Number.isInteger(q) && q >= 1 && q <= 20 ? `?qty=${q}` : ''; };
  const target = () => `/checkout/${productID}/${sizeID}/${colorID}${qs()}`;
  return <GuestForm onDone={() => router.push(target())} signInNext={target} />;
}
