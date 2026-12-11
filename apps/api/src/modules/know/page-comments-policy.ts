import { PageStatus } from "@prisma/client";

export type CommentsReadOnlyReason =
  | "FEATURE_DISABLED"
  | "PAGE_ARCHIVED"
  | "SPACE_DISABLED"
  | "PAGE_DISABLED";

export interface CommentsPolicyInput {
  instanceAllowed: boolean;
  orgEnabled: boolean;
  spaceEnabled: boolean;
  pageEnabled: boolean;
  pageStatus: PageStatus;
}

export interface CommentsPolicy {
  instanceAllowed: boolean;
  orgEnabled: boolean;
  spaceEnabled: boolean;
  pageEnabled: boolean;
  featureEnabled: boolean;
  canComment: boolean;
  readOnlyReason: CommentsReadOnlyReason | null;
}

/**
 * Resolves the effective commenting policy for a KNOW page across the four-level cascade:
 * Instance -> Organization -> Space -> Page (+ ARCHIVED freeze).
 */
export function resolveCommentsPolicy(
  input: CommentsPolicyInput,
): CommentsPolicy {
  const { instanceAllowed, orgEnabled, spaceEnabled, pageEnabled, pageStatus } =
    input;
  const featureEnabled = instanceAllowed && orgEnabled;

  if (!featureEnabled) {
    return {
      instanceAllowed,
      orgEnabled,
      spaceEnabled,
      pageEnabled,
      featureEnabled: false,
      canComment: false,
      readOnlyReason: "FEATURE_DISABLED",
    };
  }

  if (pageStatus === PageStatus.ARCHIVED) {
    return {
      instanceAllowed,
      orgEnabled,
      spaceEnabled,
      pageEnabled,
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "PAGE_ARCHIVED",
    };
  }

  if (!spaceEnabled) {
    return {
      instanceAllowed,
      orgEnabled,
      spaceEnabled,
      pageEnabled,
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "SPACE_DISABLED",
    };
  }

  if (!pageEnabled) {
    return {
      instanceAllowed,
      orgEnabled,
      spaceEnabled,
      pageEnabled,
      featureEnabled: true,
      canComment: false,
      readOnlyReason: "PAGE_DISABLED",
    };
  }

  return {
    instanceAllowed,
    orgEnabled,
    spaceEnabled,
    pageEnabled,
    featureEnabled: true,
    canComment: true,
    readOnlyReason: null,
  };
}
