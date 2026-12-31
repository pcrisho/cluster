import {
  ClientDocuments,
  clientDocumentUrl,
  isPublicAddress,
  publicLookup,
} from "./client-documents";

describe("isPublicAddress", () => {
  it.each(["8.8.8.8", "172.32.0.1", "2606:4700::1111"])("accepts %s", (a) =>
    expect(isPublicAddress(a)).toBe(true),
  );
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::7f00:1",
    "fe80::1",
    "fd00:ec2::254",
    "ff02::1",
    "2002:7f00:1::",
    "2001:0:1::1",
    "not-an-address",
  ])("refuses %s", (a) => expect(isPublicAddress(a)).toBe(false));
});

describe("clientDocumentUrl", () => {
  it("takes the https address of a document", () => {
    const id = "https://claude.ai/oauth/claude-code-client-metadata";
    expect(clientDocumentUrl(id)?.href).toBe(id);
  });
  it.each([
    "http://claude.ai/client",
    "https://claude.ai",
    "https://claude.ai/",
    "https://claude.ai:8443/client",
    "https://user@claude.ai/client",
    "https://claude.ai/client#a",
    "https://claude.ai/a/../client",
    "https://CLAUDE.ai/client",
    "https://127.0.0.1/client",
    "https://2130706433/client",
    "https://[::1]/client",
    "https://localhost/client",
    "https://redis/client",
    "cluster_dyn_1",
  ])("refuses %s", (id) => expect(clientDocumentUrl(id)).toBeNull());
});

it("does not connect to a name that resolves to a private address", async () => {
  const error = await new Promise<Error | null>((resolve) =>
    publicLookup("localhost", {}, (e) => resolve(e)),
  );
  expect(error?.message).toContain("not a public address");
  await expect(
    new ClientDocuments().fetch(new URL("https://localhost/client")),
  ).rejects.toThrow("not a public address");
});
