import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

/** Streams an order's A4 invoice, 80mm POS receipt or parcel sticker. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; variant: string }> }) {
  const { id, variant } = await params;
  if (!/^\d{1,10}$/.test(id) || !['online', 'pos', 'sticker'].includes(variant)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return NextResponse.redirect(new URL('/sign-in', req.url));
  const res = await fetch(`${process.env.BACKEND_URL}/api/admin/orders/${id}/invoice/${variant}`, {
    headers: { 'x-api-secret': process.env.API_SECRET as string, 'x-user-token': token },
    cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ error: 'Document not available' }, { status: res.status === 401 ? 401 : 404 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="${variant}-${id}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
