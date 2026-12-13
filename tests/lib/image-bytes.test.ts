import { describe, expect, it } from 'vitest';
import { decodeImageBase64, detectImageMime, stripDataUriPrefix } from '@/lib/image-bytes';

const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAg';
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const WEBP = 'UklGRhIAAABXRUJQVlA4TAYAAAAA';

describe('identifying the image a credential actually is', () => {
  it.each([
    ['jpeg', JPEG, 'image/jpeg'],
    ['png', PNG, 'image/png'],
    ['webp', WEBP, 'image/webp'],
  ])('reads %s from the bytes', (_label, b64, expected) => {
    expect(detectImageMime(Buffer.from(b64, 'base64'))).toBe(expected);
  });

  it('is not fooled by a data: prefix that lies about the type', () => {
    // Declared jpeg, contains png. The bytes win.
    const decoded = decodeImageBase64(`data:image/jpeg;base64,${PNG}`);
    expect(decoded?.mime).toBe('image/png');
  });

  it('is not fooled by a bare base64 string with no prefix', () => {
    expect(decodeImageBase64(JPEG)?.mime).toBe('image/jpeg');
  });

  it.each([
    ['plain text', Buffer.from('this is not an image at all, just words').toString('base64')],
    ['a pdf', 'JVBERi0xLjQKJcOkw7zDtsOfCjIgMCBvYmoK'],
    ['an empty string', ''],
    ['a truncated header', 'iVBORw0KGg=='],
  ])('refuses %s', (_label, value) => {
    expect(decodeImageBase64(value)).toBeNull();
  });

  it('strips a prefix without a prefix to strip', () => {
    expect(stripDataUriPrefix(JPEG)).toBe(JPEG);
    expect(stripDataUriPrefix(`data:image/png;base64,${PNG}`)).toBe(PNG);
  });
});
