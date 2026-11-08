import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

const KINDS = new Set(['orders', 'customers', 'products']);

/** Streams an admin CSV export. The browser never sees the API secret: this adds it and the admin's own session. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!KINDS.has(kind)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const res = await fetch(`${process.env.BACKEND_URL}/api/admin/export/${kind}.csv`, {
    headers: { 'x-api-secret': process.env.API_SECRET as string, 'x-user-token': token }, cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ error: 'Not allowed' }, { status: res.status === 401 ? 401 : 403 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="${kind}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
