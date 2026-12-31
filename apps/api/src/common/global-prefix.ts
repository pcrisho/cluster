import { RequestMethod, type INestApplication } from "@nestjs/common";

/** Every route lives under `/api/v1`, except the well-known documents, whose place is fixed at the root. */
export function configureGlobalPrefix(app: INestApplication): void {
  app.setGlobalPrefix("api/v1", {
    exclude: [{ path: ".well-known/*path", method: RequestMethod.GET }],
  });
}
