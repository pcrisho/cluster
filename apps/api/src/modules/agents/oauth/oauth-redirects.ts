/** Desktop apps that receive the answer through their own scheme. A closed list: `javascript:` and the like never pass. */
const APP_SCHEMES = ["cursor:", "vscode:", "vscode-insiders:", "windsurf:"];
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

const parse = (uri: string): URL | null => {
  try {
    return new URL(uri);
  } catch {
    return null;
  }
};

const isLoopback = (url: URL) =>
  url.protocol === "http:" && LOOPBACK.includes(url.hostname);

/** Where a client may ask to be sent back to: https, this computer, or a known desktop app. */
export function isAllowedRedirect(uri: string): boolean {
  const url = parse(uri);
  if (!url || uri.includes("#") || url.username || url.password) return false;
  return (
    url.protocol === "https:" ||
    isLoopback(url) ||
    APP_SCHEMES.includes(url.protocol)
  );
}

/** Exact match, except the port on this computer: an app takes whichever is free (RFC 8252). */
export function matchesRedirect(requested: string, registered: string[]) {
  if (!isAllowedRedirect(requested)) return false;
  if (registered.includes(requested)) return true;
  const url = new URL(requested);
  if (!isLoopback(url)) return false;
  return registered.some((uri) => {
    const other = parse(uri);
    return (
      other !== null &&
      isLoopback(other) &&
      other.hostname === url.hostname &&
      other.pathname === url.pathname &&
      other.search === url.search
    );
  });
}

/** What the person is told about where the answer goes. */
export function redirectTarget(uri: string): {
  kind: "site" | "computer" | "app";
  name: string;
} {
  const url = new URL(uri);
  if (url.protocol === "https:") return { kind: "site", name: url.host };
  if (isLoopback(url)) return { kind: "computer", name: url.hostname };
  return { kind: "app", name: url.protocol.slice(0, -1) };
}
