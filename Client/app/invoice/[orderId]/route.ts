import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

/**
 * Streams an order's invoice PDF. The browser never talks to the API directly:
 * this route adds the shared secret and the customer's own session token, and
 * the API only releases the PDF to its owner (or an admin).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!/^\d{1,10}$/.test(orderId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return NextResponse.redirect(new URL('/sign-in', _req.url));

  const res = await fetch(`${process.env.BACKEND_URL}/api/user/invoice/${orderId}`, {
    headers: { 'x-api-secret': process.env.API_SECRET as string, 'x-user-token': token },
    cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ error: 'Invoice not available' }, { status: res.status === 401 ? 401 : 404 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="invoice-${orderId}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
