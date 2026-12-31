import { INestApplication } from "@nestjs/common"
import request from "supertest"
import { SystemPrismaService } from "../../prisma/system-prisma.service"
import { createActor, createTestApp, TestActor } from "../../test-helpers"

const api = (path: string) => `/api/v1/know${path}`
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

/** docs/specs/mcp/know-agents R-01 to R-05. */
describe("KNOW page version labels e2e", () => {
  let app: INestApplication
  let prisma: SystemPrismaService
  let http: ReturnType<typeof request>
  let admin: TestActor
  let viewer: TestActor
  let outsider: TestActor
  let space: string

  const mkPage = async (body: object = {}) =>
    (await http.post(api(`/spaces/${space}/pages`)).set(admin.auth).send({ title: "p", content: doc("one"), ...body }).expect(201)).body.data.id as string
  const save = (pageId: string, label?: unknown, who = admin) =>
    http.post(api(`/pages/${pageId}/versions`)).set(who.auth).send({ label })
  const rename = (pageId: string, versionId: string, label: unknown, who = admin) =>
    http.patch(api(`/pages/${pageId}/versions/${versionId}`)).set(who.auth).send({ label })
  const labels = async (pageId: string) =>
    (await prisma.pageVersion.findMany({ where: { pageId }, orderBy: { version: "asc" } })).map((v) => v.label)

  beforeAll(async () => {
    app = await createTestApp()
    prisma = app.get(SystemPrismaService)
    http = request(app.getHttpServer())
    admin = await createActor(app, "pvl-admin", "ADMIN")
    viewer = await createActor(app, "pvl-viewer", "COLLABORATOR", admin.orgId)
    outsider = await createActor(app, "pvl-outsider", "ADMIN")
    space = (await prisma.space.create({ data: { name: "Labels", restricted: false, organizationId: admin.orgId, createdBy: admin.id } })).id
  })

  afterAll(async () => app?.close())

  it("saves a version with the label the person writes, trimmed, and lists it", async () => {
    const page = await mkPage({ status: "DRAFT" })
    const res = await save(page, "  Approved by Legal ").expect(201)
    expect(res.body.data.label).toBe("Approved by Legal")
    const list = await http.get(api(`/pages/${page}/versions`)).set(admin.auth).expect(200)
    expect(list.body.data.map((v: { label: string }) => v.label)).toEqual(["Approved by Legal"])
  })

  it.each([undefined, null, "", "   ", "x".repeat(41), 5])("refuses the label %p", async (label) => {
    const page = await mkPage({ status: "DRAFT" })
    await save(page, label).expect(400)
    expect(await labels(page)).toEqual([])
  })

  it("refuses a label the page already has, also when two people save at once", async () => {
    const page = await mkPage({ status: "DRAFT" })
    await save(page, "v1.0.0").expect(201)
    const again = await save(page, "v1.0.0 ").expect(409)
    expect(again.body.code).toBe("VERSION_LABEL_TAKEN")
    const both = await Promise.all([save(page, "v2.0.0"), save(page, "v2.0.0")])
    expect(both.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await labels(page)).toEqual(["v1.0.0", "v2.0.0"])
    await save(await mkPage({ status: "DRAFT" }), "v1.0.0").expect(201) // another page may use it
  })

  it("keeps an unlabelled copy on publish, and none while the page is a draft or did not change", async () => {
    const page = await mkPage({ status: "DRAFT" })
    expect(await labels(page)).toEqual([])
    const status = (value: string) => http.patch(api(`/pages/${page}/status`)).set(admin.auth).send({ status: value }).expect(200)
    expect((await status("PUBLISHED")).body.versionSaved).toBe(true)
    await status("DRAFT")
    expect((await status("PUBLISHED")).body.versionSaved).toBe(true) // the same text is already kept
    expect(await labels(page)).toEqual([null])
    expect(await labels(await mkPage())).toEqual([null]) // created already published
  })

  it("restoring keeps what was there as an unlabelled copy", async () => {
    const page = await mkPage({ status: "DRAFT" })
    const first = await save(page, "v1.0.0").expect(201)
    await prisma.page.update({ where: { id: page }, data: { content: doc("two") } })
    await http.post(api(`/pages/${page}/restore/${first.body.data.id}`)).set(admin.auth).expect(201)
    expect(await labels(page)).toEqual(["v1.0.0", null])
  })

  it("puts, changes and removes the label of a copy, audited", async () => {
    const page = await mkPage()
    const { id } = await prisma.pageVersion.findFirstOrThrow({ where: { pageId: page } })
    expect((await rename(page, id, " v1.0.0 ").expect(200)).body.data).toMatchObject({ id, label: "v1.0.0" })
    await save(page, "v2.0.0").expect(201)
    expect((await rename(page, id, "v2.0.0").expect(409)).body.code).toBe("VERSION_LABEL_TAKEN")
    await rename(page, id, "  ").expect(400)
    await rename(page, id, undefined).expect(400)
    await rename(page, id, null).expect(200)
    expect(await labels(page)).toEqual([null, "v2.0.0"])
    const log = await prisma.auditLog.findMany({ where: { action: "PageVersion.UPDATE", entityId: id }, orderBy: { createdAt: "asc" } })
    expect(log.map((l) => [l.oldValues, l.newValues])).toEqual([
      [{ label: null }, { label: "v1.0.0", pageId: page }],
      [{ label: "v1.0.0" }, { label: null, pageId: page }],
    ])
  })

  it("only who edits the page labels, and nobody from another organization", async () => {
    const page = await mkPage()
    const { id } = await prisma.pageVersion.findFirstOrThrow({ where: { pageId: page } })
    await save(page, "x", viewer).expect(403)
    await rename(page, id, "x", viewer).expect(403)
    await save(page, "x", outsider).expect(404)
    await rename(page, id, "x", outsider).expect(404)
    await rename(await mkPage(), id, "x").expect(404) // a version of another page
    expect(await labels(page)).toEqual([null])
  })
})
