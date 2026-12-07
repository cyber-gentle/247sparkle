import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { readPrivateIdentity } from '@/lib/private-identity';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    const partner = await prisma.partner.findUnique({
      where: { id },
      select: { ninPhotoUrl: true },
    });
    if (!partner?.ninPhotoUrl)
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    const response = await readPrivateIdentity(partner.ninPhotoUrl);
    if (!response?.ok) return NextResponse.json({ error: 'Document unavailable' }, { status: 404 });
    const body = new Uint8Array(await response.arrayBuffer());
    return new NextResponse(body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="identity-document"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    console.error('Identity document retrieval failed:', error);
    return NextResponse.json({ error: 'Document unavailable' }, { status: 503 });
  }
}
