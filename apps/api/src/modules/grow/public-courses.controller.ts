import {
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Res,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../../common/decorators";
import { PublicCoursesService } from "./public-courses.service";

/** Public course pages (docs/specs/grow/public-courses): no sign-in; the switches decide, 404 otherwise. */
@Public()
@Controller("public")
export class PublicCoursesController {
  constructor(private readonly publicCourses: PublicCoursesService) {}

  // Per client address; behind a reverse proxy this needs TRUST_PROXY (main.ts).
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get("courses/:id")
  preview(@Param("id", ParseUUIDPipe) id: string) {
    return this.publicCourses.preview(id);
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get("organizations/:id/logo")
  async logo(
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res() res: Response,
  ) {
    const { bytes, etag } = await this.publicCourses.logo(id);
    res.set({
      "Content-Type": "image/png",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "public, max-age=3600",
      ETag: etag,
    });
    if (ifNoneMatch === etag) {
      res.status(304).end();
      return;
    }
    res.status(200).end(bytes);
  }
}
