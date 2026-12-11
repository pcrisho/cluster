import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MaxLength(512)
  password!: string;

  /** A learner account: the organization to act in, when it has an active member row there (design.md). */
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}
