import {
  isAllowedRedirect,
  matchesRedirect,
  redirectTarget,
} from "./oauth-redirects";

describe("isAllowedRedirect", () => {
  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost:3118/callback",
    "http://127.0.0.1/callback",
    "http://[::1]:9000/cb",
    "cursor://anysphere.cursor-mcp/oauth/callback",
  ])("accepts %s", (uri) => expect(isAllowedRedirect(uri)).toBe(true));

  it.each([
    "http://claude.ai/callback",
    "http://localhost.evil.com/callback",
    "http://localhost@evil.com/callback",
    "https://user:pass@claude.ai/callback",
    "https://claude.ai/callback#x",
    "https://claude.ai/callback#",
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "evil://callback",
    "/callback",
    "",
  ])("refuses %s", (uri) => expect(isAllowedRedirect(uri)).toBe(false));
});

describe("matchesRedirect", () => {
  const registered = [
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost/callback",
  ];
  it("takes an exact address, and any port on this computer", () => {
    expect(matchesRedirect(registered[0], registered)).toBe(true);
    expect(matchesRedirect("http://localhost:3118/callback", registered)).toBe(
      true,
    );
  });
  it.each([
    "https://claude.ai/api/mcp/auth_callback/",
    "https://claude.ai/api/mcp/auth_callback?x=1",
    "https://claude.ai:8443/api/mcp/auth_callback",
    "http://localhost:3118/other",
    "http://localhost:3118/callback?x=1",
    "http://127.0.0.1:3118/callback",
    "https://localhost/callback",
  ])("refuses %s", (uri) =>
    expect(matchesRedirect(uri, registered)).toBe(false),
  );
  it("refuses a registered address of a kind we do not send people to", () => {
    expect(matchesRedirect("evil://x", ["evil://x"])).toBe(false);
  });
});

it("says where the answer goes", () => {
  expect(redirectTarget("https://claude.ai/x")).toEqual({
    kind: "site",
    name: "claude.ai",
  });
  expect(redirectTarget("http://localhost:1/x").kind).toBe("computer");
  expect(redirectTarget("cursor://a/b")).toEqual({
    kind: "app",
    name: "cursor",
  });
});
