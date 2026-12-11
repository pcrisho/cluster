import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model"

/** Ids of the whiteboards a document embeds. */
export function whiteboardIdsIn(doc: ProseMirrorNode): Set<string> {
  const ids = new Set<string>()
  doc.descendants((node) => {
    if (node.type.name === "whiteboard" && node.attrs.whiteboardId)
      ids.add(node.attrs.whiteboardId as string)
  })
  return ids
}

/**
 * A board belongs to one page: pasting another page's block here would make the API refuse the
 * page (and close this person's session), so those blocks are left out of what is pasted. Boards
 * this editor has shown (cut and paste, drag to move) are kept.
 */
export function stripForeignWhiteboards(
  fragment: Fragment,
  known: ReadonlySet<string>
): Fragment {
  const kept: ProseMirrorNode[] = []
  fragment.forEach((node) => {
    if (
      node.type.name === "whiteboard" &&
      !known.has(node.attrs.whiteboardId as string)
    )
      return
    kept.push(
      node.isLeaf
        ? node
        : node.copy(stripForeignWhiteboards(node.content, known))
    )
  })
  return Fragment.fromArray(kept)
}
