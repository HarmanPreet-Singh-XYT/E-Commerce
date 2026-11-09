import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';

export const dynamic = 'force-dynamic';

/** Serves uploaded product/banner pictures. They live with the API; this is the public address for them. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!/^[a-f0-9]{32}(_w400|_w800|_og)?\.(jpg|png|gif|webp)$/.test(name)) return new NextResponse('Not found', { status: 404 });
  try {
    // With a CDN configured the API answers with a redirect; pass it on so browsers fetch from the CDN, not through us.
    const r = await axios.get(`${process.env.BACKEND_URL}/api/uploads/${name}`, { responseType: 'arraybuffer', headers: { 'x-api-secret': process.env.API_SECRET ?? '' }, maxRedirects: 0, validateStatus: s => s === 200 || s === 302 });
    if (r.status === 302 && typeof r.headers.location === 'string' && /^https?:\/\//.test(r.headers.location)) {
      return NextResponse.redirect(r.headers.location, { status: 302, headers: { 'Cache-Control': 'public, max-age=3600' } });
    }
    return new NextResponse(r.data, { status: 200, headers: {
      'Content-Type': String(r.headers['content-type'] ?? 'application/octet-stream'),
      'Cache-Control': 'public, max-age=31536000, immutable', // the name is a random id: a changed picture gets a new name
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch (error: any) {
    return new NextResponse('Not found', { status: error.response?.status === 404 ? 404 : 502 });
  }
}
