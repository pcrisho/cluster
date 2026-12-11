"use client"

import { useEffect, useInsertionEffect, useRef, useState } from "react"
import { io, type Socket } from "socket.io-client"

import type {
  Author,
  Liker,
  PostCommentReaction,
} from "@/lib/connect-api"
import { reconnectWhileSignedIn, socketAuth } from "@/lib/socket-auth"

const SOCKET_URL = process.env.NEXT_PUBLIC_WS_URL || "http://localhost:3001"

export interface RealtimePostCommentEvent {
  id: string
  postId: string
  parentId: string | null
  body: string
  authorId: string
  author: Author
  editedAt: string | null
  createdAt: string
  updatedAt: string
  reactions: PostCommentReaction[]
}

export interface CommentCreatedEvent {
  postId: string
  commentId: string
  authorId: string
  commentsCount: number
  comment: RealtimePostCommentEvent
}

export interface CommentUpdatedEvent {
  postId: string
  commentId: string
  parentId: string | null
  body: string
  editedAt: string
}

export interface CommentDeletedEvent {
  postId: string
  commentId: string
  parentId: string | null
  commentsCount: number
}

export interface CommentReactedEvent {
  postId: string
  commentId: string
  parentId: string | null
  reactions: PostCommentReaction[]
}

export interface PostUpdatedEvent {
  postId: string
  commentsEnabled: boolean
}

interface FeedSocketOptions {
  onPostCreated?: (data: {
    postId: string
    title: string
    authorId: string
    authorName: string
  }) => void
  onPostUpdated?: (data: PostUpdatedEvent) => void
  onPostLiked?: (data: {
    postId: string
    userId: string
    liked: boolean
    likesCount: number
    recentLikers: Liker[]
  }) => void
  onCommentCreated?: (data: CommentCreatedEvent) => void
  onCommentUpdated?: (data: CommentUpdatedEvent) => void
  onCommentDeleted?: (data: CommentDeletedEvent) => void
  onCommentReacted?: (data: CommentReactedEvent) => void
}

export function useFeedSocket(options: FeedSocketOptions) {
  const [isConnected, setIsConnected] = useState(false)
  const socketRef = useRef<Socket | null>(null)
  const optionsRef = useRef(options)
  // Written in an insertion effect, not during render (react-hooks/refs).
  useInsertionEffect(() => {
    optionsRef.current = options
  }, [options])

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      // A function so every (re)connection sends a fresh access token.
      auth: socketAuth,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity,
    })

    reconnectWhileSignedIn(socket)
    socketRef.current = socket

    socket.on("connect", () => {
      setIsConnected(true)
    })

    socket.on("disconnect", () => {
      setIsConnected(false)
    })

    socket.on(
      "connect:post:created",
      (data: {
        postId: string
        title: string
        authorId: string
        authorName: string
      }) => {
        optionsRef.current.onPostCreated?.(data)
      }
    )

    socket.on("connect:post:updated", (data: PostUpdatedEvent) => {
      optionsRef.current.onPostUpdated?.(data)
    })

    socket.on(
      "connect:post:liked",
      (data: {
        postId: string
        userId: string
        liked: boolean
        likesCount: number
        recentLikers: Liker[]
      }) => {
        optionsRef.current.onPostLiked?.(data)
      }
    )

    socket.on("connect:comment:created", (data: CommentCreatedEvent) => {
      optionsRef.current.onCommentCreated?.(data)
    })

    socket.on("connect:comment:updated", (data: CommentUpdatedEvent) => {
      optionsRef.current.onCommentUpdated?.(data)
    })

    socket.on("connect:comment:deleted", (data: CommentDeletedEvent) => {
      optionsRef.current.onCommentDeleted?.(data)
    })

    socket.on("connect:comment:reacted", (data: CommentReactedEvent) => {
      optionsRef.current.onCommentReacted?.(data)
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  return { isConnected }
}
