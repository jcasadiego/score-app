import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  AuditActorType,
  DiagnosticFamily,
  QuestionnaireVersionStatus,
  ScoringAxis,
} from '../../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { VALIDATION_FAILED_CODE } from '../common/problem-details';
import { PrismaService } from '../prisma/prisma.service';
import { RulesService } from '../rules/rules.service';
import { MAX_QUESTIONS_PER_VERSION } from './dto/limits';
import { QuestionDto } from './dto/question.dto';
import {
  publicationIssues,
  questionIssues,
  scoringIssues,
  type QuestionShape,
} from './questionnaire-rules';

/** Códigos propios de este módulo (catálogo en `docs/errores.md`). */
export const DRAFT_ALREADY_EXISTS = 'DRAFT_ALREADY_EXISTS';
export const VERSION_PUBLISHED = 'QUESTIONNAIRE_VERSION_PUBLISHED';
export const VERSION_INCOMPLETE = 'QUESTIONNAIRE_VERSION_INCOMPLETE';
export const DUPLICATE_QUESTION_CODE = 'DUPLICATE_QUESTION_CODE';
export const SCORING_INCOMPLETE = 'QUESTIONNAIRE_SCORING_INCOMPLETE';

const VERSION_FIELDS = {
  id: true,
  family: true,
  versionNumber: true,
  status: true,
  isSample: true,
  createdById: true,
  publishedAt: true,
  publishedById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.QuestionnaireVersionSelect;

/**
 * Pregunta tal como la ve quien responde: sin dimensión, ejes, puntos ni
 * evidencia, que son metodología confidencial (PF-98). Es lo que usa
 * `apps/diagnostico`; el editor del panel usa `QUESTION_EDITOR_SELECT`.
 */
export const QUESTION_SELECT = {
  id: true,
  code: true,
  text: true,
  type: true,
  helpText: true,
  required: true,
  maxLength: true,
  allowsVoice: true,
  // Qué ofrece la pregunta (PF-106): la app las necesita para mostrar el
  // selector de certeza y los botones. No dicen cuánto vale cada caso.
  asksCertainty: true,
  allowsUnknown: true,
  allowsNotApplicable: true,
  // Solo el texto de la subpregunta del hecho (PF-107): el código es metodología.
  factPrompt: true,
  position: true,
  options: {
    select: { id: true, text: true, value: true, position: true },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.QuestionSelect;

/** Pregunta con su puntaje (PF-98), solo para el panel. */
const QUESTION_EDITOR_SELECT = {
  ...QUESTION_SELECT,
  dimension: true,
  factCode: true,
  axes: { select: { axis: true }, orderBy: { axis: 'asc' } },
  options: {
    select: {
      id: true,
      text: true,
      value: true,
      position: true,
      evidence: true,
      scores: {
        select: { axis: true, points: true },
        orderBy: { axis: 'asc' },
      },
    },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.QuestionSelect;

const VERSION_DETAIL_SELECT = {
  ...VERSION_FIELDS,
  questions: {
    select: QUESTION_EDITOR_SELECT,
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.QuestionnaireVersionSelect;

type EditorQuestionRow = Prisma.QuestionGetPayload<{
  select: typeof QUESTION_EDITOR_SELECT;
}>;
type VersionDetailRow = Prisma.QuestionnaireVersionGetPayload<{
  select: typeof VERSION_DETAIL_SELECT;
}>;

/** En la respuesta, los ejes van como lista simple: `['MATURITY']`. */
export type QuestionnaireQuestion = Omit<EditorQuestionRow, 'axes'> & {
  axes: ScoringAxis[];
};
export type QuestionnaireVersionDetail = Omit<VersionDetailRow, 'questions'> & {
  questions: QuestionnaireQuestion[];
};

function toQuestion({ axes, ...question }: EditorQuestionRow) {
  return { ...question, axes: axes.map(({ axis }) => axis) };
}

function toVersionDetail({
  questions,
  ...version
}: VersionDetailRow): QuestionnaireVersionDetail {
  return { ...version, questions: questions.map(toQuestion) };
}
export type QuestionnaireVersionSummary =
  Prisma.QuestionnaireVersionGetPayload<{
    select: typeof VERSION_FIELDS;
  }> & { questionCount: number };

export interface QuestionnaireVersionsPage {
  data: QuestionnaireVersionSummary[];
  total: number;
  page: number;
  pageSize: number;
}

interface ListParams {
  page: number;
  pageSize: number;
  family?: DiagnosticFamily;
  status?: QuestionnaireVersionStatus;
}

/** Lo que se escribe de una pregunta: lo del DTO o lo copiado de otra versión. */
interface QuestionWrite {
  code: string;
  text: string;
  type: QuestionDto['type'];
  helpText: string | null;
  required: boolean;
  maxLength: number | null;
  allowsVoice: boolean;
  dimension: QuestionDto['dimension'];
  axes: ScoringAxis[];
  asksCertainty: boolean;
  allowsUnknown: boolean;
  allowsNotApplicable: boolean;
  factCode: QuestionDto['factCode'];
  factPrompt: string | null;
  options: {
    text: string;
    value: string;
    evidence: QuestionDto['options'][number]['evidence'];
    scores: { axis: ScoringAxis; points: number }[];
  }[];
}

function fromDto(dto: QuestionDto): QuestionWrite {
  return {
    code: dto.code,
    text: dto.text,
    type: dto.type,
    helpText: dto.helpText || null,
    required: dto.required,
    maxLength: dto.maxLength ?? null,
    allowsVoice: dto.allowsVoice ?? false,
    dimension: dto.dimension ?? null,
    axes: dto.dimension ? (dto.axes ?? []) : [],
    asksCertainty: dto.asksCertainty ?? false,
    allowsUnknown: dto.allowsUnknown ?? false,
    allowsNotApplicable: dto.allowsNotApplicable ?? false,
    factCode: dto.factCode ?? null,
    factPrompt: dto.factCode ? dto.factPrompt || null : null,
    options: dto.options.map((option) => ({
      text: option.text,
      value: option.value,
      evidence: option.evidence ?? null,
      scores: option.scores ?? [],
    })),
  };
}

function fromQuestion(question: QuestionnaireQuestion): QuestionWrite {
  return {
    code: question.code,
    text: question.text,
    type: question.type,
    helpText: question.helpText,
    required: question.required,
    maxLength: question.maxLength,
    allowsVoice: question.allowsVoice,
    dimension: question.dimension,
    axes: question.axes,
    asksCertainty: question.asksCertainty,
    allowsUnknown: question.allowsUnknown,
    allowsNotApplicable: question.allowsNotApplicable,
    factCode: question.factCode,
    factPrompt: question.factPrompt,
    options: question.options.map(({ text, value, evidence, scores }) => ({
      text,
      value,
      evidence,
      scores,
    })),
  };
}

/** Campos propios de la pregunta (sin opciones ni ejes). */
function questionFields(question: QuestionWrite) {
  return {
    code: question.code,
    text: question.text,
    type: question.type,
    helpText: question.helpText,
    required: question.required,
    maxLength: question.maxLength,
    allowsVoice: question.allowsVoice,
    dimension: question.dimension ?? null,
    asksCertainty: question.asksCertainty,
    allowsUnknown: question.allowsUnknown,
    allowsNotApplicable: question.allowsNotApplicable,
    factCode: question.factCode ?? null,
    factPrompt: question.factPrompt ?? null,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * Versiones del cuestionario por familia. Un borrador es editable; una versión
 * publicada es inmutable (el servicio lo valida y un trigger lo garantiza en la
 * base). Toda escritura sobre un borrador lo bloquea primero (`lockDraft`), así
 * que no se cruza con una publicación simultánea.
 */
@Injectable()
export class QuestionnaireVersionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: RulesService,
  ) {}

  async list({
    page,
    pageSize,
    family,
    status,
  }: ListParams): Promise<QuestionnaireVersionsPage> {
    const where: Prisma.QuestionnaireVersionWhereInput = { family, status };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.questionnaireVersion.findMany({
        where,
        select: { ...VERSION_FIELDS, _count: { select: { questions: true } } },
        orderBy: [{ family: 'asc' }, { versionNumber: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.questionnaireVersion.count({ where }),
    ]);

    const data = rows.map(({ _count, ...version }) => ({
      ...version,
      questionCount: _count.questions,
    }));
    return { data, total, page, pageSize };
  }

  async findOne(id: string): Promise<QuestionnaireVersionDetail> {
    const version = await this.prisma.questionnaireVersion.findUnique({
      where: { id },
      select: VERSION_DETAIL_SELECT,
    });
    if (!version) throw this.versionNotFound(id);
    return toVersionDetail(version);
  }

  /**
   * Borrador nuevo. Con `sourceVersionId`, clona esa versión publicada de la
   * familia, aunque sea de prueba (el borrador hereda la marca). Sin ella,
   * copia la última versión oficial publicada: las de prueba no se copian solas,
   * así el cuestionario oficial no hereda contenido de prueba sin pedirlo.
   */
  async createDraft(
    family: DiagnosticFamily,
    requesterId: string,
    sourceVersionId?: string,
  ): Promise<QuestionnaireVersionDetail> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const draft = await tx.questionnaireVersion.findFirst({
          where: { family, status: QuestionnaireVersionStatus.DRAFT },
          select: { id: true },
        });
        if (draft) throw this.draftExists(family);

        const [last, source] = await Promise.all([
          tx.questionnaireVersion.aggregate({
            where: { family },
            _max: { versionNumber: true },
          }),
          tx.questionnaireVersion.findFirst({
            where: sourceVersionId
              ? { id: sourceVersionId }
              : {
                  family,
                  status: QuestionnaireVersionStatus.PUBLISHED,
                  isSample: false,
                },
            orderBy: { versionNumber: 'desc' },
            select: {
              family: true,
              status: true,
              isSample: true,
              questions: { select: QUESTION_EDITOR_SELECT },
            },
          }),
        ]);
        if (sourceVersionId) {
          this.assertCloneSource(sourceVersionId, family, source);
        }

        const created = await tx.questionnaireVersion.create({
          data: {
            family,
            versionNumber: (last._max.versionNumber ?? 0) + 1,
            isSample: sourceVersionId ? source!.isSample : false,
            createdById: requesterId,
          },
          select: { id: true },
        });
        // Una por una: el puntaje de las opciones necesita sus ids.
        for (const question of source?.questions ?? []) {
          await this.createQuestion(
            tx,
            created.id,
            fromQuestion(toQuestion(question)),
            question.position,
          );
        }
        return this.versionDetail(tx, created.id);
      });
    } catch (error) {
      // Otra petición creó el borrador entre la consulta y el insert: el índice
      // único parcial de la base lo rechaza.
      if (isUniqueViolation(error)) throw this.draftExists(family);
      throw error;
    }
  }

  /**
   * Descarta un borrador con sus preguntas. Una versión publicada no se borra
   * nunca (409; el trigger de la base también lo impide), ni tampoco puede
   * tenerla un diagnóstico, que solo apunta a versiones publicadas.
   */
  async deleteDraft(versionId: string, requesterId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockDraft(tx, versionId);
      const version = await tx.questionnaireVersion.findUniqueOrThrow({
        where: { id: versionId },
        select: {
          family: true,
          versionNumber: true,
          _count: { select: { questions: true } },
        },
      });
      // Opciones, ejes y puntos caen en cascada con cada pregunta.
      await tx.question.deleteMany({
        where: { questionnaireVersionId: versionId },
      });
      await tx.questionnaireVersion.delete({ where: { id: versionId } });
      await this.audit.record(
        {
          actorType: AuditActorType.PANEL_USER,
          actorId: requesterId,
          action: 'QUESTIONNAIRE_DRAFT_DELETED',
          entity: 'QuestionnaireVersion',
          entityId: versionId,
          data: {
            family: version.family,
            versionNumber: version.versionNumber,
            questionCount: version._count.questions,
          },
        },
        tx,
      );
    });
  }

  async addQuestion(
    versionId: string,
    dto: QuestionDto,
    requesterId: string,
  ): Promise<QuestionnaireQuestion> {
    this.assertValidQuestion(dto);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDraft(tx, versionId);
        const count = await tx.question.count({
          where: { questionnaireVersionId: versionId },
        });
        if (count >= MAX_QUESTIONS_PER_VERSION) {
          throw new ConflictException(
            `La versión ya tiene el máximo de ${MAX_QUESTIONS_PER_VERSION} preguntas.`,
          );
        }
        const question = await this.createQuestion(
          tx,
          versionId,
          fromDto(dto),
          count,
        );
        await this.recordQuestionEvent(
          tx,
          'QUESTION_CREATED',
          versionId,
          question,
          requesterId,
        );
        return question;
      });
    } catch (error) {
      throw this.mapCodeConflict(error, dto.code);
    }
  }

  /** Reemplaza la pregunta completa, opciones incluidas, en una sola operación. */
  async updateQuestion(
    versionId: string,
    questionId: string,
    dto: QuestionDto,
    requesterId: string,
  ): Promise<QuestionnaireQuestion> {
    this.assertValidQuestion(dto);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockDraft(tx, versionId);
        await this.assertQuestionInVersion(tx, versionId, questionId);
        const question = await this.replaceQuestion(
          tx,
          questionId,
          fromDto(dto),
        );
        await this.recordQuestionEvent(
          tx,
          'QUESTION_UPDATED',
          versionId,
          question,
          requesterId,
        );
        return question;
      });
    } catch (error) {
      throw this.mapCodeConflict(error, dto.code);
    }
  }

  async deleteQuestion(
    versionId: string,
    questionId: string,
    requesterId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockDraft(tx, versionId);
      const question = await this.assertQuestionInVersion(
        tx,
        versionId,
        questionId,
      );
      await tx.question.delete({ where: { id: questionId } });
      // Cierra el hueco: las posiciones quedan siempre 0..n-1.
      await tx.$executeRaw`
        UPDATE questions AS q SET position = r.rn - 1
        FROM (
          SELECT id, ROW_NUMBER() OVER (ORDER BY position, id) AS rn
          FROM questions WHERE questionnaire_version_id = ${versionId}
        ) AS r
        WHERE q.id = r.id AND q.position <> r.rn - 1
      `;
      await this.recordQuestionEvent(
        tx,
        'QUESTION_DELETED',
        versionId,
        question,
        requesterId,
      );
    });
  }

  /** Recibe todas las preguntas de la versión en el orden nuevo. */
  async reorderQuestions(
    versionId: string,
    questionIds: string[],
  ): Promise<QuestionnaireVersionDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDraft(tx, versionId);
      const current = await tx.question.findMany({
        where: { questionnaireVersionId: versionId },
        select: { id: true },
      });
      const known = new Set(current.map(({ id }) => id));
      if (
        questionIds.length !== known.size ||
        questionIds.some((id) => !known.has(id))
      ) {
        throw new BadRequestException({
          message:
            'El orden debe incluir cada pregunta de la versión exactamente una vez.',
          code: VALIDATION_FAILED_CODE,
          errors: [
            {
              field: 'questionIds',
              message:
                'El orden debe incluir cada pregunta de la versión exactamente una vez.',
            },
          ],
        });
      }
      await tx.$executeRaw`
        UPDATE questions AS q SET position = o.ord - 1
        FROM unnest(${questionIds}::text[]) WITH ORDINALITY AS o(id, ord)
        WHERE q.id = o.id AND q.questionnaire_version_id = ${versionId}
      `;
      return this.versionDetail(tx, versionId);
    });
  }

  /**
   * Publica el borrador si está completo; si no, 409 con lo que le falta. Si
   * solo le falta el puntaje (PF-98), 422 con el detalle por pregunta.
   */
  async publish(
    versionId: string,
    requesterId: string,
  ): Promise<QuestionnaireVersionDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockDraft(tx, versionId);
      const { family, questions: rows } =
        await tx.questionnaireVersion.findUniqueOrThrow({
          where: { id: versionId },
          select: {
            family: true,
            questions: {
              select: QUESTION_EDITOR_SELECT,
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
            },
          },
        });
      const questions: QuestionShape[] = rows.map(toQuestion);
      const issues = publicationIssues(questions);
      if (issues.length > 0) {
        throw new ConflictException({
          message: 'La versión no se puede publicar todavía.',
          code: VERSION_INCOMPLETE,
          errors: issues,
        });
      }
      const scoring = scoringIssues(
        family,
        questions,
        await this.rules.getActiveWeights(tx),
      );
      if (scoring.length > 0) {
        throw new UnprocessableEntityException({
          message: 'El puntaje de la versión está incompleto.',
          code: SCORING_INCOMPLETE,
          errors: scoring,
        });
      }

      const version = toVersionDetail(
        await tx.questionnaireVersion.update({
          where: { id: versionId },
          data: {
            status: QuestionnaireVersionStatus.PUBLISHED,
            publishedAt: new Date(),
            publishedById: requesterId,
          },
          select: VERSION_DETAIL_SELECT,
        }),
      );
      await this.audit.record(
        {
          actorType: AuditActorType.PANEL_USER,
          actorId: requesterId,
          action: 'QUESTIONNAIRE_VERSION_PUBLISHED',
          entity: 'QuestionnaireVersion',
          entityId: versionId,
          data: {
            family: version.family,
            versionNumber: version.versionNumber,
            questionCount: questions.length,
          },
        },
        tx,
      );
      return version;
    });
  }

  /**
   * Crea la pregunta con sus opciones y ejes, y después los puntos de cada
   * opción (necesitan el id de la opción). La dimensión va primero: la base no
   * deja ejes ni evidencia en una pregunta sin dimensión.
   */
  private async createQuestion(
    tx: Prisma.TransactionClient,
    versionId: string,
    question: QuestionWrite,
    position: number,
  ): Promise<QuestionnaireQuestion> {
    const created = await tx.question.create({
      data: {
        ...questionFields(question),
        questionnaireVersionId: versionId,
        position,
        axes: { create: question.axes.map((axis) => ({ axis })) },
        options: {
          create: question.options.map((option, i) => ({
            text: option.text,
            value: option.value,
            evidence: option.evidence ?? null,
            position: i,
          })),
        },
      },
      select: { id: true },
    });
    await this.createScores(tx, created.id, question);
    return this.questionDetail(tx, created.id);
  }

  /**
   * Reemplaza la pregunta completa. Primero quita opciones (con sus puntos) y
   * ejes, así la base acepta cambiar la dimensión o el tipo.
   */
  private async replaceQuestion(
    tx: Prisma.TransactionClient,
    questionId: string,
    question: QuestionWrite,
  ): Promise<QuestionnaireQuestion> {
    await tx.answerOption.deleteMany({ where: { questionId } });
    await tx.questionAxis.deleteMany({ where: { questionId } });
    await tx.question.update({
      where: { id: questionId },
      data: {
        ...questionFields(question),
        axes: { create: question.axes.map((axis) => ({ axis })) },
        options: {
          create: question.options.map((option, i) => ({
            text: option.text,
            value: option.value,
            evidence: option.evidence ?? null,
            position: i,
          })),
        },
      },
      select: { id: true },
    });
    await this.createScores(tx, questionId, question);
    return this.questionDetail(tx, questionId);
  }

  private async createScores(
    tx: Prisma.TransactionClient,
    questionId: string,
    question: QuestionWrite,
  ): Promise<void> {
    const scored = question.options.filter((o) => o.scores.length > 0);
    if (scored.length === 0) return;
    const options = await tx.answerOption.findMany({
      where: { questionId },
      select: { id: true, value: true },
    });
    const idByValue = new Map(options.map(({ id, value }) => [value, id]));
    await tx.answerOptionScore.createMany({
      data: scored.flatMap((option) =>
        option.scores.map(({ axis, points }) => ({
          answerOptionId: idByValue.get(option.value)!,
          questionId,
          axis,
          points,
        })),
      ),
    });
  }

  private async questionDetail(
    tx: Prisma.TransactionClient,
    questionId: string,
  ): Promise<QuestionnaireQuestion> {
    return toQuestion(
      await tx.question.findUniqueOrThrow({
        where: { id: questionId },
        select: QUESTION_EDITOR_SELECT,
      }),
    );
  }

  private async versionDetail(
    tx: Prisma.TransactionClient,
    versionId: string,
  ): Promise<QuestionnaireVersionDetail> {
    return toVersionDetail(
      await tx.questionnaireVersion.findUniqueOrThrow({
        where: { id: versionId },
        select: VERSION_DETAIL_SELECT,
      }),
    );
  }

  /**
   * Bloquea la versión hasta el fin de la transacción y exige que sea un
   * borrador. Con el bloqueo, editar y publicar a la vez se ordenan: la
   * publicación valida exactamente lo que queda publicado.
   */
  private async lockDraft(
    tx: Prisma.TransactionClient,
    versionId: string,
  ): Promise<void> {
    const [version] = await tx.$queryRaw<{ status: string }[]>`
      SELECT status FROM questionnaire_versions WHERE id = ${versionId} FOR UPDATE
    `;
    if (!version) throw this.versionNotFound(versionId);
    if (version.status !== QuestionnaireVersionStatus.DRAFT) {
      throw new ConflictException({
        message: 'La versión está publicada y no se puede modificar.',
        code: VERSION_PUBLISHED,
      });
    }
  }

  private async assertQuestionInVersion(
    tx: Prisma.TransactionClient,
    versionId: string,
    questionId: string,
  ): Promise<{ id: string; code: string }> {
    const question = await tx.question.findFirst({
      where: { id: questionId, questionnaireVersionId: versionId },
      select: { id: true, code: true },
    });
    if (!question) {
      throw new NotFoundException(
        `Pregunta ${questionId} no encontrada en la versión ${versionId}`,
      );
    }
    return question;
  }

  /** Solo se clona una versión publicada de la misma familia. */
  private assertCloneSource(
    sourceVersionId: string,
    family: DiagnosticFamily,
    source: { family: DiagnosticFamily; status: string } | null,
  ): void {
    // Un campo del cuerpo: si no existe, 400 como los otros casos, no 404.
    const message = !source
      ? 'La versión a clonar no existe.'
      : source.family !== family
        ? `La versión a clonar es de otra familia (${source.family}).`
        : source.status !== QuestionnaireVersionStatus.PUBLISHED
          ? 'Solo se puede clonar una versión publicada.'
          : null;
    if (message) {
      throw new BadRequestException({
        message,
        code: VALIDATION_FAILED_CODE,
        errors: [{ field: 'sourceVersionId', message }],
      });
    }
  }

  private assertValidQuestion(dto: QuestionDto): void {
    const errors = questionIssues(dto);
    if (errors.length > 0) {
      throw new BadRequestException({
        message: errors.map(({ message }) => message),
        code: VALIDATION_FAILED_CODE,
        errors,
      });
    }
  }

  /** En la misma transacción: el contenido publicado sale de estos cambios. */
  private recordQuestionEvent(
    tx: Prisma.TransactionClient,
    action: string,
    versionId: string,
    question: { id: string; code: string },
    requesterId: string,
  ) {
    return this.audit.record(
      {
        actorType: AuditActorType.PANEL_USER,
        actorId: requesterId,
        action,
        entity: 'Question',
        entityId: question.id,
        data: { questionnaireVersionId: versionId, code: question.code },
      },
      tx,
    );
  }

  private mapCodeConflict(error: unknown, code: string): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictException({
        message: `Ya existe una pregunta con el código ${code} en esta versión.`,
        code: DUPLICATE_QUESTION_CODE,
      });
    }
    return error;
  }

  private versionNotFound(id: string) {
    return new NotFoundException(`Versión de cuestionario ${id} no encontrada`);
  }

  private draftExists(family: DiagnosticFamily) {
    return new ConflictException({
      message: `Ya existe un borrador para la familia ${family}.`,
      code: DRAFT_ALREADY_EXISTS,
    });
  }
}
