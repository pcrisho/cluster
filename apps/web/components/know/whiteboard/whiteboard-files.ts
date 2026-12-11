/** Images that can go on a whiteboard: raster only, as the API accepts (whiteboards.service.ts). */
export const WHITEBOARD_IMAGE_TYPES: readonly string[] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]
export const WHITEBOARD_IMAGE_MAX_BYTES = 10 * 1024 * 1024
