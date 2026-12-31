import { Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { ModuleKey } from "@prisma/client";
import { SUPPORTED_LOCALES } from "../../../common/locale";
import { IsIanaTimeZone } from "../../../common/time-zone";
import { ThemeDto } from "../../../common/theme.dto";
import { GLASS_KEYS, type GlassKey } from "@cluster/theme";

/** The instance theme: the seeds every layer has, plus the glass level, which only the instance sets. */
export class InstanceThemeDto extends ThemeDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsIn(GLASS_KEYS)
  glassKey?: GlassKey | null;
}

export class UpdateInstanceSettingsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  registrationOpen?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(ModuleKey, { each: true })
  availableModules?: ModuleKey[];

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  defaultLocale?: string;

  @IsOptional()
  @IsBoolean()
  orgThemingAllowed?: boolean;

  /** Check new passwords against Have I Been Pwned. */
  @IsOptional()
  @IsBoolean()
  passwordBreachCheck?: boolean;

  /** Master switch of node partitions; off is refused while an organization isolates its main nodes. */
  @IsOptional()
  @IsBoolean()
  nodeIsolationAllowed?: boolean;

  /** Master switch of KNOW page comments; off disables comments across all organizations. */
  @IsOptional()
  @IsBoolean()
  knowCommentsAllowed?: boolean;

  /** Master switch of AI agents (docs/specs/mcp/know-agents). */
  @IsOptional()
  @IsBoolean()
  agentsAllowed?: boolean;

  /** KNOW accepts code and configuration files (docs/specs/know/code-files). */
  @IsOptional()
  @IsBoolean()
  knowCodeFilesAllowed?: boolean;

  /** KNOW accepts scripts and web files, which can run on the computer of whoever downloads them. */
  @IsOptional()
  @IsBoolean()
  knowScriptFilesAllowed?: boolean;

  /** Master switch of public courses (docs/specs/grow/public-courses). */
  @IsOptional()
  @IsBoolean()
  publicCoursesAllowed?: boolean;

  /** External learners may sign up. */
  @IsOptional()
  @IsBoolean()
  learnerSignupOpen?: boolean;

  /** Most external members one organization may have. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  externalCapPerOrg?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => InstanceThemeDto)
  theme?: InstanceThemeDto;
}

class OrganizationAdminDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;
}

export class CreateOrganizationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsIanaTimeZone()
  timezone!: string;

  @ValidateNested()
  @Type(() => OrganizationAdminDto)
  admin!: OrganizationAdminDto;
}

export class UpdateOrganizationStatusDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  themingEnabled?: boolean;
}
