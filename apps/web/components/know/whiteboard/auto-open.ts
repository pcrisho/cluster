/** Boards just created from the `/` menu: their block opens the editor once it mounts. */
const pending = new Set<string>()

export const markAutoOpen = (id: string) => void pending.add(id)

export const consumeAutoOpen = (id: string) => pending.delete(id)
