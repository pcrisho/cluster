export const EDITOR_TONES = [
  "neutral",
  "info",
  "success",
  "warning",
  "danger",
] as const;

export type EditorTone = (typeof EDITOR_TONES)[number];

export function isEditorTone(value: unknown): value is EditorTone {
  return (
    typeof value === "string" &&
    (EDITOR_TONES as readonly string[]).includes(value)
  );
}
