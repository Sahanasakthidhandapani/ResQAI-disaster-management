export const ALLOWED_SERVER_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/tiff',
]);

export const MAX_UPLOAD_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

export function sanitizeServerFilename(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() || 'upload';
  const cleaned = baseName
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 96);
  return cleaned || 'disaster_image';
}

/**
 * Verifies file magic bytes match the declared MIME type to guard against spoofed uploads.
 */
export function verifyImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;

  switch (mimeType) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case 'image/webp':
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'image/tiff': {
      const littleEndian = buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a;
      const bigEndian = buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[3] === 0x2a;
      return littleEndian || bigEndian;
    }
    default:
      return false;
  }
}

export function validateUploadedImageBuffer(
  buffer: Buffer,
  mimeType: string,
  originalName: string
): { valid: boolean; sanitizedFilename: string; error?: string } {
  const sanitizedFilename = sanitizeServerFilename(originalName);

  if (!ALLOWED_SERVER_IMAGE_MIMES.has(mimeType)) {
    return {
      valid: false,
      sanitizedFilename,
      error: `Unsupported image MIME type "${mimeType}". Allowed: JPEG, PNG, WebP, TIFF.`,
    };
  }

  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_IMAGE_BYTES) {
    return {
      valid: false,
      sanitizedFilename,
      error: 'Image size must be between 1 byte and 15 MB.',
    };
  }

  if (!verifyImageMagicBytes(buffer, mimeType)) {
    return {
      valid: false,
      sanitizedFilename,
      error: 'File content signature does not match declared image MIME type.',
    };
  }

  return { valid: true, sanitizedFilename };
}
