import { Injectable } from "@nestjs/common";
import { lookup as dnsLookup } from "dns";
import { request } from "https";
import { BlockList, isIP, type LookupFunction } from "net";

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64 * 1024;

const refused = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  refused.addSubnet(net, prefix, "ipv4");
// Inside the global range below, these carry or stand for another address: Teredo, documentation, 6to4.
refused.addSubnet("2001::", 32, "ipv6");
refused.addSubnet("2001:db8::", 32, "ipv6");
refused.addSubnet("2002::", 16, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

/** Whether an address is on the public internet: never this server, its network or a cloud's metadata service. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !refused.check(address, "ipv4");
  return (
    isIP(address) === 6 &&
    globalV6.check(address, "ipv6") &&
    !refused.check(address, "ipv6")
  );
}

/**
 * A client id that is the address of its metadata document (Client ID Metadata Documents): https on the
 * default port, a host name and a path. Null for anything else.
 */
export function clientDocumentUrl(clientId: string): URL | null {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return null;
  }
  const host = url.hostname;
  const ok =
    url.protocol === "https:" &&
    url.href === clientId &&
    !url.port &&
    !url.username &&
    !url.password &&
    !clientId.includes("#") &&
    url.pathname !== "/" &&
    host.includes(".") &&
    !host.startsWith("[") &&
    !isIP(host);
  return ok ? url : null;
}

/** Resolves a name and refuses it when any of its addresses is not public. The connection uses this very answer, so it cannot change in between. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (
      addresses.length === 0 ||
      !addresses.every((a) => isPublicAddress(a.address))
    )
      return callback(new Error(`${hostname} is not a public address`), "", 0);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Reads clients' metadata documents. The address comes from whoever starts the sign-in, hence the limits. */
@Injectable()
export class ClientDocuments {
  /** The JSON at `url`; rejects on a redirect, another status, a private address, too much time or size. */
  fetch(url: URL): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          lookup: publicLookup,
          headers: { Accept: "application/json", "User-Agent": "Cluster" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.destroy();
            return reject(new Error(`Status ${res.statusCode}`));
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_BYTES) res.destroy(new Error("Too large"));
            else chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch (error) {
              reject(error as Error);
            }
          });
        },
      );
      req.on("error", reject);
      req.end();
    });
  }
}
