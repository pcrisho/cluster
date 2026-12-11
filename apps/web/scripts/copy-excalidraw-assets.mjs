// Copies Excalidraw's fonts into public/excalidraw-assets/ so the browser loads them from the app
// (window.EXCALIDRAW_ASSET_PATH) and never from a CDN, which the CSP blocks. Runs before dev and build.
import { cpSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..")
const from = join(
  web,
  "node_modules",
  "@excalidraw",
  "excalidraw",
  "dist",
  "prod",
  "fonts"
)
const to = join(web, "public", "excalidraw-assets", "fonts")

if (!existsSync(from)) throw new Error(`Excalidraw fonts not found at ${from}`)
mkdirSync(to, { recursive: true })
cpSync(from, to, { recursive: true })
console.log(`excalidraw assets: copied fonts to ${to}`)
