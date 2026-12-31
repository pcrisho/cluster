import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { AgentsModule } from "../agents/agents.module";
import { AuthModule } from "../auth/auth.module";
import { CollabModule } from "../collab/collab.module";
import { NotificationModule } from "../notification/notification.module";
import { OrgModule } from "../org/org.module";
import { AgentContentService } from "./agent/agent-content.service";
import { AgentEditService } from "./agent/agent-edit.service";
import { KnowAgentToolset } from "./agent/know-agent.toolset";
import { KnowReadTools } from "./agent/know-read.tools";
import { KnowWriteTools } from "./agent/know-write.tools";
import { KnowCommentsGateway } from "./know-comments.gateway";
import { KnowFileAccess } from "./know-file-access";
import { PageCollabProvider } from "./page-collab.provider";
import { PageCommentsController } from "./page-comments.controller";
import { PageCommentsService } from "./page-comments.service";
import { PageMarkdownController } from "./page-markdown.controller";
import { PageMarkdownService } from "./page-markdown.service";
import { KnowMediaService } from "./know-media.service";
import { PageMediaController } from "./page-media.controller";
import { PageSharingController } from "./page-sharing.controller";
import { PageSharingService } from "./page-sharing.service";
import { PageVersionsController } from "./page-versions.controller";
import { PageVersionsService } from "./page-versions.service";
import { PagesController } from "./pages.controller";
import { PagesService } from "./pages.service";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";
import { SpaceAccessService } from "./space-access.service";
import { SpaceCollabProvider } from "./space-collab.provider";
import { SpaceMediaController } from "./space-media.controller";
import { SpaceSharingController } from "./space-sharing.controller";
import { SpaceSharingService } from "./space-sharing.service";
import { SpacesController } from "./spaces.controller";
import { SpacesService } from "./spaces.service";
import { TagsController } from "./tags.controller";
import { TagsService } from "./tags.service";
import { WhiteboardCollabProvider } from "./whiteboard-collab.provider";
import { WhiteboardsController } from "./whiteboards.controller";
import { WhiteboardsService } from "./whiteboards.service";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    OrgModule,
    CollabModule,
    NotificationModule,
    AgentsModule,
  ],
  // SearchController first: `pages/search` must be registered before `pages/:id`.
  controllers: [
    SearchController,
    SpacesController,
    SpaceSharingController,
    PagesController,
    PageSharingController,
    PageCommentsController,
    PageVersionsController,
    PageMarkdownController,
    PageMediaController,
    SpaceMediaController,
    TagsController,
    WhiteboardsController,
  ],
  providers: [
    SpaceAccessService,
    SpacesService,
    PagesService,
    PageVersionsService,
    PageMarkdownService,
    KnowMediaService,
    TagsService,
    SearchService,
    SpaceSharingService,
    PageSharingService,
    PageCommentsService,
    KnowCommentsGateway,
    PageCollabProvider,
    SpaceCollabProvider,
    KnowFileAccess,
    WhiteboardsService,
    WhiteboardCollabProvider,
    AgentContentService,
    AgentEditService,
    KnowReadTools,
    KnowWriteTools,
    KnowAgentToolset,
  ],
  exports: [SpaceAccessService],
})
export class KnowModule {}
