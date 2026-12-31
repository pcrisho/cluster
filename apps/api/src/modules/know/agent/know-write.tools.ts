import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { appendMarkdown, markdownToDoc } from "@cluster/editor-schema";
import { z } from "zod";
import type { AuthenticatedUser } from "../../../common/decorators";
import { agentTool, type AgentTool } from "../../agents/agent-tools.registry";
import { VERSION_LABEL_MAX } from "../dto/page-version.dto";
import { PageVersionsService } from "../page-versions.service";
import { PagesService } from "../pages.service";
import { SpaceAccessService } from "../space-access.service";
import { SpacesService } from "../spaces.service";
import {
  AgentContentService,
  pageUrl,
  spaceUrl,
} from "./agent-content.service";
import { AgentEditService, fromMarkdown } from "./agent-edit.service";
import { id } from "./know-read.tools";

const markdown = z.string().max(500_000);
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n]*$/, "must be one line");

const revision = z
  .string()
  .optional()
  .describe("To change it: the revision you read. Refused if it changed since");

/** The three ways to change a text, shared by pages and space descriptions. */
const textEdit = {
  append: markdown.min(1).optional().describe("Markdown to add at the end"),
  replace_section: z
    .strictObject({
      heading: z
        .array(z.string().min(1))
        .min(1)
        .max(6)
        .describe(
          'The heading\'s text without #, e.g. ["Holidays"]. If it appears twice, put the ones above it first: ["Peru", "Holidays"]',
        ),
      markdown: markdown.describe(
        "The new content under that heading, without the heading itself",
      ),
    })
    .optional()
    .describe(
      "Replaces everything under a heading, up to the next one of the same level or higher",
    ),
  edits: z
    .array(
      z.strictObject({
        find: z
          .string()
          .min(1)
          .max(100_000)
          .describe("Exact Markdown as you read it, found only once"),
        replace: markdown,
      }),
    )
    .min(1)
    .max(50)
    .optional()
    .describe("Exact replacements, applied in order"),
};

const only = (name: string, input: object, fields: string[]) => {
  const extra = fields.filter((f) => f in input);
  if (extra.length > 0)
    throw new BadRequestException(
      `${extra.join(", ")}: not used to ${name}. Check the tool's description`,
    );
};

@Injectable()
export class KnowWriteTools {
  constructor(
    private readonly access: SpaceAccessService,
    private readonly spaces: SpacesService,
    private readonly pages: PagesService,
    private readonly versions: PageVersionsService,
    private readonly content: AgentContentService,
    private readonly edits: AgentEditService,
  ) {}

  private readonly savePageTool = agentTool({
    name: "save_page",
    title: "Create or edit a page",
    description:
      "Creates a page or edits one. To create: space_id, title and markdown, with parent_id to put it under another page; it is always a draft that a person reviews and publishes. To edit: page_id and revision, with title and/or one of append, replace_section or edits; the rest of the page stays as it is, and people see the change at once. It returns the new revision, for your next edit.",
    input: z.strictObject({
      space_id: id("space, to create a page").optional(),
      parent_id: id("page to create it under").optional(),
      markdown: markdown.optional().describe("To create: the page's content"),
      page_id: id("page, to edit it").optional(),
      revision,
      title: line(200).min(1).optional(),
      ...textEdit,
    }),
    writes: true,
    run: async (user, { page_id, ...input }) => {
      if (page_id === undefined) return this.createPage(user, input);
      only("edit a page", input, ["space_id", "parent_id", "markdown"]);
      const { revision: read, title, append, replace_section, edits } = input;
      const saved = await this.edits.page(user, page_id, needed(read), {
        title,
        append,
        replace_section,
        edits,
      });
      return pageResult(saved.page, saved.revision, saved.dropped);
    },
  });

  private readonly saveSpaceTool = agentTool({
    name: "save_space",
    title: "Create or edit a space",
    description:
      "Creates a space or edits its name and description. To create: name and, optionally, markdown for the description; only the person and the administrators see it until the person shares it. To edit: space_id and revision (description_revision in get_space), with name and/or one of append, replace_section or edits for the description. Create one only when the person asks for a space: most content belongs in a page of an existing one.",
    input: z.strictObject({
      markdown: markdown.optional().describe("To create: the description"),
      space_id: id("space, to edit it").optional(),
      revision,
      name: line(100).min(1).optional(),
      ...textEdit,
    }),
    writes: true,
    run: async (user, { space_id, ...input }) => {
      if (space_id === undefined) return this.createSpace(user, input);
      only("edit a space", input, ["markdown"]);
      const { revision: read, name, append, replace_section, edits } = input;
      const saved = await this.edits.space(user, space_id, needed(read), {
        name,
        append,
        replace_section,
        edits,
      });
      return {
        id: space_id,
        name: saved.name,
        url: spaceUrl(space_id),
        description_revision: saved.revision,
        ...leftOut(saved.dropped),
      };
    },
  });

