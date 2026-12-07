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
  RuleSetVersionStatus,
} from '../../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { VALIDATION_FAILED_CODE } from '../common/problem-details';
import { PrismaService } from '../prisma/prisma.service';
import { activationIssues, weightKey, type Weight } from './rule-set-catalog';

/** Códigos propios de este módulo (catálogo en `docs/errores.md`). */
export const RULE_SET_DRAFT_EXISTS = 'RULE_SET_DRAFT_EXISTS';
export const RULE_SET_VERSION_NOT_DRAFT = 'RULE_SET_VERSION_NOT_DRAFT';
export const RULE_SET_VERSION_INVALID = 'RULE_SET_VERSION_INVALID';

const ENTITY = 'RuleSetVersion';
const USER_SELECT = { select: { id: true, name: true } } as const;

const VERSION_FIELDS = {
  id: true,
  number: true,
  status: true,
  isSample: true,
  createdBy: USER_SELECT,
  createdAt: true,
  activatedBy: USER_SELECT,
  activatedAt: true,
  retiredAt: true,
  updatedAt: true,
} satisfies Prisma.RuleSetVersionSelect;

const WEIGHT_SELECT = {
  select: { profile: true, dimension: true, axis: true, value: true },
  // El orden de los enums en la base es el del catálogo.
  orderBy: [{ profile: 'asc' }, { axis: 'asc' }, { dimension: 'asc' }],
} satisfies Prisma.RuleSetVersion$weightsArgs;

const VERSION_DETAIL_SELECT = {
  ...VERSION_FIELDS,
  weights: WEIGHT_SELECT,
} satisfies Prisma.RuleSetVersionSelect;

export type RuleSetVersionDetail = Prisma.RuleSetVersionGetPayload<{
  select: typeof VERSION_DETAIL_SELECT;
}>;
export type RuleSetVersionSummary = Prisma.RuleSetVersionGetPayload<{
  select: typeof VERSION_FIELDS;
}> & { weightCount: number };

export interface RuleSetVersionsPage {
  data: RuleSetVersionSummary[];
  total: number;
  page: number;
  pageSize: number;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * Versiones de las reglas del motor y sus pesos (PF-96). Un borrador se edita,
 * se descarta o se activa; activar retira la versión activa en la misma
 * transacción. Una versión activa o retirada no cambia (también lo garantiza un
 * trigger en la base). Activar no recalcula nada: el próximo cálculo usa la
 * versión activa y registra cuál fue.
 *
 * Los pesos son metodología confidencial: solo los lee el panel. La bitácora
 * registra quién y qué versión, no los valores (quedan en la versión, que es
 * inmutable una vez activada).
 */
@Injectable()
export class RulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  getActiveVersion() {
    return this.prisma.ruleSetVersion.findFirst({
      where: { status: RuleSetVersionStatus.ACTIVE },
      select: { id: true, number: true },
    });
  }

  /**
   * Pesos de la versión activa (vacío si no hay versión activa o no tiene
   * pesos). Con `tx`, dentro de la transacción de quien pregunta.
   */
  async getActiveWeights(tx?: Prisma.TransactionClient): Promise<Weight[]> {
    const active = await (tx ?? this.prisma).ruleSetVersion.findFirst({
      where: { status: RuleSetVersionStatus.ACTIVE },
      select: { weights: WEIGHT_SELECT },
    });
    return active?.weights ?? [];
  }

  /**
   * Número y pesos de la versión activa en una sola lectura (PF-97): el motor
   * calcula con esos pesos y registra ese número, aunque otra versión se
   * active mientras tanto. `null` si no hay versión activa.
   */
  async getActiveVersionWithWeights(): Promise<{
    number: number;
    weights: Weight[];
  } | null> {
    return this.prisma.ruleSetVersion.findFirst({
      where: { status: RuleSetVersionStatus.ACTIVE },
      select: { number: true, weights: WEIGHT_SELECT },
    });
  }

