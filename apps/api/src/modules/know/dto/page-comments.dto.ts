import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";
import {
  ALLOWED_REACTION_EMOJIS,
  MAX_ANCHOR_CONTEXT_LENGTH,
  MAX_ANCHOR_QUOTE_LENGTH,
  MAX_COMMENT_BODY_LENGTH,
  MAX_MENTIONS_PER_COMMENT,
} from "../page-comments";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class CommentAnchorDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_ANCHOR_QUOTE_LENGTH)
  quote!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_ANCHOR_CONTEXT_LENGTH)
  prefix?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_ANCHOR_CONTEXT_LENGTH)
  suffix?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  relStart?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  relEnd?: string;
}

export class CreateCommentThreadDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_BODY_LENGTH)
  body!: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(MAX_MENTIONS_PER_COMMENT)
  @IsUUID("4", { each: true })
  mentionUserIds?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CommentAnchorDto)
  anchor?: CommentAnchorDto;
}

export class CreateCommentReplyDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_BODY_LENGTH)
  body!: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(MAX_MENTIONS_PER_COMMENT)
  @IsUUID("4", { each: true })
  mentionUserIds?: string[];
}

export class UpdatePageCommentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_BODY_LENGTH)
  body!: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(MAX_MENTIONS_PER_COMMENT)
  @IsUUID("4", { each: true })
  mentionUserIds?: string[];
}

export class ResolveCommentThreadDto {
  @IsBoolean()
  resolved!: boolean;
}

export class ToggleReactionDto {
  @IsString()
  @IsIn(ALLOWED_REACTION_EMOJIS)
  emoji!: string;
}

export class ListCommentsQueryDto {
  @IsOptional()
  @IsIn(["open", "resolved", "all"])
  status?: "open" | "resolved" | "all";
}

export class MentionablesQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;
}
