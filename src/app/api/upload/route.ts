import { NextRequest, NextResponse } from 'next/server';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { uploadImageBuffer } from '@/lib/cloudinary';
import { detectImageMime } from '@/lib/image-bytes';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

// Uploads happen during rider/partner signup, before an account exists, so
// the endpoint must stay reachable anonymously. Instead we harden it: only
// real images (magic bytes, not just the declared MIME type) and only known
// destination folders, on top of the existing rate limit.
const ALLOWED_FOLDERS = new Set([
  '247sparkle/onboarding',
  '247sparkle/riders',
  '247sparkle/partners',
  '247sparkle/partners/nin',
  '247sparkle/customers',
]);

export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'upload', RATE_LIMIT_POLICIES.upload);
  if (limited) return limited;

  try {
    // Multipart framing adds a small overhead to the file payload. The host
    // should also enforce an ingress limit for requests without Content-Length.
    const length = Number(request.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_FILE_SIZE_BYTES + 64 * 1024) {
      return NextResponse.json({ error: 'Upload request is too large.' }, { status: 413 });
    }
    const formData = await request.formData();
    const file = formData.get('file');
    const folder = (formData.get('folder') as string) || '247sparkle/onboarding';

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
    }

    if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      return NextResponse.json(
        {
          error: 'Invalid file format. Only JPEG, PNG, and WebP images are supported.',
        },
        { status: 400 }
      );
    }

    if (!ALLOWED_FOLDERS.has(folder)) {
      return NextResponse.json({ error: 'Invalid upload folder' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          error: 'Image file is too large. Maximum allowed size is 5MB.',
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // The declared MIME type is client-controlled; verify the actual content
    // so random binaries can't be stored in the image bucket.
    const detectedMime = detectImageMime(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'File content is not a valid JPEG, PNG, or WebP image.' },
        { status: 400 }
      );
    }

    const result = await uploadImageBuffer(buffer, {
      folder,
      width: 400,
      height: 400,
      crop: 'fill',
      gravity: 'face',
      // The bytes decide this, not the request.
      contentType: detectedMime,
    });

    return NextResponse.json({
      success: true,
      url: result.url,
      publicId: result.publicId,
      simulated: result.simulated ?? false,
    });
  } catch (error: any) {
    console.error('Photo upload error:', error);
    return NextResponse.json({ error: error.message || 'Failed to upload photo' }, { status: 500 });
  }
}
