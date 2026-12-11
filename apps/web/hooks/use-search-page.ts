"use client"

import { useEffect, useState } from "react"

import { getErrorMessage } from "@/lib/api"
import type { SearchPage } from "@/lib/admin-api"
import { useDebounce } from "@/hooks/use-debounce"

/** A server-searched, server-paged list (`?q=&page=`): the query resets the page and late answers are dropped. */
export function useSearchPage<T>(
  fetchPage: (q: string, page: number) => Promise<SearchPage<T>>
) {
  const [query, setQueryState] = useState("")
  const q = useDebounce(query, 300)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<SearchPage<T> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    Promise.resolve().then(async () => {
      if (!active) return
      setLoading(true)
      try {
        const next = await fetchPage(q, page)
        if (active) {
          setResult(next)
          setError(null)
        }
      } catch (err) {
        if (active) setError(getErrorMessage(err))
      } finally {
        if (active) setLoading(false)
      }
    })
    return () => {
      active = false
    }
  }, [fetchPage, q, page, revision])

  return {
    query,
    setQuery: (value: string) => {
      setQueryState(value)
      setPage(1)
    },
    /** The search the shown rows answer (debounced). */
    q,
    page,
    setPage,
    result,
    setResult,
    loading,
    error,
    reload: () => setRevision((value) => value + 1),
  }
}
