import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { DiagnosticFamily } from '../../../generated/prisma/enums';

export class CreateQuestionnaireVersionDto {
  @ApiProperty({ enum: DiagnosticFamily, enumName: 'DiagnosticFamily' })
  @IsEnum(DiagnosticFamily)
  family!: DiagnosticFamily;

  /**
   * Versión publicada de la misma familia a clonar, aunque sea de prueba. Sin
   * ella, el borrador copia la última versión oficial publicada (o empieza vacío).
   */
  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceVersionId?: string;
}
