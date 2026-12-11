/**
 * Where to write to a person: an external learner's member row carries an internal `.invalid` address and
 * the account's real one in `externalEmail` (docs/specs/grow/public-courses E3).
 */
export function contactEmail(user: {
  email: string;
  externalEmail?: string | null;
}): string {
  return user.externalEmail ?? user.email;
}

/** Reserved TLD (RFC 2606): never delivered. MailService refuses these recipients. */
export function undeliverable(address: string): boolean {
  return address.trim().toLowerCase().endsWith(".invalid");
}
