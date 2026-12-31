import { orgKeyPrefix, publicApiUrl } from "../storage/file-url";

/**
 * Folder of every version of a document. It does not name the page or space that owns the
 * document, so a move only changes the row. `documents/` is not a registered file segment:
 * versions are read only through the download route, which checks the owner.
 */
export function documentFolder(orgId: string, documentId: string): string {
  return `${orgKeyPrefix(orgId)}documents/${documentId}/`;
}

/**
 * Storage key of a document version: organizations/{orgId}/documents/{documentId}/{versionId}.{ext}.
 * Named by the version's id, not its number: two uploads at once must never write the same object.
 */
export function buildDocumentKey(
  orgId: string,
  documentId: string,
  versionId: string,
  extension: string,
): string {
  return `${documentFolder(orgId, documentId)}${versionId}.${extension}`;
}

/**
 * Where a version stored before v0.3.0 (inside its page's or space's folder) moves to, keeping
 * its extension; null when it already lives in the document's folder.
 */
export function relocatedDocumentKey(row: {
  organizationId: string;
  documentId: string;
  version: number;
  key: string;
}): string | null {
  if (row.key.startsWith(documentFolder(row.organizationId, row.documentId)))
    return null;
  const extension = row.key.slice(row.key.lastIndexOf(".") + 1);
  return `${documentFolder(row.organizationId, row.documentId)}v${row.version}.${extension}`;
}

/**
 * URL that streams the document version through the API
 * (the frontend always proxies through us — the bucket is not
 * exposed directly).
 */
export function buildDocumentDownloadUrl(
  documentId: string,
  versionId: string,
): string {
  return `${publicApiUrl()}/know/documents/${documentId}/versions/${versionId}/download`;
}
