/**
 * What is actually inside a base64 image payload.
 *
 * Credentials like the NIMC portrait arrive as bare base64 with no media type.
 * Callers used to assume JPEG and stamp `data:image/jpeg;base64,…` on it. That
 * happens to render — browsers sniff the bytes — but anything that trusts the
 * declared type does not, and a wrong media type on an upload is the kind of
 * thing that works in dev and fails on a provider.
 */

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

/** Strips a `data:image/...;base64,` prefix if present. */
export function stripDataUriPrefix(value: string): string {
  return value.replace(/^data:image\/[a-z+.-]+;base64,/i, '').trim();
}

/**
 * Identify an image from its magic bytes. Returns null when the payload is not
 * a JPEG, PNG or WEBP.
 */
export function detectImageMime(buffer: Buffer): ImageMime | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  )
    return 'image/png';

  // WEBP: "RIFF" size(4) "WEBP"
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';

  return null;
}

export interface DecodedImage {
  buffer: Buffer;
  mime: ImageMime;
}

/**
 * Decode a base64 image (with or without a data: prefix) and report its real
 * type. Returns null when it is not an image we accept, rather than guessing.
 */
export function decodeImageBase64(value: string): DecodedImage | null {
  const bare = stripDataUriPrefix(value);
  if (!bare) return null;

  let buffer: Buffer;
  try {
    buffer = Buffer.from(bare, 'base64');
  } catch {
    return null;
  }
  if (buffer.length === 0) return null;

  const mime = detectImageMime(buffer);
  if (!mime) return null;

  return { buffer, mime };
}
