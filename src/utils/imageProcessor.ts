import { GameEditionId } from '../game/types';
import { sanitizePlainText } from './assetPaths';

export type ImageUploadRole = 'portrait' | 'tree' | 'logo';

export const MAX_PORTRAIT_DIMENSION = 900;
export const MAX_TREE_DIMENSION = 1200;
export const MAX_LOGO_DIMENSION = 400;
export const DEFAULT_MAX_IMAGE_DIMENSION = MAX_PORTRAIT_DIMENSION;
export const DEFAULT_JPEG_QUALITY = 0.82;
export const TARGET_MAX_IMAGE_BYTES = 450 * 1024;

export interface ProcessedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
  exifStripped: boolean;
}

export function getMaxDimensionForRole(role: ImageUploadRole): number {
  if (role === 'tree') return MAX_TREE_DIMENSION;
  if (role === 'logo') return MAX_LOGO_DIMENSION;
  return MAX_PORTRAIT_DIMENSION;
}

/**
 * Computes proportional target dimensions bounded by maxDimension without ever
 * upscaling images that are already smaller.
 */
export function calculateProportionalDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(safeW, safeH);
  const scale = Math.min(1, maxDimension / longest);
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function slugifyFilenameSegment(raw: string, fallback: string): string {
  const cleaned = sanitizePlainText(raw)
    .toLowerCase()
    .replace(/&/g, '-and-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return cleaned || fallback;
}

export function formatShortTimestamp(timestampMs: number = Date.now()): string {
  const seconds = Math.max(1, Math.floor(timestampMs / 1000));
  return seconds.toString(36).toLowerCase();
}

/**
 * Generates strict URL-safe asset filenames with zero spaces or special chars:
 *   publishedPath: uploads/{r1|r2}-{teacher-slug}-{portrait|tree}-{shortTimestamp}.jpg
 *   repoPath:      public/uploads/{r1|r2}-{teacher-slug}-{portrait|tree}-{shortTimestamp}.jpg
 */
export function buildSafeUploadAssetPaths(params: {
  edition: GameEditionId | '';
  teacherNameOrSlug: string;
  kind: 'portrait' | 'tree' | 'logo';
  shortTimestamp: string;
  ext?: string;
  uniqueSuffix?: string;
}): { publishedPath: string; repoPath: string; filename: string } {
  const editionPrefix =
    params.edition === 'round1' ? 'r1' : params.edition === 'round2' ? 'r2' : '';
  const teacherSlug = slugifyFilenameSegment(
    params.teacherNameOrSlug,
    params.kind === 'logo' ? 'ceroc-logo' : 'teacher',
  );
  const cleanStamp =
    params.shortTimestamp
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'v1';
  const cleanSuffix = params.uniqueSuffix
    ? `-${params.uniqueSuffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`
    : '';
  const safeExt = (params.ext || 'jpg')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'jpg';

  const parts = [
    ...(editionPrefix ? [editionPrefix] : []),
    teacherSlug,
    params.kind,
    `${cleanStamp}${cleanSuffix}`,
  ];
  const filename = `${parts.join('-')}.${safeExt}`;
  const publishedPath = `uploads/${filename}`;
  return {
    filename,
    publishedPath,
    repoPath: `public/${publishedPath}`,
  };
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) return 0;
  const base64 = dataUrl.slice(commaIndex + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function drawSourceToCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  outputType: 'image/jpeg' | 'image/png',
  quality: number,
): { dataUrl: string; width: number; height: number } {
  const { width, height } = calculateProportionalDimensions(
    srcWidth,
    srcHeight,
    maxDimension,
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image processing canvas.');
  }

  if (outputType === 'image/jpeg') {
    // Flatten any transparent PNG/WebP edge pixels cleanly onto dark charcoal so EXIF-stripped JPEG never turns black-haloed
    ctx.fillStyle = '#120E10';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.drawImage(source, 0, 0, width, height);
  const dataUrl = canvas.toDataURL(outputType, quality);

  // Explicitly release canvas backing memory
  canvas.width = 1;
  canvas.height = 1;

  return { dataUrl, width, height };
}

function loadFileViaImageElement(
  file: File,
): Promise<{ source: HTMLImageElement; width: number; height: number; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unsupported or unreadable image file (${file.name}).`));
    };
    img.src = objectUrl;
  });
}

async function decodeImageForCanvas(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement object URL if createImageBitmap options are unsupported
    }
  }
  return loadFileViaImageElement(file);
}

/**
 * Strips 100% of EXIF & GPS location metadata by redrawing the decoded pixels
 * onto an offscreen HTML5 Canvas, scales proportionally (<=900px portraits,
 * <=1200px trees, never upscaling), and encodes as optimized JPEG (quality 0.82).
 */
export async function processImageFile(
  file: File,
  options: {
    role?: ImageUploadRole;
    maxDimension?: number;
    quality?: number;
    maxBytes?: number;
    preserveTransparency?: boolean;
  } = {},
): Promise<ProcessedImageResult> {
  const role: ImageUploadRole =
    options.role ?? (options.preserveTransparency ? 'logo' : 'portrait');
  const maxDimension = options.maxDimension ?? getMaxDimensionForRole(role);
  const quality = options.quality ?? DEFAULT_JPEG_QUALITY;
  const maxBytes = options.maxBytes ?? TARGET_MAX_IMAGE_BYTES;
  const preserveTransparency = Boolean(options.preserveTransparency || role === 'logo');
  const outputType: 'image/jpeg' | 'image/png' = preserveTransparency
    ? 'image/png'
    : 'image/jpeg';

  const decoded = await decodeImageForCanvas(file);
  try {
    let rendered = drawSourceToCanvas(
      decoded.source,
      decoded.width,
      decoded.height,
      maxDimension,
      outputType,
      quality,
    );

    if (!preserveTransparency && maxBytes > 0) {
      const stepQualities = [0.76, 0.68];
      for (const q of stepQualities) {
        if (estimateDataUrlBytes(rendered.dataUrl) <= maxBytes) break;
        rendered = drawSourceToCanvas(
          decoded.source,
          decoded.width,
          decoded.height,
          maxDimension,
          'image/jpeg',
          q,
        );
      }
    }

    return {
      dataUrl: rendered.dataUrl,
      width: rendered.width,
      height: rendered.height,
      bytes: estimateDataUrlBytes(rendered.dataUrl),
      exifStripped: true,
    };
  } finally {
    decoded.cleanup();
  }
}
