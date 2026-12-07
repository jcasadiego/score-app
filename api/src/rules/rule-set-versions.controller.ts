import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  PipeTransform,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { UserRole } from '../../generated/prisma/enums';
import { AuditRoute } from '../audit/audit-route.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ListRuleSetVersionsDto } from './dto/list-rule-set-versions.dto';
import { RuleSetWeightsDto } from './dto/rule-set-weights.dto';
import { RulesService } from './rules.service';

const INT4_MAX = 2_147_483_647;

/** Número de versión: entero positivo que cabe en la columna (`int4`). */
class VersionNumberPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const number = /^[1-9][0-9]{0,9}$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(number) || number > INT4_MAX) {
      throw new BadRequestException('El número de versión no es válido.');
    }
    return number;
  }
}

interface RequestWithUser extends Request {
  user: { id: string };
}

/**
 * Pesos del motor desde `apps/panel` (PF-96). Ver: Revisor y Aprobador. Crear,
 * editar, descartar y activar: solo Aprobador (CLAUDE.md, 5.3). Las lecturas
 * solo traen el nombre de quien creó o activó cada versión (equipo interno),
 * como en el cuestionario, así que no se auditan. Los pesos son metodología
 * confidencial: nada de esto sale a `apps/diagnostico`, al informe ni al sitio.
 */
@ApiTags('rule-set-versions')
@ApiBearerAuth()
@Controller('rule-set-versions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RuleSetVersionsController {
  constructor(private readonly rules: RulesService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.REVIEWER)
  list(@Query() query: ListRuleSetVersionsDto) {
    return this.rules.list(query);
  }

  /** Borrador nuevo con los pesos de la versión activa. */
  @Post()
  @Roles(UserRole.ADMIN)
  @AuditRoute({ byService: true })
  create(@Req() req: RequestWithUser) {
    return this.rules.createDraft(req.user.id);
  }

  @Get(':number')
  @Roles(UserRole.ADMIN, UserRole.REVIEWER)
  findOne(@Param('number', VersionNumberPipe) number: number) {
    return this.rules.findOne(number);
  }

  /** Reemplaza todos los pesos del borrador. */
  @Put(':number/weights')
  @Roles(UserRole.ADMIN)
  @AuditRoute({ byService: true })
  replaceWeights(
    @Param('number', VersionNumberPipe) number: number,
    @Body() dto: RuleSetWeightsDto,
    @Req() req: RequestWithUser,
  ) {
    return this.rules.replaceWeights(number, dto.weights, req.user.id);
  }

  @Delete(':number')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(UserRole.ADMIN)
  @AuditRoute({ byService: true })
  discard(
    @Param('number', VersionNumberPipe) number: number,
    @Req() req: RequestWithUser,
  ) {
    return this.rules.discardDraft(number, req.user.id);
  }

  /** Activa el borrador y retira la versión activa. No recalcula nada. */
  @Post(':number/activate')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @AuditRoute({ byService: true })
  activate(
    @Param('number', VersionNumberPipe) number: number,
    @Req() req: RequestWithUser,
  ) {
    return this.rules.activate(number, req.user.id);
  }
}
