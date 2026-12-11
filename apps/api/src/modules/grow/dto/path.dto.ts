import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from "class-validator";
import { trim } from "./course.dto";

export class CreatePathDto {
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class UpdatePathDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  title?: string;

  /** null clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  restricted?: boolean;

  @IsOptional()
  @IsBoolean()
  sequential?: boolean;
}

/** The whole ordered list: adding, removing and reordering are one call. */
export class SetPathCoursesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID("all", { each: true })
  courseIds!: string[];
}

export class SetPrerequisitesDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("all", { each: true })
  courseIds!: string[];
}
