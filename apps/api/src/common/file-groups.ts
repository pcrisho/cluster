import type { InstanceSettings } from "@prisma/client";
import type { FileGroup } from "@cluster/editor-schema";

/** The code file groups the instance accepts in KNOW (docs/specs/know/code-files). */
export function enabledFileGroups(
  settings: Pick<
    InstanceSettings,
    "knowCodeFilesAllowed" | "knowScriptFilesAllowed"
  >,
): FileGroup[] {
  const groups: FileGroup[] = [];
  if (settings.knowCodeFilesAllowed) groups.push("code");
  if (settings.knowScriptFilesAllowed) groups.push("scripts");
  return groups;
}
