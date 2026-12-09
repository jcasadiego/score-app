import {
  BadGatewayException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  AuditActorType,
  DiagnosticFamily,
  DiagnosticStatus,
  MarketDataErrorCode,
  MarketDataRequestStatus,
  ReviewStatus,
} from '../../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { DIAGNOSTIC_NOT_COMPLETED } from '../calculations/calculations.service';
import {
  MARKET_DATA_DISABLED,
  MARKET_DATA_FROZEN,
  MARKET_DATA_NO_IDENTIFIERS,
  MARKET_DATA_PROVIDER_ERROR,
  MARKET_DATA_PROVIDER_UNAVAILABLE,
  MARKET_DATA_REFRESH_IN_PROGRESS,
  MARKET_DATA_REFRESH_TOO_SOON,
} from './market-data-codes';
import {
  MARKET_DATA_ADAPTER,
  MarketDataAdapter,
  MarketDataAdapterError,
  MarketDataResult,
  MarketIdentifier,
} from './market-data.port';
import { extractMarketIdentifiers } from './market-identifiers';

/** Espera mínima entre dos consultas del mismo diagnóstico. */
export const MIN_REFRESH_INTERVAL_MS = 10 * 60_000;
/** Cuánto se espera al proveedor antes de darlo por caído. */
export const PROVIDER_TIMEOUT_MS = 30_000;
/**
 * Una consulta `RUNNING` más vieja que esto quedó colgada (el proceso murió a
 * mitad de camino): la siguiente la cierra como `ABANDONED`.
 */
export const LEASE_MS = 2 * 60_000;

