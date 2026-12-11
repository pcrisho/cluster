import { Transform } from "class-transformer";
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { SUPPORTED_LOCALES } from "../../../common/locale";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** Public course sign-up (docs/specs/grow/public-courses, design.md "Auth flows for learners"). */
export class LearnerSignupDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string;

  /** Turnstile's response; required only when the API has a TURNSTILE_SECRET_KEY. */
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  captchaToken?: string;
}

export class LearnerJoinDto {
  @IsUUID()
  courseId!: string;
}

export class LearnerSwitchDto {
  @IsUUID()
  organizationId!: string;
}

export class LearnerProfileDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName?: string;

  /** null = follow the organization's or the instance's language. */
  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: string | null;
}
