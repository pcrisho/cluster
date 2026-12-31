-- docs/specs/mcp/know-agents R-13 to R-16: OAuth 2.1 for AI agents. The app role gets nothing on these tables.
CREATE TABLE "oauth_clients" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "redirectUris" TEXT[],
    "fetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_clients_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "agent_connections"
    ADD COLUMN "clientId" TEXT,
    ADD COLUMN "refreshHash" TEXT,
    ADD COLUMN "previousRefreshHash" TEXT,
    ADD COLUMN "rotatedAt" TIMESTAMP(3);
CREATE INDEX "agent_connections_clientId_idx" ON "agent_connections"("clientId");
ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "oauth_codes" (
    "connectionId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "oauth_codes_pkey" PRIMARY KEY ("connectionId")
);
ALTER TABLE "oauth_codes" ADD CONSTRAINT "oauth_codes_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "agent_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    REVOKE ALL ON "oauth_clients", "oauth_codes" FROM cluster_app;
  END IF;
END $$;
