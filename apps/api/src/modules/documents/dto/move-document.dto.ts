import { IsUUID, ValidateIf } from "class-validator";

export class MoveDocumentDto {
  /** The page that receives the document; `null` moves it to the root of its space. */
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  pageId!: string | null;
}
