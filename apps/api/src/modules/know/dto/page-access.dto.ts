import { IsBoolean, IsEnum, IsIn, IsUUID } from "class-validator";
import { AccessRole } from "@prisma/client";
import { PrincipalType } from "../../org/principal";
import type { PageAccessRole } from "../page-access";

const PAGE_ROLES: PageAccessRole[] = [AccessRole.VIEWER, AccessRole.EDITOR];

export class SetPageRestrictedDto {
  @IsBoolean()
  restricted!: boolean;
}

export class AddPageAccessDto {
  @IsEnum(PrincipalType)
  principalType!: PrincipalType;

  @IsUUID()
  principalId!: string;

  @IsIn(PAGE_ROLES)
  role!: PageAccessRole;
}

export class UpdatePageAccessDto {
  @IsIn(PAGE_ROLES)
  role!: PageAccessRole;
}
