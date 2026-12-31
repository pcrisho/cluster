import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ModuleKey, UserRole } from "@prisma/client";
import { AgentToolsRegistry } from "../../agents/agent-tools.registry";
import { SpaceAccessService } from "../space-access.service";
import { SpacesService } from "../spaces.service";
import { KnowReadTools } from "./know-read.tools";
import { KnowWriteTools } from "./know-write.tools";

const INSTRUCTIONS = `KNOW is the knowledge base: spaces hold a tree of pages written in Markdown.
- Look before you write: search_pages and get_space show whether a page already exists and where a new one belongs.
- Change only what was asked: append, replace_section and edits keep the rest of the text as it is.
- New pages are drafts and new spaces are private. Only a person can publish, delete or change who can see something: tell them when it is time, with the page's link.`;

/** Offers KNOW to agents (docs/specs/mcp/know-agents). The tools go through the same services as the web, so access is the person's. */
@Injectable()
export class KnowAgentToolset implements OnModuleInit {
  constructor(
    private readonly registry: AgentToolsRegistry,
    private readonly access: SpaceAccessService,
    private readonly spaces: SpacesService,
    private readonly read: KnowReadTools,
    private readonly write: KnowWriteTools,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      module: ModuleKey.KNOW,
      instructions: INSTRUCTIONS,
      tools: [...this.read.tools, ...this.write.tools],
      canWrite: async (user) =>
        user.role === UserRole.ADMIN ||
        user.capabilities.includes("KNOW_SPACE_CREATE") ||
        (await this.access.canEditAnywhere(user)),
      spaces: async (user) =>
        (await this.spaces.list(user)).data.map(({ id, name }) => ({
          id,
          name,
        })),
    });
  }
}
