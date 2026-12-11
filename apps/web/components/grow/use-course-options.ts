"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"

import { getErrorMessage } from "@/lib/api"
import { growApi, type ManagedCourse } from "@/lib/grow-api"

export type CourseOption = Pick<ManagedCourse, "id" | "title" | "status">

/** Every course of the organization, for course managers' pickers (prerequisites, path courses). */
export function useCourseOptions(): CourseOption[] | null {
  const [courses, setCourses] = useState<CourseOption[] | null>(null)

  useEffect(() => {
    let alive = true
    const load = async () => {
      const all: CourseOption[] = []
      // The list pages by 50 at most.
      for (let page = 1; ; page++) {
        const { items, total } = await growApi.listManaged({
          page,
          pageSize: 50,
          sort: "title",
          order: "asc",
        })
        all.push(
          ...items.map(({ id, title, status }) => ({ id, title, status }))
        )
        if (items.length === 0 || all.length >= total) break
      }
      if (alive) setCourses(all)
    }
    load().catch((err) => toast.error(getErrorMessage(err)))
    return () => {
      alive = false
    }
  }, [])

  return courses
}
