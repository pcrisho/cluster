"use client"

import { useParams } from "next/navigation"

import { PathDetailView } from "@/components/grow/paths/path-detail"

export default function PathPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <div className="mx-auto w-full max-w-5xl p-6">
      <PathDetailView key={id} pathId={id} />
    </div>
  )
}
