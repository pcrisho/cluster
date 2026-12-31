import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from "class-validator";

export const MAX_TOKEN_DAYS = 365;

/** What a person lets an agent do. */
export class AgentGrantDto {
  @IsBoolean()
  canWrite!: boolean;

  /** `null`: every space the person can use. */
  @ValidateIf((dto: AgentGrantDto) => dto.spaceIds !== null)
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  spaceIds!: string[] | null;
}

export class CreateAgentTokenDto extends AgentGrantDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 60)
  name!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_TOKEN_DAYS)
  expiresInDays!: number;
}
