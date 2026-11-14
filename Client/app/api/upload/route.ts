import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';

export const dynamic = 'force-dynamic';

const MAX = 10 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];

/** Whether this store offers file uploads at all (the API is the source of truth; see DISABLE_UPLOADS). */
export async function GET() {
  try {
    const r = await axios.get(`${process.env.BACKEND_URL}/api/upload-settings`, { headers: { 'x-api-secret': process.env.API_SECRET ?? '' }, timeout: 5000 });
    return NextResponse.json({ enabled: r.data.enabled !== false }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ enabled: true }, { headers: { 'Cache-Control': 'no-store' } }); // if unsure, show the button: the API still enforces the setting
  }
}

/**
 * Browser -> here -> API. The browser never talks to the API directly (it has no API secret); this adds the secret and the
 * signed-in user's session, and the API checks who they are and what the file really is.
 * POST /api/upload?as=seller|admin|customer with the image bytes as the body.
 */
export async function POST(req: NextRequest) {
  const as = req.nextUrl.searchParams.get('as');
  // customer = a picture attached to a message to a seller; applicant = a file attached to a seller application.
  const path = as === 'seller' ? 'seller/uploads/image' : as === 'customer' ? 'messages/upload' : as === 'applicant' ? 'seller/apply/upload' : as === 'applicant-doc' ? 'seller/apply/upload-document' : 'admin/uploads/image';
  const token = req.cookies.get('sessionhold')?.value;
  if (!token) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const type = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!TYPES.includes(type)) return NextResponse.json({ error: 'Choose a JPEG, PNG, GIF or WebP image.' }, { status: 415 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return NextResponse.json({ error: 'Images can be at most 5 MB.' }, { status: 413 });
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length === 0) return NextResponse.json({ error: 'That file is empty.' }, { status: 400 });
  if (body.length > MAX) return NextResponse.json({ error: 'Images can be at most 5 MB.' }, { status: 413 });
  try {
    const r = await axios.post(`${process.env.BACKEND_URL}/api/${path}`, body, {
      headers: { 'x-api-secret': process.env.API_SECRET ?? '', 'x-user-token': token, 'Content-Type': type },
      maxBodyLength: MAX + 1024,
    });
    return NextResponse.json(r.data, { status: r.status });
  } catch (error: any) {
    if (error.response) return NextResponse.json({ error: error.response.data?.error ?? 'Upload failed.' }, { status: error.response.status });
    return NextResponse.json({ error: 'The upload service is unavailable. Please try again.' }, { status: 502 });
  }
}