  /**
   * Activa una versión sin pesos a nombre del sistema si no hay ninguna activa.
   * Solo para el adapter simulado, que no se admite en producción: así un
   * ambiente recién creado puede calcular sin pasar por el panel.
   */
  async ensureSystemActiveVersion(): Promise<number | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const active = await tx.ruleSetVersion.findFirst({
          where: { status: RuleSetVersionStatus.ACTIVE },
          select: { id: true },
        });
        if (active) return null;
        const version = await tx.ruleSetVersion.create({
          data: {
            status: RuleSetVersionStatus.ACTIVE,
            activatedAt: new Date(),
          },
          select: { id: true, number: true },
        });
        await this.audit.record(
          {
            actorType: AuditActorType.SYSTEM,
            action: 'RULE_SET_VERSION_ACTIVATED',
            entity: ENTITY,
            entityId: version.id,
            data: { number: version.number, simulated: true },
          },
          tx,
        );
        return version.number;
      });
    } catch (error) {
      // Otra instancia la activó al mismo tiempo.
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async list({
    page,
    pageSize,
  }: {
    page: number;
    pageSize: number;
  }): Promise<RuleSetVersionsPage> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.ruleSetVersion.findMany({
        select: { ...VERSION_FIELDS, _count: { select: { weights: true } } },
        orderBy: { number: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.ruleSetVersion.count(),
    ]);
    const data = rows.map(({ _count, ...version }) => ({
      ...version,
      weightCount: _count.weights,
    }));
    return { data, total, page, pageSize };
  }

  async findOne(number: number): Promise<RuleSetVersionDetail> {
    const version = await this.prisma.ruleSetVersion.findUnique({
      where: { number },
      select: VERSION_DETAIL_SELECT,
    });
    if (!version) throw this.versionNotFound(number);
    return version;
  }

  /** Borrador nuevo con los pesos de la versión activa (si la hay). */
  async createDraft(requesterId: string): Promise<RuleSetVersionDetail> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const draft = await tx.ruleSetVersion.findFirst({
          where: { status: RuleSetVersionStatus.DRAFT },
          select: { id: true },
        });
        if (draft) throw this.draftExists();

        const active = await tx.ruleSetVersion.findFirst({
          where: { status: RuleSetVersionStatus.ACTIVE },
          select: { number: true, weights: WEIGHT_SELECT },
        });
        const version = await tx.ruleSetVersion.create({
          data: {
            createdById: requesterId,
            weights: { createMany: { data: active?.weights ?? [] } },
          },
          select: VERSION_DETAIL_SELECT,
        });
        await this.audit.record(
          {
            actorType: AuditActorType.PANEL_USER,
            actorId: requesterId,
            action: 'RULE_SET_DRAFT_CREATED',
            entity: ENTITY,
            entityId: version.id,
            data: {
              number: version.number,
              copiedFrom: active?.number ?? null,
            },
          },
          tx,
        );
        return version;
      });
    } catch (error) {
      // Otra petición creó el borrador entre la consulta y el insert: el índice
      // único parcial de la base lo rechaza.
      if (isUniqueViolation(error)) throw this.draftExists();
      throw error;
    }
  }

  /** Reemplaza todos los pesos del borrador. Puede quedar incompleto. */
  async replaceWeights(
    number: number,
    weights: Weight[],
    requesterId: string,
  ): Promise<RuleSetVersionDetail> {
    this.assertNoDuplicates(weights);
    return this.prisma.$transaction(async (tx) => {
      const id = await this.lockDraft(tx, number);
      await tx.ruleSetWeight.deleteMany({ where: { ruleSetVersionId: id } });
      await tx.ruleSetWeight.createMany({
        data: weights.map(({ profile, dimension, axis, value }) => ({
          ruleSetVersionId: id,
          profile,
          dimension,
          axis,
          value,
        })),
      });
      const version = await tx.ruleSetVersion.update({
        where: { id },
        // Marca la edición aunque solo cambien los pesos.
        data: { updatedAt: new Date() },
        select: VERSION_DETAIL_SELECT,
      });
      await this.audit.record(
        {
          actorType: AuditActorType.PANEL_USER,
          actorId: requesterId,
          action: 'RULE_SET_WEIGHTS_UPDATED',
          entity: ENTITY,
          entityId: id,
          data: { number, weightCount: weights.length },
        },
        tx,
      );
      return version;
    });
  }

  async discardDraft(number: number, requesterId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const id = await this.lockDraft(tx, number);
      await tx.ruleSetWeight.deleteMany({ where: { ruleSetVersionId: id } });
      await tx.ruleSetVersion.delete({ where: { id } });
      await this.audit.record(
        {
          actorType: AuditActorType.PANEL_USER,
          actorId: requesterId,
          action: 'RULE_SET_DRAFT_DISCARDED',
          entity: ENTITY,
          entityId: id,
          data: { number },
        },
        tx,
      );
    });
  }

  /**
   * Activa el borrador si sus pesos están completos y cada perfil y eje suma
   * 100; si no, 422 con el detalle. Retira la versión activa en la misma
   * transacción. No recalcula ningún diagnóstico.
   */
  async activate(
    number: number,
    requesterId: string,
  ): Promise<RuleSetVersionDetail> {
    return this.prisma.$transaction(async (tx) => {
      const id = await this.lockDraft(tx, number);
      const weights = await tx.ruleSetWeight.findMany({
        where: { ruleSetVersionId: id },
        select: { profile: true, dimension: true, axis: true, value: true },
      });
      const issues = activationIssues(weights);
      if (issues.length > 0) {
        throw new UnprocessableEntityException({
          message: 'El borrador no se puede activar todavía.',
          code: RULE_SET_VERSION_INVALID,
          errors: issues,
        });
      }

      const now = new Date();
      // Bloquea la activa: dos activaciones simultáneas se ordenan aquí.
      const [previous] = await tx.$queryRaw<{ id: string; number: number }[]>`
        SELECT id, number FROM rule_set_versions WHERE status = 'ACTIVE' FOR UPDATE
      `;
      if (previous) {
        await tx.ruleSetVersion.update({
          where: { id: previous.id },
          data: { status: RuleSetVersionStatus.RETIRED, retiredAt: now },
        });
      }
      const version = await tx.ruleSetVersion.update({
        where: { id },
        data: {
          status: RuleSetVersionStatus.ACTIVE,
          activatedAt: now,
          activatedById: requesterId,
        },
        select: VERSION_DETAIL_SELECT,
      });
      await this.audit.record(
        {
          actorType: AuditActorType.PANEL_USER,
          actorId: requesterId,
          action: 'RULE_SET_VERSION_ACTIVATED',
          entity: ENTITY,
          entityId: id,
          data: { number, retired: previous?.number ?? null },
        },
        tx,
      );
      return version;
    });
  }

  /**
   * Bloquea la versión hasta el fin de la transacción y exige que sea un
   * borrador. Así editar, descartar y activar a la vez se ordenan: se activa
   * exactamente lo que se validó.
   */
  private async lockDraft(
    tx: Prisma.TransactionClient,
    number: number,
  ): Promise<string> {
    const [version] = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status::text AS status FROM rule_set_versions WHERE number = ${number} FOR UPDATE
    `;
    if (!version) throw this.versionNotFound(number);
    if (version.status !== RuleSetVersionStatus.DRAFT) {
      throw new ConflictException({
        message:
          'La versión no es un borrador: una versión activa o retirada no se modifica.',
        code: RULE_SET_VERSION_NOT_DRAFT,
      });
    }
    return version.id;
  }

  private assertNoDuplicates(weights: Weight[]): void {
    const seen = new Set<string>();
    const errors: { field: string; message: string }[] = [];
    for (const weight of weights) {
      const key = weightKey(weight);
      if (seen.has(key)) {
        errors.push({ field: key, message: `El peso ${key} viene repetido.` });
      }
      seen.add(key);
    }
    if (errors.length > 0) {
      throw new BadRequestException({
        message: errors.map(({ message }) => message),
        code: VALIDATION_FAILED_CODE,
        errors,
      });
    }
  }

  private draftExists() {
    return new ConflictException({
      message:
        'Ya hay un borrador de pesos abierto: actívalo o descártalo antes de crear otro.',
      code: RULE_SET_DRAFT_EXISTS,
    });
  }

  private versionNotFound(number: number) {
    return new NotFoundException(`Versión de reglas ${number} no encontrada`);
  }
}
