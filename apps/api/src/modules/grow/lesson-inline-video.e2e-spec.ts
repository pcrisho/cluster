import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { StorageService } from "../storage/storage.service";
import { createActor, createTestApp, type TestActor } from "../../test-helpers";

/** An MP4 as the content check sees it: a leading `ftyp` box, then data. */
const mp4 = (fill: number) =>
  Buffer.concat([
    Buffer.from([0, 0, 0, 20]),
    Buffer.from("ftypisom\0\0\0\0isom"),
    Buffer.alloc(32 * 1024, fill),
  ]);

type LessonFile = { key: string; name: string; size: number };
const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const doc = (...content: object[]) => ({ type: "doc", content });
const videoBlock = (file: LessonFile) => ({ type: "video", attrs: file });

describe("GROW videos inside lesson text e2e", () => {
  let app: INestApplication;
  let prisma: SystemPrismaService;
  let storage: StorageService;
  let http: ReturnType<typeof request>;
  let admin: TestActor;
  let author: TestActor;
  let member: TestActor;
  let outsider: TestActor;

  const call = (
    who: TestActor,
    method: "get" | "post" | "patch" | "delete",
    path: string,
    body?: object,
  ) => {
    const req = http[method](`/api/v1/grow${path}`).set(who.auth);
    return body ? req.send(body) : req;
  };
  const putInline = (courseId: string, file: Buffer, who = author) =>
    http
      .put(`/api/v1/grow/courses/${courseId}/videos?name=Clip.mp4`)
      .set(who.auth)
      .set("Content-Type", "video/mp4")
      .send(file);
  const newLesson = async () => {
    const courseId = (
      await call(author, "post", "/courses", { title: "Inline" }).expect(201)
    ).body.id as string;
    const section = (
      await call(author, "post", `/courses/${courseId}/sections`, {
        title: "S",
      }).expect(201)
    ).body.id as string;
    const step = (
      await call(author, "post", `/sections/${section}/steps`, {
        type: "LESSON",
        title: "Read and watch",
      }).expect(201)
    ).body.id as string;
    return { courseId, step };
  };
  const stored = async (courseId: string) =>
    (
      await storage.listObjects(
        `organizations/${admin.orgId}/grow/${courseId}/`,
      )
    ).map((o) => o.name);
  const publishAndEnrol = async (courseId: string) => {
    await prisma.course.update({
      where: { id: courseId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
    await call(member, "post", `/courses/${courseId}/enroll`).expect(200);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(SystemPrismaService);
    storage = app.get(StorageService);
    http = request(app.getHttpServer());
    admin = await createActor(app, "iv-admin", "ADMIN");
    author = await createActor(app, "iv-author", "COLLABORATOR", admin.orgId);
    member = await createActor(app, "iv-member", "COLLABORATOR", admin.orgId);
    outsider = await createActor(app, "iv-outsider", "ADMIN");
    await prisma.userCapability.create({
      data: {
        userId: author.id,
        capability: "GROW_COURSE_MANAGE",
        grantedById: admin.id,
      },
    });
  });

  afterAll(async () => app?.close());

  it("only a course manager uploads an inline video; it lands under the course and changes no lesson", async () => {
    const { courseId, step } = await newLesson();
    // A draft the member cannot see answers as if it did not exist.
    await putInline(courseId, mp4(1), member).expect(404);
    await putInline(courseId, mp4(1), outsider).expect(404);
    expect(await stored(courseId)).toEqual([]);

    const file = mp4(1);
    const res = await putInline(courseId, file).expect(200);
    expect(res.body).toEqual({
      key: expect.stringMatching(
        new RegExp(
          `^organizations/${admin.orgId}/grow/${courseId}/[\\w-]+\\.mp4$`,
        ),
      ),
      name: "Clip.mp4",
      size: file.length,
    });
    expect(await stored(courseId)).toEqual([res.body.key]);
    const lesson = await prisma.courseStep.findUniqueOrThrow({
      where: { id: step },
    });
    expect((lesson.content as { kind: string }).kind).toBe("text");
  });

  it("a lesson's text holds up to five videos of its own course; learners play them with ranges", async () => {
    const { courseId, step } = await newLesson();
    const other = await newLesson();
    const mine = (await putInline(courseId, mp4(2)).expect(200))
      .body as LessonFile;
    const foreign = (await putInline(other.courseId, mp4(3)).expect(200))
      .body as LessonFile;

    await call(author, "patch", `/steps/${step}`, {
      content: { kind: "text", doc: doc(videoBlock(foreign)) },
    }).expect(400);
    await call(author, "patch", `/steps/${step}`, {
      content: {
        kind: "text",
        doc: doc(...Array.from({ length: 6 }, () => videoBlock(mine))),
      },
    }).expect(400);
    const content = {
      kind: "text",
      doc: doc(paragraph("Before"), videoBlock(mine), paragraph("After")),
    };
    await call(author, "patch", `/steps/${step}`, { content }).expect(200);

    await publishAndEnrol(courseId);
    const learner = await call(
      member,
      "get",
      `/courses/${courseId}/steps/${step}`,
    ).expect(200);
    expect(learner.body.step.content).toEqual(content);
    await http
      .get(`/api/v1/files/${mine.key}`)
      .set(member.auth)
      .set("Range", "bytes=0-19")
      .expect(206)
      .expect("content-range", `bytes 0-19/${mine.size}`);
    await http
      .get(`/api/v1/files/${mine.key}`)
      .set(outsider.auth)
      .set("Range", "bytes=0-19")
      .expect(404);
  });

  it("a video taken out of the text, or the lesson deleted, leaves no file behind", async () => {
    const { courseId, step } = await newLesson();
    const a = (await putInline(courseId, mp4(4)).expect(200))
      .body as LessonFile;
    const b = (await putInline(courseId, mp4(5)).expect(200))
      .body as LessonFile;
    await call(author, "patch", `/steps/${step}`, {
      content: { kind: "text", doc: doc(videoBlock(a), videoBlock(b)) },
    }).expect(200);

    await call(author, "patch", `/steps/${step}`, {
      content: { kind: "text", doc: doc(videoBlock(b)) },
    }).expect(200);
    expect(await stored(courseId)).toEqual([b.key]);

    await call(author, "delete", `/steps/${step}`).expect(204);
    expect(await stored(courseId)).toEqual([]);
  });

  it("a video lesson keeps text (with its own videos) under the video, also when the video is replaced", async () => {
    const { courseId, step } = await newLesson();
    const putLessonVideo = (fill: number) =>
      http
        .put(`/api/v1/grow/steps/${step}/video?name=Main.mp4`)
        .set(author.auth)
        .set("Content-Type", "video/mp4")
        .send(mp4(fill));
    const main = (await putLessonVideo(6).expect(200)).body.content.video;
    const extra = (await putInline(courseId, mp4(7)).expect(200))
      .body as LessonFile;

    const content = {
      kind: "video",
      video: main,
      doc: doc(paragraph("What to look for"), videoBlock(extra)),
    };
    const saved = await call(author, "patch", `/steps/${step}`, {
      content,
    }).expect(200);
    expect(saved.body.content).toEqual(content);
    await call(author, "patch", `/steps/${step}`, {
      content: { ...content, doc: { type: "script" } },
    }).expect(400);

    const replaced = (await putLessonVideo(8).expect(200)).body.content;
    expect(replaced.video.key).not.toBe(main.key);
    expect(replaced.doc).toEqual(content.doc);
    expect((await stored(courseId)).sort()).toEqual(
      [replaced.video.key, extra.key].sort(),
    );
  });
});