/** El 429 de refrescar antes de tiempo, con cuánto falta para poder hacerlo. */
export class MarketDataRefreshTooSoonException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super(
      {
        message:
          'Los datos de mercado se consultaron hace poco. Espera unos minutos para volver a consultarlos.',
        code: MARKET_DATA_REFRESH_TOO_SOON,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

class ProviderTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderTimeoutError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const SNAPSHOT_SELECT = {
  id: true,
  provider: true,
  simulated: true,
  fetchedAt: true,
  identifiers: {
    select: { kind: true, externalId: true },
    orderBy: [{ kind: 'asc' }, { externalId: 'asc' }],
  },
  metrics: {
    select: {
      code: true,
      value: true,
      points: {
        select: { observedAt: true, value: true },
        orderBy: { observedAt: 'asc' },
      },
    },
    orderBy: { code: 'asc' },
  },
  rankings: {
    select: {
      kind: true,
      position: true,
      name: true,
      countryCode: true,
      value: true,
    },
    orderBy: [{ kind: 'asc' }, { position: 'asc' }],
  },
} satisfies Prisma.MarketDataSnapshotSelect;

type SnapshotRow = Prisma.MarketDataSnapshotGetPayload<{
  select: typeof SNAPSHOT_SELECT;
}>;

/** BigInt no viaja en JSON; las cifras de mercado caben de sobra en un number. */
function toView(snapshot: SnapshotRow) {
  return {
    ...snapshot,
    metrics: snapshot.metrics.map((metric) => ({
      code: metric.code,
      value: Number(metric.value),
      points: metric.points.map((point) => ({
        observedAt: point.observedAt,
        value: Number(point.value),
      })),
    })),
    rankings: snapshot.rankings.map((entry) => ({
      ...entry,
      value: entry.value === null ? null : Number(entry.value),
    })),
  };
}

const ERROR_FROM_ADAPTER: Record<
  MarketDataAdapterError['code'],
  MarketDataErrorCode
> = {
  PROVIDER_ERROR: MarketDataErrorCode.PROVIDER_ERROR,
  UNAVAILABLE: MarketDataErrorCode.UNAVAILABLE,
  TIMEOUT: MarketDataErrorCode.TIMEOUT,
};

/**
 * Datos de mercado de contraste (PF-114). Solo los ve el panel: no entran al
 * motor, a las alertas ni a la IA del informe, y nunca pasan por el log ni la
 * bitácora. La primera consulta y cada refresco los pide una persona; nada se
 * consulta al abrir el caso. La instantánea se congela cuando la revisión está
 * aprobada (fecha de corte del caso) y vuelve a admitir refrescos si se reabre.
 */
@Injectable()
export class MarketDataService {
  private readonly logger = new Logger(MarketDataService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MARKET_DATA_ADAPTER)
    private readonly adapter: MarketDataAdapter | null,
  ) {}

  /** La instantánea y lo que el panel necesita para mostrar el botón. */
  async get(diagnosticId: string) {
    const diagnostic = await this.prisma.diagnostic.findUnique({
      where: { id: diagnosticId },
      select: {
        status: true,
        review: { select: { status: true } },
        externalLinks: { select: { platform: true, url: true } },
        marketDataSnapshot: { select: SNAPSHOT_SELECT },
        marketDataRequests: {
          select: { status: true, errorCode: true, startedAt: true },
          orderBy: { startedAt: 'desc' },
          take: 1,
        },
      },
    });
    if (!diagnostic) throw this.diagnosticNotFound(diagnosticId);
    if (!this.adapter) return { enabled: false as const };

    const [lastRequest] = diagnostic.marketDataRequests;
    const frozen = diagnostic.review?.status === ReviewStatus.APPROVED;
    return {
      enabled: true as const,
      simulated: this.adapter.simulated,
      frozen,
      completed: diagnostic.status === DiagnosticStatus.COMPLETED,
      hasIdentifiers:
        extractMarketIdentifiers(diagnostic.externalLinks).length > 0,
      refreshAvailableAt: this.refreshAvailableAt(lastRequest),
      lastRequest: lastRequest ?? null,
      snapshot: diagnostic.marketDataSnapshot
        ? toView(diagnostic.marketDataSnapshot)
        : null,
    };
  }

  /**
   * Consulta al proveedor y reemplaza la instantánea. La consulta corre fuera
   * de toda transacción: la base solo se bloquea para reservarla y para
   * guardar el resultado.
   */
  async refresh(diagnosticId: string, userId: string) {
    const adapter = this.adapter;
    if (!adapter) {
      throw new ServiceUnavailableException({
        message: 'Los datos de mercado están desactivados.',
        code: MARKET_DATA_DISABLED,
      });
    }

    const { request, family, identifiers } = await this.claim(
      diagnosticId,
      userId,
      adapter,
    );

    const fetchedAt = new Date();
    let result: MarketDataResult;
    try {
      result = await withTimeout(
        adapter.fetch({ family, identifiers, asOf: fetchedAt }),
        PROVIDER_TIMEOUT_MS,
      );
    } catch (error) {
      const code =
        error instanceof ProviderTimeoutError
          ? MarketDataErrorCode.TIMEOUT
          : error instanceof MarketDataAdapterError
            ? ERROR_FROM_ADAPTER[error.code]
            : MarketDataErrorCode.PROVIDER_ERROR;
      // Solo el código: la respuesta del proveedor no va al log.
      this.logger.warn(
        `Falló la consulta de datos de mercado ${request.id}: ${code}`,
      );
      await this.markFailed(request.id, userId, diagnosticId, code);
      throw code === MarketDataErrorCode.PROVIDER_ERROR
        ? new BadGatewayException({
            message:
              'El proveedor de datos de mercado respondió con un error. El caso sigue disponible; prueba más tarde.',
            code: MARKET_DATA_PROVIDER_ERROR,
          })
        : new ServiceUnavailableException({
            message:
              'El proveedor de datos de mercado no está disponible. El caso sigue disponible; prueba más tarde.',
            code: MARKET_DATA_PROVIDER_UNAVAILABLE,
          });
    }

    try {
      await this.save(diagnosticId, userId, request.id, adapter, {
        fetchedAt,
        identifiers,
        result,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Datos que la base rechaza (un CHECK): la consulta no queda colgada.
      this.logger.warn(
        `No se pudo guardar la consulta de datos de mercado ${request.id}: ${error instanceof Error ? error.name : 'desconocido'}`,
      );
      await this.markFailed(
        request.id,
        userId,
        diagnosticId,
        MarketDataErrorCode.INVALID_DATA,
      );
      throw new BadGatewayException({
        message:
          'El proveedor de datos de mercado devolvió datos que no se pudieron guardar. El caso sigue disponible.',
        code: MARKET_DATA_PROVIDER_ERROR,
      });
    }
    return this.get(diagnosticId);
  }

  private markFailed(
    requestId: string,
    userId: string,
    diagnosticId: string,
    code: MarketDataErrorCode,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.marketDataRequest.update({
        where: { id: requestId },
        data: {
          status: MarketDataRequestStatus.FAILED,
          errorCode: code,
          finishedAt: new Date(),
        },
      });
      await this.recordAudit(tx, userId, diagnosticId, {
        requestId,
        outcome: 'FAILED',
        errorCode: code,
      });
    });
  }

  /** Reserva la consulta: valida el estado y crea la `RUNNING`. */
  private async claim(
    diagnosticId: string,
    userId: string,
    adapter: MarketDataAdapter,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Serializa dos refrescos del mismo caso.
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM diagnostics WHERE id = ${diagnosticId} FOR UPDATE
      `;
      if (!locked) throw this.diagnosticNotFound(diagnosticId);
      const diagnostic = await tx.diagnostic.findUniqueOrThrow({
        where: { id: diagnosticId },
        select: {
          status: true,
          questionnaireVersion: { select: { family: true } },
          review: { select: { status: true } },
          externalLinks: { select: { platform: true, url: true } },
        },
      });
      if (diagnostic.status !== DiagnosticStatus.COMPLETED) {
        throw new ConflictException({
          message:
            'Los datos de mercado se consultan cuando el cliente ya envió el diagnóstico.',
          code: DIAGNOSTIC_NOT_COMPLETED,
        });
      }
      this.assertNotFrozen(diagnostic.review?.status);

      const now = new Date();
      await tx.marketDataRequest.updateMany({
        where: {
          diagnosticId,
          status: MarketDataRequestStatus.RUNNING,
          startedAt: { lt: new Date(now.getTime() - LEASE_MS) },
        },
        data: {
          status: MarketDataRequestStatus.FAILED,
          errorCode: MarketDataErrorCode.ABANDONED,
          finishedAt: now,
        },
      });
      const last = await tx.marketDataRequest.findFirst({
        where: { diagnosticId },
        select: { status: true, startedAt: true },
        orderBy: { startedAt: 'desc' },
      });
      if (last?.status === MarketDataRequestStatus.RUNNING) {
        throw new ConflictException({
          message: 'Ya hay una consulta de datos de mercado en curso.',
          code: MARKET_DATA_REFRESH_IN_PROGRESS,
        });
      }
      const availableAt = this.refreshAvailableAt(last);
      if (availableAt && availableAt > now) {
        throw new MarketDataRefreshTooSoonException(
          Math.ceil((availableAt.getTime() - now.getTime()) / 1000),
        );
      }

      const identifiers = extractMarketIdentifiers(diagnostic.externalLinks);
      if (identifiers.length === 0) {
        throw new ConflictException({
          message:
            'El diagnóstico no tiene un enlace de Spotify o YouTube que se pueda consultar.',
          code: MARKET_DATA_NO_IDENTIFIERS,
        });
      }
      const request = await tx.marketDataRequest.create({
        data: {
          diagnosticId,
          requestedById: userId,
          provider: adapter.provider,
        },
        select: { id: true },
      });
      return {
        request,
        family: diagnostic.questionnaireVersion.family as DiagnosticFamily,
        identifiers,
      };
    });
  }

  /** Reemplaza la instantánea, salvo que la revisión se haya aprobado mientras tanto. */
  private async save(
    diagnosticId: string,
    userId: string,
    requestId: string,
    adapter: MarketDataAdapter,
    data: {
      fetchedAt: Date;
      identifiers: MarketIdentifier[];
      result: MarketDataResult;
    },
  ) {
    const frozen = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM diagnostics WHERE id = ${diagnosticId} FOR UPDATE`;
      const review = await tx.review.findUnique({
        where: { diagnosticId },
        select: { status: true },
      });
      const finished = {
        status: MarketDataRequestStatus.SUCCEEDED,
        finishedAt: new Date(),
      };
      if (review?.status === ReviewStatus.APPROVED) {
        await tx.marketDataRequest.update({
          where: { id: requestId },
          data: finished,
        });
        await this.recordAudit(tx, userId, diagnosticId, {
          requestId,
          outcome: 'DISCARDED_FROZEN',
        });
        return true;
      }

      const previous = await tx.marketDataSnapshot.findUnique({
        where: { diagnosticId },
        select: { id: true },
      });
      if (previous) {
        const snapshotId = previous.id;
        await tx.marketMetricPoint.deleteMany({
          where: { metric: { snapshotId } },
        });
        await tx.marketMetric.deleteMany({ where: { snapshotId } });
        await tx.marketRankingEntry.deleteMany({ where: { snapshotId } });
        await tx.marketDataIdentifier.deleteMany({ where: { snapshotId } });
      }
      const header = {
        requestId,
        provider: adapter.provider,
        simulated: adapter.simulated,
        fetchedAt: data.fetchedAt,
      };
      const snapshot = previous
        ? await tx.marketDataSnapshot.update({
            where: { id: previous.id },
            data: header,
            select: { id: true },
          })
        : await tx.marketDataSnapshot.create({
            data: { diagnosticId, ...header },
            select: { id: true },
          });

      await tx.marketDataIdentifier.createMany({
        data: data.identifiers.map((identifier) => ({
          snapshotId: snapshot.id,
          ...identifier,
        })),
      });
      for (const metric of data.result.metrics) {
        await tx.marketMetric.create({
          data: {
            snapshotId: snapshot.id,
            code: metric.code,
            value: BigInt(Math.round(metric.value)),
            points: {
              createMany: {
                data: metric.points.map((point) => ({
                  observedAt: point.observedAt,
                  value: BigInt(Math.round(point.value)),
                })),
              },
            },
          },
        });
      }
      await tx.marketRankingEntry.createMany({
        data: data.result.rankings.map((entry) => ({
          snapshotId: snapshot.id,
          kind: entry.kind,
          position: entry.position,
          name: entry.name.trim().slice(0, 200),
          countryCode: entry.countryCode ?? null,
          value:
            entry.value === undefined ? null : BigInt(Math.round(entry.value)),
        })),
      });
      await tx.marketDataRequest.update({
        where: { id: requestId },
        data: finished,
      });
      await this.recordAudit(tx, userId, diagnosticId, {
        requestId,
        outcome: 'SUCCEEDED',
        provider: adapter.provider,
      });
      return false;
    });
    if (frozen) this.assertNotFrozen(ReviewStatus.APPROVED);
  }

  /** Cuándo se puede volver a consultar; `null` si ya se puede. */
  private refreshAvailableAt(
    last:
      { status: MarketDataRequestStatus; startedAt: Date } | undefined | null,
  ): Date | null {
    // Una consulta fallida no cuenta: se puede reintentar enseguida.
    if (!last || last.status === MarketDataRequestStatus.FAILED) return null;
    const at = new Date(last.startedAt.getTime() + MIN_REFRESH_INTERVAL_MS);
    return at > new Date() ? at : null;
  }

  private assertNotFrozen(status: ReviewStatus | undefined): void {
    if (status === ReviewStatus.APPROVED) {
      throw new ConflictException({
        message:
          'La revisión está aprobada: los datos de mercado quedaron fijos a esa fecha.',
        code: MARKET_DATA_FROZEN,
      });
    }
  }

  /** Solo ids y el resultado: ninguna cifra ni identificador del artista. */
  private recordAudit(
    tx: Prisma.TransactionClient,
    userId: string,
    diagnosticId: string,
    data: Record<string, string>,
  ) {
    return this.audit.record(
      {
        actorType: AuditActorType.PANEL_USER,
        actorId: userId,
        action: 'MARKET_DATA_REFRESHED',
        entity: 'Diagnostic',
        entityId: diagnosticId,
        data,
      },
      tx,
    );
  }

  private diagnosticNotFound(id: string) {
    return new NotFoundException(`Diagnóstico ${id} no encontrado`);
  }
}
