export interface MemberChoice {
  organizationId: string;
  createdAt: Date;
  /** The member row's most recently used session, if it ever had one. */
  lastUsedAt: Date | null;
}

/**
 * Which member row a learner account signs in on (docs/specs/grow/public-courses design.md): the organization
 * asked for when the account has an active row there, else the row used last, else the oldest. `rows` are the
 * account's active member rows.
 */
export function pickMember<T extends MemberChoice>(
  rows: T[],
  organizationId?: string,
): T | null {
  const asked = organizationId
    ? rows.find((r) => r.organizationId === organizationId)
    : undefined;
  if (asked) return asked;
  const used = (r: T) => r.lastUsedAt?.getTime() ?? -Infinity;
  return rows.reduce<T | null>((best, row) => {
    if (!best) return row;
    if (used(row) !== used(best)) return used(row) > used(best) ? row : best;
    return row.createdAt < best.createdAt ? row : best;
  }, null);
}
