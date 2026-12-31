const API_URL =
  process.env.API_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:3001/api/v1"

const RELAYED = /^oauth-(protected-resource(\/.*)?|authorization-server)$/

/**
 * How AI agents find where to sign a person in (docs/specs/mcp/know-agents). The web is the issuer, and on
 * one shared domain it also owns the root, so it relays the API's documents.
 */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const path = (await params).path.join("/")
  if (!RELAYED.test(path)) return new Response(null, { status: 404 })
  // The resource's document is one, whatever path follows its name.
  const name = path.split("/")[0]
  try {
    const res = await fetch(new URL(`/.well-known/${name}`, API_URL), {
      cache: "no-store",
    })
    if (!res.ok) return new Response(null, { status: 502 })
    return Response.json(await res.json(), {
      headers: { "Cache-Control": "public, max-age=300" },
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}
