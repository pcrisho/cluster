import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EnrollmentStatus } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { bestEffort } from "../../common/best-effort";
import { undeliverable } from "../../common/contact-email";
import type { AuthenticatedUser } from "../../common/decorators";
import { loadInstanceSettings } from "../../common/instance-settings";
import {
  publicSwitchesOn,
  publicVisibleWhere,
} from "../../common/public-course";
import { withOrg } from "../../common/request-context";
import { publicLogoUrl } from "../org/public-logo";
import { AuthService, type ClientMeta } from "./auth.service";
import { captchaPassed } from "./captcha";
import { InvitationService } from "./invitation.service";
import { SessionService } from "./session.service";
import type { LearnerProfileDto, LearnerSignupDto } from "./dto/learner.dto";

type JoinableCourse = {
  id: string;
  title: string;
  organizationId: string;
  organization: { name: string };
};

const externalOnly = () =>
  new ForbiddenException({
    code: "EXTERNAL_ONLY",
    message:
      "Only learner accounts join public courses; use another email for a learner account",
  });

/**
 * External learners (docs/specs/grow/public-courses, design.md "Auth flows for learners"): sign-up on a public
 * course, join another organization's course, switch organization, the account's organizations and profile.
 * A session belongs to one member row; joining or switching ends it and starts one for the other row. The
 * system client reads across organizations (learner accounts and member rows); counts inside one organization
 * run with its context.
 */
@Injectable()
export class LearnerService {
  private readonly captchaSecret: string | undefined;

  constructor(
    private readonly system: SystemPrismaService,
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly invitations: InvitationService,
    private readonly sessions: SessionService,
    config: ConfigService,
  ) {
    this.captchaSecret =
      config.get<string>("TURNSTILE_SECRET_KEY") || undefined;
  }

  /**
   * Always `{ ok: true }` once the course takes sign-ups: who owns the address shows only in the email that
   * goes to it (E4). The work after the checks is not awaited, so the answer takes the same time either way.
   */
  async signup(
    courseId: string,
    dto: LearnerSignupDto,
    client: ClientMeta,
  ): Promise<{ ok: true }> {
    const course = await this.joinableCourse(courseId);
    // Sign-up needs a confirmed address (E7): without mail nobody could ever set a password.
    if (!this.invitations.mailEnabled) throw signupClosed();
    if (
      !(await captchaPassed(
        this.captchaSecret,
        dto.captchaToken,
        client.ipAddress,
      ))
    )
      throw new BadRequestException({
        code: "CAPTCHA_FAILED",
        message: "The captcha check failed, try again",
      });
    const email = dto.email.trim().toLowerCase();
    if (!undeliverable(email))
      void bestEffort(`learner sign-up for course ${course.id}`, () =>
        this.register(course, { ...dto, email }),
      );
    return { ok: true };
  }

