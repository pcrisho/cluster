import { HttpException } from "@nestjs/common";

type OAuthErrorCode =
  | "invalid_request"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "invalid_client_metadata"
  | "invalid_redirect_uri"
  | "access_denied";

/** An error in the shape OAuth clients read (RFC 6749 5.2, RFC 7591 3.2.2). */
export const oauthError = (
  error: OAuthErrorCode,
  description: string,
  status = 400,
) => new HttpException({ error, error_description: description }, status);
