const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

/**
 * Cloudflare Turnstile check of a public sign-up (docs/specs/grow/public-courses E7). No secret configured =
 * no captcha (development; startup-config warns). With one, anything but a clear "success" fails closed:
 * a missing token, an error, a timeout.
 */
export async function captchaPassed(
  secret: string | undefined,
  token: string | undefined,
  ip?: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!secret) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetchFn(SITEVERIFY, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown };
    return data.success === true;
  } catch {
    return false;
  }
}
