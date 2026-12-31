import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import {
  InjectThrottlerStorage,
  type ThrottlerStorage,
} from "@nestjs/throttler";
import type { Response } from "express";

const WINDOW_MS = 60_000;

/**
 * Agents of many organizations arrive from the few addresses of their provider, so the global limit per
 * address does not fit: good credentials count per connection, and only bad ones count per address.
 */
@Injectable()
export class AgentThrottle {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async hit(res: Response, key: string, limit: number): Promise<void> {
    const { isBlocked, timeToBlockExpire } = await this.storage.increment(
      `agents:${key}`,
      WINDOW_MS,
      limit,
      WINDOW_MS,
      "agents",
    );
    if (!isBlocked) return;
    res.setHeader("Retry-After", String(timeToBlockExpire));
    throw new HttpException(
      {
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests, wait a minute",
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
