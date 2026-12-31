import { Type } from "class-transformer";
import {
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { AgentGrantDto } from "./agent-connection.dto";

/** The query an app sends the person with (RFC 6749 4.1.1, PKCE and RFC 8707). */
export class OAuthRequestDto {
  @IsIn(["code"])
  response_type!: string;

  @IsString()
  @MaxLength(2000)
  client_id!: string;

  @IsString()
  @MaxLength(2000)
  redirect_uri!: string;

  /** Base64url of a SHA-256. */
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  code_challenge!: string;

  @IsIn(["S256"])
  code_challenge_method!: string;

  @IsString()
  @MaxLength(2000)
  resource!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  state?: string;
}

export class ApproveOAuthDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => OAuthRequestDto)
  request!: OAuthRequestDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => AgentGrantDto)
  grant!: AgentGrantDto;
}
