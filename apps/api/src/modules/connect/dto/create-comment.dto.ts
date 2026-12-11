import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator"
import { Type } from "class-transformer"
import {
  MAX_MENTIONS_PER_COMMENT,
  MAX_POST_COMMENT_LENGTH,
} from "../post-comments"

export class CreateCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_POST_COMMENT_LENGTH)
  body!: string

  @IsUUID()
  @IsOptional()
  parentId?: string

  @IsArray()
  @IsOptional()
  @IsUUID("4", { each: true })
  @ArrayMaxSize(MAX_MENTIONS_PER_COMMENT)
  mentionUserIds?: string[]
}

export class UpdateCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_POST_COMMENT_LENGTH)
  body!: string

  @IsArray()
  @IsOptional()
  @IsUUID("4", { each: true })
  @ArrayMaxSize(MAX_MENTIONS_PER_COMMENT)
  mentionUserIds?: string[]
}

export class ReactCommentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  emoji!: string
}

export class ListCommentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number

  @IsOptional()
  @IsUUID()
  before?: string

  @IsOptional()
  @IsUUID()
  focusCommentId?: string
}
