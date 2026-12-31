-- docs/specs/mcp/know-agents: AI agents a person connects. Both switches start off.
ALTER TYPE "Capability" ADD VALUE 'KNOW_AGENT_CONNECT';

ALTER TABLE "instance_settings" ADD COLUMN "agentsAllowed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Organization" ADD COLUMN "agentsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "audit_log" ADD COLUMN "agentName" TEXT;

CREATE TABLE "agent_connections" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "canWrite" BOOLEAN NOT NULL,
    "allSpaces" BOOLEAN NOT NULL,
    "spaceIds" TEXT[],
    "tokenHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "agent_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_connections_tokenHash_key" ON "agent_connections"("tokenHash");
CREATE INDEX "agent_connections_userId_revokedAt_idx" ON "agent_connections"("userId", "revokedAt");

ALTER TABLE "agent_connections" ADD CONSTRAINT "agent_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Authentication state is not tenant data: only the system client touches it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cluster_app') THEN
    REVOKE ALL ON "agent_connections" FROM cluster_app;
  END IF;
END $$;
