"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

const SlotContext = createContext<{
  slot: HTMLElement | null
  setSlot: (el: HTMLElement | null) => void
}>({ slot: null, setSlot: () => {} })

export function HeaderActionsProvider({ children }: { children: ReactNode }) {
  // State, not a ref: a screen can mount before the header, and the portal must catch up.
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <SlotContext.Provider value={{ slot, setSlot }}>
      {children}
    </SlotContext.Provider>
  )
}

/** Where the header shows what a screen puts in `HeaderActions`; empty renders nothing. */
export function HeaderActionsSlot(props: React.ComponentProps<"div">) {
  const { setSlot } = useContext(SlotContext)
  return <div ref={setSlot} {...props} />
}

/** Renders its children in the app header's right side. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const { slot } = useContext(SlotContext)
  return slot ? createPortal(children, slot) : null
}