  readonly tools: AgentTool[] = [
    this.savePageTool,
    this.saveSpaceTool,
    agentTool({
      name: "move_page",
      title: "Move a page",
      description:
        "Moves a page, with the pages under it, to another place of the same space. A move that would change who can see it is refused: a person has to do it.",
      input: z.strictObject({
        page_id: id("page"),
        parent_id: z
          .uuid()
          .nullable()
          .describe("The page to put it under; null for the top of the space"),
        position: z
          .int()
          .min(0)
          .max(10_000)
          .default(10_000)
          .describe("Place among its siblings, from 0; last by default"),
      }),
      writes: true,
      run: async (user, { page_id, parent_id, position }) => {
        await this.assertSameAudience(user, page_id, parent_id);
        await this.pages.move(user, page_id, {
          parentId: parent_id,
          index: position,
        });
        return { id: page_id, parent_id };
      },
    }),
    agentTool({
      name: "save_version",
      title: "Save a named version",
      description:
        "Keeps the page as it is now as a version with a name, e.g. v1.1.0. Use it only when the person asks for a version: edits need none, Cluster keeps a copy before you edit.",
      input: z.strictObject({
        page_id: id("page"),
        label: line(VERSION_LABEL_MAX).min(1),
      }),
      writes: true,
      run: async (user, { page_id, label }) => {
        const { data } = await this.versions.create(user, page_id, label);
        return { page_id, label: data.label };
      },
    }),
  ];

  private async createPage(
    user: AuthenticatedUser,
    input: {
      space_id?: string;
      parent_id?: string;
      title?: string;
      markdown?: string;
    },
  ) {
    only("create a page (that needs page_id)", input, [
      "revision",
      ...Object.keys(textEdit),
    ]);
    const { space_id, parent_id, title, markdown: source = "" } = input;
    if (!space_id)
      throw new BadRequestException(
        "Send space_id to create a page, or page_id to edit one",
      );
    const { doc, dropped, ...found } = fromMarkdown(() => {
      const imported = markdownToDoc(source);
      // Its first heading repeats the title, or is the title when none was given; any other is content.
      return title === undefined ||
        imported.title === null ||
        imported.title.trim() === title
        ? imported
        : { title: null, ...appendMarkdown(null, source) };
    });
    const name = title ?? found.title?.trim();
    if (!name) throw new BadRequestException("Send a title for the new page");
    const { data } = await this.pages.create(user, space_id, {
      title: name.slice(0, 200),
      content: doc as Record<string, unknown>,
      status: "DRAFT",
      parentId: parent_id,
    });
    const { page, revision: current } = await this.content.page(user, data.id);
    this.edits.noteStreak(user, page.id, current);
    return pageResult(page, current, dropped);
  }

  private async createSpace(
    user: AuthenticatedUser,
    input: { name?: string; markdown?: string },
  ) {
    only("create a space (that needs space_id)", input, [
      "revision",
      ...Object.keys(textEdit),
    ]);
    if (!input.name)
      throw new BadRequestException(
        "Send a name to create a space, or space_id to edit one",
      );
    if (user.agent?.spaceIds)
      throw new ForbiddenException(
        "This connection is limited to some spaces, so it cannot create others",
      );
    const { doc, dropped } = fromMarkdown(() =>
      appendMarkdown(null, input.markdown ?? ""),
    );
    const { data } = await this.spaces.create(user, {
      name: input.name,
      descriptionContent: doc,
      // Like a draft: the person decides who else sees it.
      restricted: true,
    });
    return {
      id: data.id,
      name: data.name,
      url: spaceUrl(data.id),
      description_revision: (await this.content.space(user, data.id)).revision,
      next: "Only the person and the administrators see it: the person can share it in its access settings.",
      ...leftOut(dropped),
    };
  }

  /** Restrictions are inherited, so another parent can open or close a page: that is a person's decision. */
  private async assertSameAudience(
    user: AuthenticatedUser,
    pageId: string,
    parentId: string | null,
  ) {
    const page = await this.access.requireEditablePage(user, pageId);
    const above = async (childId: string) =>
      (await this.access.restrictedAncestors(page.spaceId, childId)).map(
        (a) => a.id,
      );
    const before = await above(pageId);
    let after: string[] = [];
    if (parentId) {
      const { page: parent } = await this.access.requirePage(
        user,
        parentId,
        "READ",
      );
      after = await above(parentId);
      if (parent.restricted) after.push(parentId);
    }
    if (before.join() !== after.join())
      throw new ForbiddenException(
        "This move changes who can see the page: ask a person to do it in Cluster",
      );
  }
}

const needed = (read?: string) => {
  if (!read)
    throw new BadRequestException(
      "Send the revision you read, so nobody's changes are overwritten",
    );
  return read;
};

const leftOut = (dropped: string[]) =>
  dropped.length > 0 && { left_out: dropped };

const pageResult = (
  page: { id: string; title: string; status: string; spaceId: string },
  revision: string,
  dropped: string[],
) => ({
  id: page.id,
  title: page.title,
  status: page.status,
  url: pageUrl(page),
  revision,
  ...(page.status === "DRAFT" && {
    next: "It is a draft: a person has to review and publish it.",
  }),
  ...leftOut(dropped),
});
