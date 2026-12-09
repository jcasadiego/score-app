import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { UserRole } from '../../generated/prisma/enums';
import { AuditRoute } from '../audit/audit-route.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  MarketDataRefreshTooSoonException,
  MarketDataService,
} from './market-data.service';

interface RequestWithUser extends Request {
  user: { id: string };
}

/**
 * Datos de mercado de contraste de un diagnóstico (PF-114). Ver y refrescar:
 * Revisor y Aprobador (decidido por José el 2026-12-09): solo consulta datos
 * públicos y no cambia el diagnóstico.
 */
@ApiTags('market-data')
@ApiBearerAuth()
@Controller('diagnostics/:id/market-data')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MarketDataController {
  constructor(private readonly marketData: MarketDataService) {}

  /** La instantánea guardada; nunca consulta al proveedor. */
  @Get()
  @Roles(UserRole.ADMIN, UserRole.REVIEWER)
  @AuditRoute({ action: 'MARKET_DATA_VIEWED', entity: 'Diagnostic' })
  get(@Param('id') id: string) {
    return this.marketData.get(id);
  }

  /**
   * Consulta al proveedor y reemplaza la instantánea. 429 con `Retry-After` si
   * la última consulta es reciente; 409 con la revisión aprobada.
   */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.REVIEWER)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  // El servicio lo registra en la misma transacción, con el resultado.
  @AuditRoute({ byService: true })
  async refresh(
    @Param('id') id: string,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.marketData.refresh(id, req.user.id);
    } catch (error) {
      if (error instanceof MarketDataRefreshTooSoonException) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
      }
      throw error;
    }
  }
}
