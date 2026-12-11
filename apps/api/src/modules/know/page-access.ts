import { AccessRole, PageStatus } from "@prisma/client";
import { maxRole, roleAtLeast } from "../org/access-role";
import { allows } from "./space-access";

export type PageAccessRole = Extract<AccessRole, "VIEWER" | "EDITOR">;

export interface PageAccessNode {
  restricted: boolean;
  matchedRoles: readonly AccessRole[];
}

export interface SpacePageAccessRow {
  id: string;
  parentId: string | null;
  restricted: boolean;
  status: PageStatus;
  title?: string;
}

export interface RestrictedAncestor {
  id: string;
  title: string;
}

export interface ResolvedPageAccess {
  /** Effective role on this page, or null when unreadable. */
  role: AccessRole | null;
  /** True when the user can see this page (accounts for DRAFT/ARCHIVED requiring EDIT). */
  visible: boolean;
  /** True when this page itself has `restricted = true`. */
  restricted: boolean;
  /** True when at least one strict ancestor has `restricted = true`. */
  inheritedRestricted: boolean;
  /** Strict ancestors with `restricted = true`, ordered from root to nearest parent. */
  inheritedFrom: RestrictedAncestor[];
}

/** The weaker of two roles, or null when either is null (strict narrowing). */
export function minRole(
  a: AccessRole | null,
  b: AccessRole | null,
): AccessRole | null {
  if (a === null || b === null) return null;
  return roleAtLeast(a, b) ? b : a;
}

/**
 * Effective role on a single page given the user's space role and the chain of nodes
 * from root ancestor to the page itself.
 *
 * - No space access -> null.
 * - Space MANAGER (including org ADMIN) -> MANAGER, bypassing page restrictions.
 * - VIEWER / EDITOR -> strict narrowing across every restricted node in the chain.
 */
export function resolvePageRole(input: {
  spaceRole: AccessRole | null;
  chain: readonly PageAccessNode[];
}): AccessRole | null {
  if (input.spaceRole === null) return null;
  if (input.spaceRole === AccessRole.MANAGER) return AccessRole.MANAGER;

  let effective: AccessRole | null = input.spaceRole;
  for (const node of input.chain) {
    if (!node.restricted) continue;
    const best = maxRole([...node.matchedRoles]);
    effective = minRole(effective, best);
    if (effective === null) return null;
  }
  return effective;
}

/** Drafts and archived pages are visible only to users whose effective role on that page allows EDIT. */
export function isPageVisible(
  role: AccessRole | null,
  status: PageStatus,
): boolean {
  return (
    role !== null && (status === PageStatus.PUBLISHED || allows(role, "EDIT"))
  );
}

/**
 * Resolves effective role, visibility and restriction inheritance for every page of a space in O(N).
 * Preserves `inheritedRestricted` and `inheritedFrom` even for MANAGER/ADMIN so UI badges and
 * sharing dialogs display the exact tree restriction state.
 */
export function resolveSpacePageRoles(input: {
  spaceRole: AccessRole | null;
  pages: readonly SpacePageAccessRow[];
  matchedByPageId: ReadonlyMap<string, readonly AccessRole[]>;
}): Map<string, ResolvedPageAccess> {
  const byId = new Map(input.pages.map((p) => [p.id, p]));
  const resolved = new Map<string, ResolvedPageAccess>();
  const visiting = new Set<string>();

  const resolveCyclic = (start: SpacePageAccessRow): ResolvedPageAccess => {
    const chain: SpacePageAccessRow[] = [];
    const seen = new Set<string>();
    let cur: SpacePageAccessRow | undefined = start;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    const ancestors = chain.slice(1).reverse();
    const inheritedFrom: RestrictedAncestor[] = ancestors
      .filter((a) => a.restricted)
      .map((a) => ({ id: a.id, title: a.title ?? "" }));
    const role = resolvePageRole({
      spaceRole: input.spaceRole,
      chain: chain.map((n) => ({
        restricted: n.restricted,
        matchedRoles: input.matchedByPageId.get(n.id) ?? [],
      })),
    });
    return {
      role,
      visible: isPageVisible(role, start.status),
      restricted: start.restricted,
      inheritedRestricted: inheritedFrom.length > 0,
      inheritedFrom,
    };
  };

  const resolveOne = (id: string): ResolvedPageAccess | null => {
    const cached = resolved.get(id);
    if (cached) return cached;
    const page = byId.get(id);
    if (!page) return null;
    if (visiting.has(id)) return null;

    visiting.add(id);
    const parentNode = page.parentId ? byId.get(page.parentId) : undefined;
    if (parentNode && visiting.has(parentNode.id)) {
      visiting.delete(id);
      return null;
    }
    const parent = parentNode ? resolveOne(parentNode.id) : null;
    visiting.delete(id);

    if (parentNode && parent === null) {
      // A cycle exists in the ancestor chain; compute iteratively without polluting cache.
      return resolveCyclic(page);
    }

    const inheritedFrom: RestrictedAncestor[] = parent
      ? [
          ...parent.inheritedFrom,
          ...(parentNode?.restricted
            ? [{ id: parentNode.id, title: parentNode.title ?? "" }]
            : []),
        ]
      : [];

    let role: AccessRole | null;
    if (input.spaceRole === null) {
      role = null;
    } else if (input.spaceRole === AccessRole.MANAGER) {
      role = AccessRole.MANAGER;
    } else {
      const inheritedRole = parent ? parent.role : input.spaceRole;
      if (!page.restricted) {
        role = inheritedRole;
      } else {
        const best = maxRole([...(input.matchedByPageId.get(page.id) ?? [])]);
        role = minRole(inheritedRole, best);
      }
    }

    const entry: ResolvedPageAccess = {
      role,
      visible: isPageVisible(role, page.status),
      restricted: page.restricted,
      inheritedRestricted: inheritedFrom.length > 0,
      inheritedFrom,
    };
    resolved.set(id, entry);
    return entry;
  };

  for (const page of input.pages) {
    const entry = resolveOne(page.id) ?? resolveCyclic(page);
    resolved.set(page.id, entry);
  }
  return resolved;
}
