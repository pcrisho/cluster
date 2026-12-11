import { headers } from "next/headers"

import { PublicCoursePage } from "./public-course"

/** The nonce lets the Turnstile script load under the Content-Security-Policy (proxy.ts). */
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [{ id }, requestHeaders] = await Promise.all([params, headers()])
  return (
    <PublicCoursePage
      id={id}
      nonce={requestHeaders.get("x-nonce") ?? undefined}
    />
  )
}
