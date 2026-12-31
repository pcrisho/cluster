import { Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AuthenticatedUser } from "../../../common/decorators";
import { PrismaService } from "../../../prisma/prisma.service";
import { agentTool, type AgentTool } from "../../agents/agent-tools.registry";
import { PagesService } from "../pages.service";
import { SearchService } from "../search.service";
import { SpacesService } from "../spaces.service";
import {
  AgentContentService,
  pageUrl,
  spaceUrl,
} from "./agent-content.service";
import { pageOutline } from "./page-outline";
import { snippet } from "./snippet";

const MAX_OUTLINE = 500;
const MAX_RESULTS = 20;
/** Characters of a page per call: well under what clients cut a tool's answer at. */
export const PAGE_CHUNK = 40_000;

export const id = (what: string) => z.uuid().describe(`The id of the ${what}`);

@Injectable()
export class KnowReadTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly spaces: SpacesService,
    private readonly pages: PagesService,
    private readonly search: SearchService,
    private readonly content: AgentContentService,
  ) {}

  readonly tools: AgentTool[] = [
    agentTool({
      name: "list_spaces",
      title: "List spaces",
      description:
        "Lists the KNOW spaces you can use, with your role in each: VIEWER reads, EDITOR also writes pages, MANAGER also edits the space itself. Start here to find where something belongs.",
      input: z.strictObject({
        query: z
          .string()
          .max(200)
          .optional()
          .describe("Part of the space's name"),
      }),
      writes: false,
      run: (user, { query }) => this.listSpaces(user, query),
    }),
    agentTool({
      name: "get_space",
      title: "Read a space",
      description:
        "Returns a space's description in Markdown, its revision and the tree of its pages with their ids. Read it before creating a page, to put it under the right parent and avoid duplicates.",
      input: z.strictObject({ space_id: id("space") }),
      writes: false,
      run: (user, input) => this.getSpace(user, input.space_id),
    }),
    agentTool({
      name: "search_pages",
      title: "Search pages",
      description:
        "Finds pages whose title or text contains the exact phrase, newest first. It does not match synonyms or separate words: use one or two distinctive words and try variants.",
      input: z.strictObject({
        query: z.string().trim().min(2).max(200),
        space_id: id("space to search in").optional(),
      }),
      writes: false,
      run: (user, input) => this.searchPages(user, input.query, input.space_id),
    }),
    agentTool({
      name: "get_page",
      title: "Read a page",
      description:
        "Returns a page in Markdown with its revision, which save_page asks for. Long pages come in parts: call again with next_offset. `not_in_markdown` names content the page has that Markdown cannot show.",
      input: z.strictObject({
        page_id: id("page"),
        offset: z.int().min(0).default(0),
      }),
      writes: false,
      run: (user, input) => this.getPage(user, input.page_id, input.offset),
    }),
  ];

  private async listSpaces(user: AuthenticatedUser, query?: string) {
    const { data } = await this.spaces.list(user, query);
    return data.map((s) => ({
      id: s.id,
      name: s.name,
      your_role: s.myRole,
      url: spaceUrl(s.id),
    }));
  }

  private async getSpace(user: AuthenticatedUser, spaceId: string) {
    const { space, role, revision, markdown, lost } = await this.content.space(
      user,
      spaceId,
    );
    const { data: pages } = await this.pages.tree(user, spaceId);
    const outline = pageOutline(pages, MAX_OUTLINE);
    return [
      header({
        id: space.id,
        name: space.name,
        your_role: role,
        url: spaceUrl(space.id),
        description_revision: revision,
        not_in_markdown: lost.join(", "),
      }),
      `## Description\n\n${markdown.trim() || "(empty)"}`,
      `## Pages\n\n${outline.text || "(none)"}${outline.omitted ? `\n… and ${outline.omitted} more; use search_pages.` : ""}`,
    ].join("\n\n");
  }

  private async searchPages(
    user: AuthenticatedUser,
    query: string,
    spaceId?: string,
  ) {
    const { data } = await this.search.pages(user, query, spaceId);
    const found = data.slice(0, MAX_RESULTS);
    const texts = new Map(
      (
        await this.prisma.page.findMany({
          where: { id: { in: found.map((p) => p.id) } },
          select: { id: true, searchText: true },
        })
      ).map((p) => [p.id, p.searchText]),
    );
    return {
      results: found.map((p) => ({
        id: p.id,
        title: p.title || "(untitled)",
        status: p.status,
        space: p.space,
        updated_at: p.updatedAt,
        excerpt: snippet(texts.get(p.id) ?? "", query),
        url: pageUrl({ id: p.id, spaceId: p.space.id }),
      })),
      ...(data.length > found.length && {
        note: "There are more results: use a more specific phrase or a space_id.",
      }),
    };
  }

  private async getPage(
    user: AuthenticatedUser,
    pageId: string,
    offset: number,
  ) {
    const { page, canEdit, revision, markdown, lost } = await this.content.page(
      user,
      pageId,
    );
    const end = offset + PAGE_CHUNK;
    return [
      header({
        id: page.id,
        title: page.title || "(untitled)",
        status: page.status,
        space: `${page.space.name} [${page.spaceId}]`,
        parent_id: page.parentId ?? "",
        kind: page.kind === "WHITEBOARD" ? "whiteboard (its text only)" : "",
        you_can_edit: String(canEdit),
        updated_at: page.updatedAt.toISOString(),
        url: pageUrl(page),
        revision,
        not_in_markdown: lost.join(", "),
        next_offset: markdown.length > end ? String(end) : "",
      }),
      markdown.slice(offset, end) || "(empty)",
    ].join("\n\n---\n\n");
  }
}

/** `name: value` lines, without the empty ones. Values stay on one line, so a title cannot pass for another field. */
const header = (fields: Record<string, string>) =>
  Object.entries(fields)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value.replace(/\s+/g, " ")}`)
    .join("\n");
