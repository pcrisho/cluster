import { BadRequestException } from "@nestjs/common";
import {
  assertValidDoc,
  collectVideoKeys,
  DOCUMENT_MAX_BYTES,
  InvalidDocError,
} from "@cluster/editor-schema";
import { embedUrl } from "./link-hosts";

export interface LessonFile {
  key: string;
  name: string;
  size: number;
}

/** A lesson is rich text, an uploaded video (with optional text under it), an embedded video link or a list of files. */
export type LessonContent =
  | { kind: "text"; doc: unknown }
  | { kind: "video"; video: LessonFile; doc?: unknown }
  | { kind: "link"; url: string }
  | { kind: "files"; files: LessonFile[] };

/** The storage key of a lesson's uploaded video, if it has one. */
export function videoKeyOf(content: unknown): string | null {
  const value = content as Partial<Extract<LessonContent, { kind: "video" }>>;
  return value?.kind === "video" && typeof value.video?.key === "string"
    ? value.video.key
    : null;
}

/** Storage keys of every uploaded file or video held by a lesson's content, the videos in its text included. */
export function lessonFileKeysOf(content: unknown): string[] {
  const value = content as {
    kind?: unknown;
    doc?: unknown;
    files?: { key?: unknown }[];
  } | null;
  const keys: string[] = [];
  const video = videoKeyOf(content);
  if (video) keys.push(video);
  if (value?.kind === "files" && Array.isArray(value.files))
    for (const file of value.files)
      if (typeof file?.key === "string") keys.push(file.key);
  if (value?.kind === "text" || value?.kind === "video")
    keys.push(...collectVideoKeys(value.doc));
  return [...new Set(keys)];
}

/** Storage keys that belonged to `before` and are no longer referenced in `after`. */
export function removedFileKeys(before: unknown, after: unknown): string[] {
  const kept = new Set(lessonFileKeysOf(after));
  return lessonFileKeysOf(before).filter((key) => !kept.has(key));
}

export const EMPTY_LESSON: LessonContent = {
  kind: "text",
  doc: { type: "doc", content: [{ type: "paragraph" }] },
};

const MAX_FILES = 20;
/** Video blocks in one lesson's text (D4, owner, 2026-12-10). */
const MAX_TEXT_VIDEOS = 5;
const MAX_URL = 2000;
const MAX_NAME = 255;

/** Where a course's uploaded files live; draft deletion removes the whole prefix. */
export function courseFilePrefix(orgId: string, courseId: string): string {
  return `organizations/${orgId}/grow/${courseId}/`;
}

/** A lesson's rich text: the shared schema, keys of this organization, videos of this course only. */
function assertLessonDoc(
  doc: unknown,
  scope: { orgId: string; courseId: string },
): void {
  try {
    assertValidDoc(doc, {
      orgId: scope.orgId,
      videos: {
        prefix: courseFilePrefix(scope.orgId, scope.courseId),
        max: MAX_TEXT_VIDEOS,
      },
    });
  } catch (error) {
    if (error instanceof InvalidDocError)
      throw new BadRequestException(`Lesson text: ${error.message}`);
    throw error;
  }
}

/**
 * Validates lesson content at the boundary and returns it without unknown fields. Throws 400.
 * A video lesson only keeps the video it already has (`current`): a video gets there by its upload.
 */
export function parseLessonContent(
  input: unknown,
  scope: { orgId: string; courseId: string; current?: unknown },
): LessonContent {
  const value = input as {
    kind?: unknown;
    doc?: unknown;
    url?: unknown;
    files?: unknown;
    video?: { key?: unknown };
  } | null;
  switch (value?.kind) {
    case "text":
      assertLessonDoc(value.doc, scope);
      return { kind: "text", doc: value.doc };
    case "video": {
      const current = scope.current as Extract<
        LessonContent,
        { kind: "video" }
      >;
      const key = videoKeyOf(current);
      if (!key || value.video?.key !== key)
        throw new BadRequestException(
          "Upload the video to the lesson; it cannot point at another file",
        );
      if (value.doc === undefined || value.doc === null)
        return { kind: "video", video: current.video };
      assertLessonDoc(value.doc, scope);
      return { kind: "video", video: current.video, doc: value.doc };
    }
    case "link": {
      if (
        typeof value.url !== "string" ||
        value.url.length > MAX_URL ||
        embedUrl(value.url) === null
      ) {
        throw new BadRequestException(
          "Use a https link to YouTube, Vimeo, Google Drive, OneDrive, SharePoint (Stream, Teams) or Loom",
        );
      }
      return { kind: "link", url: value.url };
    }
    case "files": {
      if (!Array.isArray(value.files) || value.files.length > MAX_FILES) {
        throw new BadRequestException(
          `A lesson holds at most ${MAX_FILES} files`,
        );
      }
      const prefix = courseFilePrefix(scope.orgId, scope.courseId);
      const files = value.files.map(
        (f: { key?: unknown; name?: unknown; size?: unknown }) => {
          const ok =
            typeof f?.key === "string" &&
            f.key.startsWith(prefix) &&
            /^[\w-]+\.[a-z0-9]+$/.test(f.key.slice(prefix.length)) &&
            typeof f.name === "string" &&
            f.name.trim().length > 0 &&
            f.name.length <= MAX_NAME &&
            Number.isInteger(f.size) &&
            (f.size as number) >= 0 &&
            (f.size as number) <= DOCUMENT_MAX_BYTES;
          if (!ok)
            throw new BadRequestException(
              "Each file must be one uploaded to this course, with a name and size",
            );
          return {
            key: f.key as string,
            name: (f.name as string).trim(),
            size: f.size as number,
          };
        },
      );
      if (new Set(files.map((f) => f.key)).size !== files.length) {
        throw new BadRequestException("A file appears twice in the lesson");
      }
      return { kind: "files", files };
    }
    default:
      throw new BadRequestException(
        'Lesson content kind must be "text", "video", "link" or "files"',
      );
  }
}
