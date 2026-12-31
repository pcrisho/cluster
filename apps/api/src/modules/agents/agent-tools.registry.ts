import { Injectable } from "@nestjs/common";
import type { ModuleKey } from "@prisma/client";
import type { z } from "zod";
import type { AuthenticatedUser } from "../../common/decorators";

export interface AgentTool {
  name: string;
  title: string;
  /** Read by the model: what it does, when to use it and what to pass. */
  description: string;
  input: z.ZodObject;
  /** Only connections with write access see and call it. */
  writes: boolean;
  /** Text goes to the model as is; anything else as JSON. An `HttpException` becomes an error the model reads. */
  run(user: AuthenticatedUser, input: unknown): Promise<unknown>;
}

/** Declares a tool with its input typed from the schema. */
export const agentTool = <S extends z.ZodObject>(
  tool: Omit<AgentTool, "input" | "run"> & {
    input: S;
    run(user: AuthenticatedUser, input: z.infer<S>): Promise<unknown>;
  },
): AgentTool => tool as unknown as AgentTool;

/** What a feature offers to agents. `user.agent` limits the spaces, so the feature's own access rules apply it. */
export interface AgentToolset {
  module: ModuleKey;
  /** Added to the instructions every client gets when it connects. */
  instructions: string;
  tools: AgentTool[];
  /** Whether the person may write anywhere at all: without it no connection is offered write access. */
  canWrite(user: AuthenticatedUser): Promise<boolean>;
  /** The spaces a connection can be limited to. */
  spaces(user: AuthenticatedUser): Promise<{ id: string; name: string }[]>;
}

/** Features register their tools here, so core never imports them. */
@Injectable()
export class AgentToolsRegistry {
  private readonly toolsets: AgentToolset[] = [];

  register(toolset: AgentToolset): void {
    this.toolsets.push(toolset);
  }

  /** The toolsets of the modules the person can use. */
  for(user: AuthenticatedUser): AgentToolset[] {
    return this.toolsets.filter((t) => user.modules.includes(t.module));
  }
}
