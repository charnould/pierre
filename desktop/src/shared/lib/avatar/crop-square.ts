export const AVATAR_CROP_OUTPUT = 512
export const AVATAR_ZOOM_MIN = 1
export const AVATAR_ZOOM_MAX = 3

export function coverScale(imageWidth: number, imageHeight: number, viewport: number): number {
  return imageWidth <= 0 || imageHeight <= 0 || viewport <= 0
    ? 1
    : Math.max(viewport / imageWidth, viewport / imageHeight)
}

function cropLayout(imageWidth: number, imageHeight: number, zoom: number, viewport: number) {
  const z = Math.min(AVATAR_ZOOM_MAX, Math.max(AVATAR_ZOOM_MIN, zoom))
  const scale = coverScale(imageWidth, imageHeight, viewport) * z
  return { scale, size: Math.min(imageWidth, imageHeight, viewport / scale) }
}

export function cropSourceRect(
  imageWidth: number,
  imageHeight: number,
  zoom: number,
  panX: number,
  panY: number,
  viewport: number
): { sx: number; sy: number; size: number } {
  const { scale, size } = cropLayout(imageWidth, imageHeight, zoom, viewport)
  function clampAxis(dim: number, pan: number) {
    return Math.min(Math.max(0, dim - size), Math.max(0, dim / 2 - pan / scale - size / 2))
  }
  return {
    sx: clampAxis(imageWidth, panX),
    sy: clampAxis(imageHeight, panY),
    size
  }
}

export function clampPan(
  imageWidth: number,
  imageHeight: number,
  zoom: number,
  panX: number,
  panY: number,
  viewport: number
): { panX: number; panY: number } {
  const { scale, size } = cropLayout(imageWidth, imageHeight, zoom, viewport)
  function clampAxis(dim: number, pan: number) {
    const max = ((dim - size) / 2) * scale
    return Math.min(max, Math.max(-max, pan)) || 0
  }
  return {
    panX: clampAxis(imageWidth, panX),
    panY: clampAxis(imageHeight, panY)
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
}

export async function cropImageToWebpBlob(
  image: CanvasImageSource & {
    naturalWidth?: number
    naturalHeight?: number
    width: number
    height: number
  },
  zoom: number,
  panX: number,
  panY: number,
  viewport: number
): Promise<Blob> {
  const { sx, sy, size } = cropSourceRect(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    zoom,
    panX,
    panY,
    viewport
  )
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_CROP_OUTPUT
  canvas.height = AVATAR_CROP_OUTPUT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(image, sx, sy, size, size, 0, 0, AVATAR_CROP_OUTPUT, AVATAR_CROP_OUTPUT)
  const webp = await canvasToBlob(canvas, 'image/webp')
  if (webp && webp.size > 0) return webp
  const jpeg = await canvasToBlob(canvas, 'image/jpeg')
  if (jpeg && jpeg.size > 0) return jpeg
  throw new Error('encode')
}
