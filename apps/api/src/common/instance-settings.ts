import { ModuleKey, type InstanceSettings, type PrismaClient } from "@prisma/client"

/**
 * Reads the single InstanceSettings row (id = 1), creating it with the
 * schema defaults the first time. Plain function so any module can use it
 * without importing the instance module.
 */
export async function loadInstanceSettings(
  prisma: Pick<PrismaClient, "instanceSettings">,
): Promise<InstanceSettings> {
  return (
    (await prisma.instanceSettings.findUnique({ where: { id: 1 } })) ??
    (await prisma.instanceSettings.upsert({ where: { id: 1 }, create: {}, update: {} }))
  )
}

/** A module is usable only when the instance offers it and the organization enabled it. */
export function effectiveModules(available: ModuleKey[], enabled: ModuleKey[]): ModuleKey[] {
  return enabled.filter((m) => available.includes(m))
}

/** What a person may use: externals reach GROW only and hold no capabilities (docs/specs/grow/public-courses E8). */
export function principalScope<C>(
  external: boolean,
  modules: ModuleKey[],
  capabilities: C[],
): { modules: ModuleKey[]; capabilities: C[] } {
  return external ? { modules: modules.filter((m) => m === ModuleKey.GROW), capabilities: [] } : { modules, capabilities }
}
