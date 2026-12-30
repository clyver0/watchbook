const MAX_RAW_ICON_BYTES = 10 * 1024 * 1024; // 10 MB raw upload cap
const TARGET_ICON_SIZE = 128;
const MAX_DATA_URL_LENGTH = 140_000;

export class IconUploadError extends Error {
  readonly code: 'INVALID_TYPE' | 'TOO_LARGE' | 'PROCESS_FAILED';

  constructor(
    code: 'INVALID_TYPE' | 'TOO_LARGE' | 'PROCESS_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'IconUploadError';
    this.code = code;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new IconUploadError('PROCESS_FAILED', 'Failed to read image'));
      }
    };
    reader.onerror = () => {
      reject(new IconUploadError('PROCESS_FAILED', 'Failed to read image'));
    };
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new IconUploadError('PROCESS_FAILED', 'Invalid image file'));
    img.src = src;
  });
}

/**
 * Validates, center-crops, and compresses a user-selected image file into a
 * lightweight square data URL (128x128 WebP/JPEG) suitable for storing as a list icon.
 */
export async function processListIconFile(file: File): Promise<string> {
  if (!file.type || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    throw new IconUploadError(
      'INVALID_TYPE',
      'Please choose a PNG, JPG, WebP, or GIF image.',
    );
  }

  if (file.size > MAX_RAW_ICON_BYTES) {
    throw new IconUploadError(
      'TOO_LARGE',
      'Image is too large (maximum 10 MB).',
    );
  }

  const rawDataUrl = await readFileAsDataUrl(file);

  // If canvas is available (browser), center-crop and resize to 128x128
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = await loadImage(rawDataUrl);
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (side > 0) {
          const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
          const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);
          canvas.width = TARGET_ICON_SIZE;
          canvas.height = TARGET_ICON_SIZE;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(
            img,
            sx,
            sy,
            side,
            side,
            0,
            0,
            TARGET_ICON_SIZE,
            TARGET_ICON_SIZE,
          );

          const webp = canvas.toDataURL('image/webp', 0.82);
          if (
            webp.startsWith('data:image/webp;base64,') &&
            webp.length <= MAX_DATA_URL_LENGTH
          ) {
            return webp;
          }

          const jpeg = canvas.toDataURL('image/jpeg', 0.82);
          if (
            jpeg.startsWith('data:image/jpeg;base64,') &&
            jpeg.length <= MAX_DATA_URL_LENGTH
          ) {
            return jpeg;
          }
        }
      }
    } catch {
      // Fall through to rawDataUrl check (e.g., jsdom or unsupported canvas)
    }
  }

  if (
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
      rawDataUrl,
    ) &&
    rawDataUrl.length <= MAX_DATA_URL_LENGTH
  ) {
    return rawDataUrl;
  }

  throw new IconUploadError(
    'TOO_LARGE',
    'Could not compress image to fit the icon size limit.',
  );
}
