import { pickMember } from "./learner-member";

const row = (
  organizationId: string,
  createdAt: string,
  lastUsedAt: string | null,
) => ({
  organizationId,
  createdAt: new Date(createdAt),
  lastUsedAt: lastUsedAt ? new Date(lastUsedAt) : null,
});

describe("pickMember", () => {
  const a = row("A", "2026-01-01", "2026-03-01");
  const b = row("B", "2026-02-01", "2026-04-01");
  const c = row("C", "2025-12-01", null);

  it("takes the organization asked for when the account has a row there", () => {
    expect(pickMember([a, b, c], "A")).toBe(a);
  });

  it("ignores an organization the account has no row in", () => {
    expect(pickMember([a, b, c], "Z")).toBe(b);
  });

  it("takes the row used last, then the oldest", () => {
    expect(pickMember([a, b, c])).toBe(b);
    expect(pickMember([c, row("D", "2025-11-01", null)])?.organizationId).toBe(
      "D",
    );
    expect(pickMember([c, a])).toBe(a);
  });

  it("answers null without rows", () => {
    expect(pickMember([], "A")).toBeNull();
  });
});
