import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

/** Streams a consignment's shipping label PDF. The API checks the admin session token. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return NextResponse.redirect(new URL('/sign-in', req.url));
  const res = await fetch(`${process.env.BACKEND_URL}/api/admin/consignments/${id}/label`, {
    headers: { 'x-api-secret': process.env.API_SECRET as string, 'x-user-token': token },
    cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ error: 'Label not available' }, { status: res.status === 401 ? 401 : 404 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="label-${id}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
