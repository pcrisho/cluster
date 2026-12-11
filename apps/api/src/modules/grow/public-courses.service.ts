import { createHash } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { StepType } from "@prisma/client";
import { loadInstanceSettings } from "../../common/instance-settings";
import { SystemPrismaService } from "../../prisma/system-prisma.service";
import { publicLogoKey, publicLogoUrl, readObject } from "../org/public-logo";
import { StorageService } from "../storage/storage.service";
import { MailService } from "../mail/mail.service";
import type { LessonContent } from "./lesson-content";
import { publicSwitchesOn, publicVisibleWhere } from "../../common/public-course";
import type { QuizContent } from "./quiz-content";
import { quizForLearner } from "./course-dto";

/**
 * Public, read-only pages of public courses (docs/specs/grow/public-courses E6, E11). No session, so the
 * system client reads across organizations; the where clause is the whole gate, and the answer is a
 * closed list of fields: never step content, files, video keys or progress.
 */
@Injectable()
export class PublicCoursesService {
  constructor(
    private readonly system: SystemPrismaService,
    private readonly storage: StorageService,
    private readonly mail: MailService,
  ) {}

  async preview(courseId: string) {
    const settings = await loadInstanceSettings(this.system);
    const course = await this.system.course.findFirst({
      where: { id: courseId, ...publicVisibleWhere(settings) },
      select: {
        id: true,
        title: true,
        description: true,
        icon: true,
        iconType: true,
        emoji: true,
        organization: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            externalSignupPaused: true,
          },
        },
        sections: {
          orderBy: { position: "asc" },
          select: {
            title: true,
            steps: {
              orderBy: { position: "asc" },
              select: {
                type: true,
                title: true,
                required: true,
                durationMinutes: true,
                content: true,
              },
            },
          },
        },
      },
    });
    if (!course) throw new NotFoundException("Course not found");
    const { organization: org } = course;
    const sections = course.sections.map((section) => ({
      title: section.title,
      steps: section.steps.map((step) => {
        const quiz =
          step.type === StepType.QUIZ
            ? quizForLearner(step.content as unknown as QuizContent)
            : null;
        return {
          title: step.title,
          kind: quiz ? "quiz" : (step.content as unknown as LessonContent).kind,
          minutes: step.durationMinutes,
          optional: !step.required,
          quiz: quiz && {
            questionCount: quiz.questionCount,
            passPercent: quiz.passScore,
          },
        };
      }),
    }));
    return {
      id: course.id,
      title: course.title,
      description: course.description,
      icon: course.icon,
      iconType: course.iconType,
      emoji: course.emoji,
      estimatedMinutes: sections
        .flatMap((s) => s.steps)
        .reduce((sum, s) => sum + (s.minutes ?? 0), 0),
      sections,
      organization: {
        id: org.id,
        name: org.name,
        logoUrl: org.logoUrl ? publicLogoUrl(org.id) : null,
      },
      // Mail off: nobody could confirm, so sign-up is closed (LearnerService refuses it too).
      signupOpen:
        this.mail.enabled &&
        settings.learnerSignupOpen &&
        !org.externalSignupPaused,
    };
  }

  /** The re-encoded public copy of the logo, only while public courses are on in the instance and the organization. */
  async logo(orgId: string): Promise<{ bytes: Buffer; etag: string }> {
    const [settings, org] = await Promise.all([
      loadInstanceSettings(this.system),
      this.system.organization.findUnique({
        where: { id: orgId },
        select: {
          isActive: true,
          enabledModules: true,
          publicCoursesEnabled: true,
          logoUrl: true,
        },
      }),
    ]);
    if (!org?.logoUrl || !publicSwitchesOn(org, settings))
      throw new NotFoundException("Logo not found");
    const bytes = await readObject(this.storage, publicLogoKey(orgId));
    const hash = createHash("sha256").update(bytes).digest("base64url");
    return { bytes, etag: `"${hash.slice(0, 27)}"` };
  }
}
