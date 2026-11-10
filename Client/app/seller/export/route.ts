import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

/** Streams the seller's sales CSV. The browser never sees the API secret: this adds it and the seller's own session. */
export async function GET(req: Request) {
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const q = new URLSearchParams();
  for (const k of ['from', 'to']) { const v = searchParams.get(k); if (v) q.set(k, v); }
  const res = await fetch(`${process.env.BACKEND_URL}/api/seller/report.csv?${q}`, {
    headers: { 'x-api-secret': process.env.API_SECRET as string, 'x-user-token': token }, cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ error: res.status === 400 ? 'Check the dates' : 'Not allowed' }, { status: res.status === 400 ? 400 : res.status === 401 ? 401 : 403 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': res.headers.get('content-disposition') ?? 'attachment; filename="sales.csv"',
      'Cache-Control': 'private, no-store',
    },
  });
}
