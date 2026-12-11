// sharp is CommonJS (`export =`); the build has no esModuleInterop, so only this form works in both the build and Jest.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import sharp = require("sharp");
import { orgKeyPrefix, publicApiUrl } from "../storage/file-url";
import type { StorageService } from "../storage/storage.service";

/**
 * The organization's logo for public pages (docs/specs/grow/public-courses E11). `public/` is not a
 * segment of FileAccessRegistry, so `/files` never serves it; only `GET /public/organizations/:id/logo` does.
 */
export function publicLogoKey(orgId: string): string {
  return `${orgKeyPrefix(orgId)}public/logo.png`;
}

export function publicLogoUrl(orgId: string): string {
  return `${publicApiUrl()}/public/organizations/${orgId}/logo`;
}

export async function readObject(
  storage: StorageService,
  key: string,
): Promise<Buffer> {
  const { stream } = await storage.getFileStream(key);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

/** Writes the public copy of `logoKey` re-encoded to PNG (drops EXIF, GPS and any non-image payload), or deletes it when there is no logo. */
export async function syncPublicLogo(
  storage: StorageService,
  orgId: string,
  logoKey: string | null,
): Promise<void> {
  if (!logoKey) return storage.deleteFile(publicLogoKey(orgId));
  // rotate() applies the EXIF orientation before the metadata goes.
  const png = await sharp(await readObject(storage, logoKey))
    .rotate()
    // A header logo never needs more; keeps a 20 MB upload from becoming a huge public PNG.
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  await storage.putObject(publicLogoKey(orgId), {
    buffer: png,
    size: png.length,
    mimetype: "image/png",
  } as Express.Multer.File);
}
