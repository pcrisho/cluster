import { Transform } from "class-transformer";
import { IsString, Length, ValidateIf } from "class-validator";

export const VERSION_LABEL_MAX = 40;

const trimmed = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class CreatePageVersionDto {
  @Transform(trimmed)
  @IsString()
  @Length(1, VERSION_LABEL_MAX)
  label!: string;
}

export class LabelPageVersionDto {
  /** `null` takes the label off: the version becomes a plain copy. */
  @Transform(trimmed)
  @ValidateIf((dto: LabelPageVersionDto) => dto.label !== null)
  @IsString()
  @Length(1, VERSION_LABEL_MAX)
  label!: string | null;
}
