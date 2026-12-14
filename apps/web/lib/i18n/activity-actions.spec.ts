import { readFileSync } from "node:fs"
import { join } from "node:path"

import en from "@/messages/en.json"

// Every action the API audits needs a label, or Activity shows "did something".
it("labels every audit action the API writes", () => {
  const helper = readFileSync(
    join(__dirname, "../../../api/src/common/audit.helper.ts"),
    "utf8"
  )
  const union = helper.split("export type AuditAction")[1].split(";")[0]
  const actions = [...union.matchAll(/"(\w+)\.(\w+)"/g)]
  expect(actions.length).toBeGreaterThan(50)
  const labels = en.settings.activity.actions as Record<
    string,
    Record<string, string>
  >
  const missing = actions
    .map(([, entity, action]) => `${entity}.${action}`)
    .filter((key) => {
      const [entity, action] = key.split(".")
      return !labels[entity]?.[action]
    })
  expect(missing).toEqual([])
})
