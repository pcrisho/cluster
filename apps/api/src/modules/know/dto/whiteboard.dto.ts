import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { MAX_PREVIEW_SVG_BYTES } from "../svg-sanitize";

export class CreateWhiteboardDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  title?: string;
}

/** Excalidraw's own file id; it becomes part of a storage key, so only safe characters. */
export class WhiteboardAssetDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,100}$/)
  fileId!: string;
}

export class WhiteboardPreviewDto {
  @IsString()
  @MaxLength(MAX_PREVIEW_SVG_BYTES)
  lightSvg!: string;

  @IsString()
  @MaxLength(MAX_PREVIEW_SVG_BYTES)
  darkSvg!: string;
}

export class WhiteboardPreviewQuery {
  @IsIn(["light", "dark"])
  @IsOptional()
  theme?: "light" | "dark";

  @IsString()
  @IsOptional()
  v?: string;
}
