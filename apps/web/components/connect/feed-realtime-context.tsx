"use client"

import { createContext, useContext, useMemo, useRef } from "react"

import type {
  CommentCreatedEvent,
  CommentDeletedEvent,
  CommentReactedEvent,
  CommentUpdatedEvent,
  PostUpdatedEvent,
} from "@/hooks/use-feed-socket"

export type FeedCommentRealtimeEvent =
  | { type: "created"; data: CommentCreatedEvent }
  | { type: "updated"; data: CommentUpdatedEvent }
  | { type: "deleted"; data: CommentDeletedEvent }
  | { type: "reacted"; data: CommentReactedEvent }
  | { type: "postUpdated"; data: PostUpdatedEvent }

type Listener = (event: FeedCommentRealtimeEvent) => void

interface FeedRealtimeBus {
  subscribe: (postId: string, listener: Listener) => () => void
  dispatch: (event: FeedCommentRealtimeEvent) => void
}

const FeedRealtimeContext = createContext<FeedRealtimeBus | null>(null)

/**
 * Distributes events from the single `FeedPage` Socket.io connection to any mounted
 * `PostComments` instance (inline card or detail dialog) without opening extra sockets.
 */
export function FeedRealtimeProvider({
  children,
  bus,
}: {
  children: React.ReactNode
  bus: FeedRealtimeBus
}) {
  return (
    <FeedRealtimeContext.Provider value={bus}>
      {children}
    </FeedRealtimeContext.Provider>
  )
}

export function useCreateFeedRealtimeBus(): FeedRealtimeBus {
  const listenersRef = useRef<Map<string, Set<Listener>>>(new Map())

  return useMemo(
    () => ({
      subscribe: (postId: string, listener: Listener) => {
        const map = listenersRef.current
        let set = map.get(postId)
        if (!set) {
          set = new Set()
          map.set(postId, set)
        }
        set.add(listener)
        return () => {
          const current = map.get(postId)
          if (!current) return
          current.delete(listener)
          if (current.size === 0) map.delete(postId)
        }
      },
      dispatch: (event: FeedCommentRealtimeEvent) => {
        const set = listenersRef.current.get(event.data.postId)
        if (!set) return
        for (const listener of set) {
          listener(event)
        }
      },
    }),
    []
  )
}

export function useFeedRealtimeBus(): FeedRealtimeBus | null {
  return useContext(FeedRealtimeContext)
}
