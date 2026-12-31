/** Mirrors the API limit; the API is the one that enforces it. */
export const VERSION_LABEL_MAX = 40

const NUMBERED = /^v?(\d{1,6})(?:\.(\d{1,6}))?(?:\.(\d{1,6}))?$/i

/** The next small and big version names of a page, after the highest one it has (`v3` counts as 3.0.0). */
export function suggestLabels(labels: (string | null)[]): {
  small: string | null
  big: string
} {
  const [last] = labels
    .map((label) => NUMBERED.exec(label ?? ""))
    .filter((match) => match !== null)
    .map(([, major, minor = 0, patch = 0]) => [+major, +minor, +patch])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])
  if (!last) return { small: null, big: "v1.0.0" }
  const [major, minor, patch] = last
  return {
    small: `v${major}.${minor}.${patch + 1}`,
    big: `v${major + 1}.0.0`,
  }
}
