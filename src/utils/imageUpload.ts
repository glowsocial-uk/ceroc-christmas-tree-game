import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_IMAGE_DIMENSION,
  estimateDataUrlBytes,
  processImageFile,
  TARGET_MAX_IMAGE_BYTES,
  type ImageUploadRole,
} from './imageProcessor';

export {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_IMAGE_DIMENSION,
  estimateDataUrlBytes,
  TARGET_MAX_IMAGE_BYTES,
};

export async function readImageFileAsDataUrl(
  file: File,
  options: {
    role?: ImageUploadRole;
    maxDimension?: number;
    quality?: number;
    maxBytes?: number;
    preserveTransparency?: boolean;
  } = {},
): Promise<string> {
  const result = await processImageFile(file, options);
  return result.dataUrl;
}
