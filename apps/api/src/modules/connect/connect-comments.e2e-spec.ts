import { INestApplication } from "@nestjs/common"
import request from "supertest"
import { config } from "dotenv"
import { resolve } from "path"
import { SystemPrismaService } from "../../prisma/system-prisma.service"
import { createActor, createTestApp, type TestActor } from "../../test-helpers"

config({ path: resolve(__dirname, "../../../../../.env") })

const doc = (...paragraphs: string[]) =>
  JSON.stringify({
    type: "doc",
    content: paragraphs.map((text) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    })),
  })

describe("CONNECT feed comments e2e", () => {
  let app: INestApplication
  let prisma: SystemPrismaService
  let http: ReturnType<typeof request>

  let admin: TestActor
  let author: TestActor
  let memberA: TestActor
  let memberB: TestActor
  let manager: TestActor
  let outsider: TestActor

  beforeAll(async () => {
    app = await createTestApp()
    prisma = app.get(SystemPrismaService)
    http = request(app.getHttpServer())

    admin = await createActor(app, "cc-admin", "ADMIN")
    author = await createActor(app, "cc-author", "COLLABORATOR", admin.orgId)
    memberA = await createActor(app, "cc-member-a", "COLLABORATOR", admin.orgId)
    memberB = await createActor(app, "cc-member-b", "COLLABORATOR", admin.orgId)
    manager = await createActor(app, "cc-manager", "MANAGER", admin.orgId)
    outsider = await createActor(app, "cc-outsider", "ADMIN")
  })

  afterAll(async () => {
    await app.close()
  })

  it("supports 1-level replies, edit with editedAt, curated reactions, and cascade delete with exact counts", async () => {
    const postRes = await http
      .post("/api/v1/connect/posts")
      .set(author.auth)
      .send({ body: doc("Launch update") })
      .expect(201)
    const postId: string = postRes.body.data.id

    // GET /connect/posts/:id returns post with commentsEnabled=true, outsider gets 404
    const getPost = await http
      .get(`/api/v1/connect/posts/${postId}`)
      .set(memberA.auth)
      .expect(200)
    expect(getPost.body.data.commentsEnabled).toBe(true)
    await http.get(`/api/v1/connect/posts/${postId}`).set(outsider.auth).expect(404)

    // Root comment by memberA
    const rootRes = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberA.auth)
      .send({ body: "Great launch!" })
      .expect(201)
    const rootId: string = rootRes.body.data.id
    expect(rootRes.body.meta.commentsCount).toBe(1)

    // Reply by memberB
    const replyRes = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberB.auth)
      .send({ body: "Agreed!", parentId: rootId })
      .expect(201)
    const replyId: string = replyRes.body.data.id
    expect(replyRes.body.meta.commentsCount).toBe(2)

    // Nested reply (level 2) rejected with 400 COMMENT_MAX_DEPTH
    const nested = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberA.auth)
      .send({ body: "Too deep", parentId: replyId })
      .expect(400)
    expect(nested.body.code).toBe("COMMENT_MAX_DEPTH")

    // Edit: author succeeds, ADMIN & others receive 403
    await http
      .patch(`/api/v1/connect/comments/${rootId}`)
      .set(admin.auth)
      .send({ body: "Admin edit" })
      .expect(403)
    const edited = await http
      .patch(`/api/v1/connect/comments/${rootId}`)
      .set(memberA.auth)
      .send({ body: "Great launch, team!" })
      .expect(200)
    expect(edited.body.data.body).toBe("Great launch, team!")
    expect(edited.body.data.editedAt).not.toBeNull()

    // Reactions: toggle curated emoji, reject uncurated
    await http
      .post(`/api/v1/connect/comments/${rootId}/reactions`)
      .set(memberB.auth)
      .send({ emoji: "🔥" })
      .expect(400)

    const reactOn = await http
      .post(`/api/v1/connect/comments/${rootId}/reactions`)
      .set(memberB.auth)
      .send({ emoji: "🎉" })
      .expect(200)
    expect(reactOn.body.data.reacted).toBe(true)
    expect(reactOn.body.data.reactions[0]).toMatchObject({
      emoji: "🎉",
      count: 1,
      reactedByMe: true,
    })

    const reactOff = await http
      .post(`/api/v1/connect/comments/${rootId}/reactions`)
      .set(memberB.auth)
      .send({ emoji: "🎉" })
      .expect(200)
    expect(reactOff.body.data.reacted).toBe(false)
    expect(reactOff.body.data.reactions).toHaveLength(0)

    // Delete permissions: MANAGER gets 403, root deletion cascades replies and returns exact count
    await http.delete(`/api/v1/connect/comments/${rootId}`).set(manager.auth).expect(403)
    const deleted = await http
      .delete(`/api/v1/connect/comments/${rootId}`)
      .set(admin.auth)
      .expect(200)
    expect(deleted.body.data).toEqual({ deletedCount: 2, commentsCount: 0 })
    expect(await prisma.postComment.count({ where: { postId } })).toBe(0)
  })

  it("paginates older root comments progressively and includes focusCommentId when deep-linked", async () => {
    const postRes = await http
      .post("/api/v1/connect/posts")
      .set(author.auth)
      .send({ body: doc("Long discussion") })
      .expect(201)
    const postId: string = postRes.body.data.id

    const rootIds: string[] = []
    for (let i = 1; i <= 7; i++) {
      const res = await http
        .post(`/api/v1/connect/posts/${postId}/comments`)
        .set(memberA.auth)
        .send({ body: `Root #${i}` })
        .expect(201)
      rootIds.push(res.body.data.id)
    }

    // Add a reply on Root #1 (oldest)
    const oldReply = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberB.auth)
      .send({ body: "Reply to #1", parentId: rootIds[0] })
      .expect(201)

    // Latest 5 roots
    const page1 = await http
      .get(`/api/v1/connect/posts/${postId}/comments?limit=5`)
      .set(memberA.auth)
      .expect(200)
    expect(page1.body.data.map((c: { body: string }) => c.body)).toEqual([
      "Root #3",
      "Root #4",
      "Root #5",
      "Root #6",
      "Root #7",
    ])
    expect(page1.body.meta).toMatchObject({
      totalComments: 8,
      totalRoots: 7,
      remainingRoots: 2,
      nextBefore: rootIds[2],
    })

    // Load older page with before cursor
    const page2 = await http
      .get(`/api/v1/connect/posts/${postId}/comments?limit=5&before=${page1.body.meta.nextBefore}`)
      .set(memberA.auth)
      .expect(200)
    expect(page2.body.data.map((c: { body: string }) => c.body)).toEqual([
      "Root #1",
      "Root #2",
    ])
    expect(page2.body.meta.remainingRoots).toBe(0)
    expect(page2.body.meta.nextBefore).toBeNull()

    // Deep-link focusing the reply on Root #1 pulls from Root #1 onwards
    const focused = await http
      .get(`/api/v1/connect/posts/${postId}/comments?limit=5&focusCommentId=${oldReply.body.data.id}`)
      .set(memberA.auth)
      .expect(200)
    expect(focused.body.data).toHaveLength(7)
    expect(focused.body.data[0].id).toBe(rootIds[0])
    expect(focused.body.data[0].replies[0].id).toBe(oldReply.body.data.id)
  })

  it("enforces Post.commentsEnabled read-only freeze while still allowing moderation delete", async () => {
    const postRes = await http
      .post("/api/v1/connect/posts")
      .set(author.auth)
      .send({ body: doc("Policy announcement"), commentsEnabled: true })
      .expect(201)
    const postId: string = postRes.body.data.id

    const c = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberA.auth)
      .send({ body: "Initial question" })
      .expect(201)
    const commentId: string = c.body.data.id

    // Author disables comments
    await http
      .patch(`/api/v1/connect/posts/${postId}`)
      .set(author.auth)
      .send({ commentsEnabled: false })
      .expect(200)

    // Existing comments remain readable with commentsEnabled=false in meta
    const list = await http
      .get(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberB.auth)
      .expect(200)
    expect(list.body.meta.commentsEnabled).toBe(false)
    expect(list.body.data).toHaveLength(1)

    // Create, edit, and react are blocked with 403 POST_COMMENTS_DISABLED
    const blockedCreate = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(memberB.auth)
      .send({ body: "Blocked" })
      .expect(403)
    expect(blockedCreate.body.code).toBe("POST_COMMENTS_DISABLED")

    const blockedEdit = await http
      .patch(`/api/v1/connect/comments/${commentId}`)
      .set(memberA.auth)
      .send({ body: "Edited" })
      .expect(403)
    expect(blockedEdit.body.code).toBe("POST_COMMENTS_DISABLED")

    const blockedReact = await http
      .post(`/api/v1/connect/comments/${commentId}/reactions`)
      .set(memberB.auth)
      .send({ emoji: "👍" })
      .expect(403)
    expect(blockedReact.body.code).toBe("POST_COMMENTS_DISABLED")

    // Moderation delete still succeeds
    await http
      .delete(`/api/v1/connect/comments/${commentId}`)
      .set(admin.auth)
      .expect(200)
  })

  it("scopes mentionables to restricted post audience and sends clean deduplicated deep-link notifications", async () => {
    const postRes = await http
      .post("/api/v1/connect/posts")
      .set(author.auth)
      .send({
        body: doc("Private post for memberA only"),
        restricted: true,
        audience: [{ type: "USER", id: memberA.id }],
      })
      .expect(201)
    const postId: string = postRes.body.data.id

    // memberB is not in restricted audience: cannot see post or mentionables
    await http.get(`/api/v1/connect/posts/${postId}`).set(memberB.auth).expect(404)
    await http.get(`/api/v1/connect/posts/${postId}/mentionables`).set(memberB.auth).expect(404)

    // Mentionables for author include memberA (and admin/manager moderators), NEVER memberB or outsider
    const mentionables = await http
      .get(`/api/v1/connect/posts/${postId}/mentionables`)
      .set(author.auth)
      .expect(200)
    const mentionIds = mentionables.body.data.map((u: { id: string }) => u.id)
    expect(mentionIds).toContain(memberA.id)
    expect(mentionIds).not.toContain(memberB.id)
    expect(mentionIds).not.toContain(outsider.id)

    // Comment mentioning memberA and attempting to mention unauthorized memberB
    const created = await http
      .post(`/api/v1/connect/posts/${postId}/comments`)
      .set(author.auth)
      .send({
        body: `@[Member A](${memberA.id}) please check this`,
        mentionUserIds: [memberA.id, memberB.id],
      })
      .expect(201)
    const commentId: string = created.body.data.id

    const notifsA = await prisma.notification.findMany({
      where: { userId: memberA.id, type: "connect:comment:mentioned" },
      orderBy: { createdAt: "desc" },
      take: 1,
    })
    expect(notifsA).toHaveLength(1)
    expect(notifsA[0].body).toBe("@Member A please check this")
    expect(notifsA[0].link).toBe(`/connect/feed?post=${postId}&comment=${commentId}`)

    // memberB MUST NOT receive any notification for this restricted post
    const notifsB = await prisma.notification.findMany({
      where: { userId: memberB.id, link: `/connect/feed?post=${postId}&comment=${commentId}` },
    })
    expect(notifsB).toHaveLength(0)
  })
})