  private async register(course: JoinableCourse, dto: LearnerSignupDto) {
    const [user, account] = await Promise.all([
      this.system.user.findUnique({
        where: { email: dto.email },
        select: {
          id: true,
          email: true,
          externalEmail: true,
          firstName: true,
          isActive: true,
        },
      }),
      this.system.learnerAccount.findUnique({
        where: { email: dto.email },
        select: { id: true, blockedAt: true },
      }),
    ]);
    const org = course.organization.name;
    if (user) {
      if (user.isActive)
        await this.invitations.sendSignupExisting(
          user,
          "employee",
          course,
          org,
        );
      return;
    }
    if (account) {
      if (account.blockedAt) return;
      // Any member row will do: the mail goes to the account's address, in that row's language.
      const member = await this.system.user.findFirst({
        where: { learnerAccountId: account.id },
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true, externalEmail: true, firstName: true },
      });
      if (member)
        await this.invitations.sendSignupExisting(
          member,
          "learner",
          course,
          org,
        );
      return;
    }
    const created = await this.auth.createLearner({
      organizationId: course.organizationId,
      email: dto.email,
      firstName: dto.firstName,
      lastName: dto.lastName,
      locale: dto.locale,
    });
    if (!created) return;
    await this.invitations.sendLearnerWelcome(
      {
        id: created.member.id,
        email: dto.email,
        externalEmail: created.account.email,
        firstName: created.account.firstName,
      },
      course,
      org,
    );
  }

  /**
   * A signed-in learner takes a public course of another (or the same) organization: their member row there,
   * created if needed, and a session on it. A row an ADMIN removed stays removed (design decision 4).
   */
  async join(user: AuthenticatedUser, courseId: string, client: ClientMeta) {
    const account = await this.accountOf(user);
    const course = await this.system.course.findUnique({
      where: { id: courseId },
      select: { organizationId: true },
    });
    const existing =
      course &&
      (await this.system.user.findUnique({
        where: {
          learnerAccountId_organizationId: {
            learnerAccountId: account.id,
            organizationId: course.organizationId,
          },
        },
        select: {
          id: true,
          isActive: true,
          organization: { select: { isActive: true } },
        },
      }));
    // Already a member there: just switch; what the course allows is decided once inside.
    if (course && existing?.isActive && existing.organization.isActive)
      return this.switchTo(user, existing.id, course.organizationId, client);

    const joinable = await this.joinableCourse(courseId);
    if (existing)
      throw new ForbiddenException({
        code: "EXTERNAL_REMOVED",
        message: "You were removed from this organization",
      });
    // shortcut: two joins racing past the cap can both get in; the cap is a guard against abuse, not a quota.
    const member = await this.auth.createLearnerMember(
      account,
      joinable.organizationId,
    );
    return this.switchTo(user, member.id, joinable.organizationId, client);
  }

  /** Ends this session and starts one on the account's member row in `organizationId` (same answer as sign-in). */
  async switch(
    user: AuthenticatedUser,
    organizationId: string,
    client: ClientMeta,
  ) {
    const account = await this.accountOf(user);
    const member = await this.system.user.findFirst({
      where: {
        learnerAccountId: account.id,
        organizationId,
        isActive: true,
        organization: { isActive: true },
      },
      select: { id: true },
    });
    if (!member) throw new NotFoundException("Organization not found");
    return this.switchTo(user, member.id, organizationId, client);
  }

  /** The account's organizations, the active one flagged, each with its courses in progress (read inside it). */
  async organizations(user: AuthenticatedUser) {
    const account = await this.accountOf(user);
    const [rows, settings] = await Promise.all([
      this.system.user.findMany({
        where: {
          learnerAccountId: account.id,
          isActive: true,
          organization: { isActive: true },
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          organizationId: true,
          organization: {
            select: {
              name: true,
              logoUrl: true,
              isActive: true,
              enabledModules: true,
              publicCoursesEnabled: true,
            },
          },
        },
      }),
      loadInstanceSettings(this.system),
    ]);
    const result = [];
    for (const { id, organizationId, organization: org } of rows) {
      // One organization at a time, with its context: never a query across tenants.
      const inProgress = await withOrg(organizationId, async () => {
        // Awaited inside: a Prisma promise takes the context where it is awaited.
        const count = await this.prisma.enrollment.count({
          where: { userId: id, status: EnrollmentStatus.IN_PROGRESS },
        });
        return count;
      });
      result.push({
        id: organizationId,
        name: org.name,
        logoUrl:
          org.logoUrl && publicSwitchesOn(org, settings)
            ? publicLogoUrl(organizationId)
            : null,
        active: id === user.id,
        inProgress,
      });
    }
    return result;
  }

  /** Names and language live on the account and are copied to every member row (E3). */
  async updateProfile(user: AuthenticatedUser, dto: LearnerProfileDto) {
    const account = await this.accountOf(user);
    const data = {
      ...(dto.firstName !== undefined && { firstName: dto.firstName }),
      ...(dto.lastName !== undefined && { lastName: dto.lastName }),
      ...(dto.locale !== undefined && { locale: dto.locale }),
    };
    if (Object.keys(data).length > 0)
      await this.system.$transaction([
        this.system.learnerAccount.update({
          where: { id: account.id },
          data,
        }),
        this.system.user.updateMany({
          where: { learnerAccountId: account.id },
          data,
        }),
      ]);
    return this.auth.me(user.id);
  }

  /** The signed-in person's learner account; employees have none (E4: they use another address). */
  private async accountOf(user: AuthenticatedUser) {
    if (!user.isExternal) throw externalOnly();
    const { learnerAccount } = await this.system.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        learnerAccount: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            locale: true,
            passwordSetAt: true,
          },
        },
      },
    });
    if (!learnerAccount) throw externalOnly();
    return learnerAccount;
  }

  private async switchTo(
    user: AuthenticatedUser,
    memberId: string,
    organizationId: string,
    client: ClientMeta,
  ) {
    if (user.sessionId)
      await this.sessions.revoke(user.sessionId, "MANUAL", user.id);
    return withOrg(organizationId, () =>
      this.auth.startSession(memberId, client, "ORG_SWITCHED"),
    );
  }

  /**
   * The course when someone new may join it now: 404 unless public-visible (E5), 403 while sign-up is closed
   * in the instance or paused in the organization, or the organization reached its cap of externals (E7, E9).
   */
  private async joinableCourse(courseId: string): Promise<JoinableCourse> {
    const settings = await loadInstanceSettings(this.system);
    const course = await this.system.course.findFirst({
      where: { id: courseId, ...publicVisibleWhere(settings) },
      select: {
        id: true,
        title: true,
        organizationId: true,
        organization: { select: { name: true, externalSignupPaused: true } },
      },
    });
    if (!course) throw new NotFoundException("Course not found");
    if (!settings.learnerSignupOpen || course.organization.externalSignupPaused)
      throw signupClosed();
    // Only confirmed accounts count: unconfirmed sign-ups cannot fill the cap (auth:sweep removes them).
    const externals = await this.system.user.count({
      where: {
        organizationId: course.organizationId,
        learnerAccount: { passwordHash: { not: null } },
      },
    });
    if (externals >= settings.externalCapPerOrg)
      throw new ForbiddenException({
        code: "EXTERNAL_CAP_REACHED",
        message: "This organization is not taking new learners right now",
      });
    return course;
  }
}

const signupClosed = () =>
  new ForbiddenException({
    code: "LEARNER_SIGNUP_CLOSED",
    message: "Sign-up for this course is closed",
  });
