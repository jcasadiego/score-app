import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  EvidenceLevel,
  FactCode,
  QuestionType,
  ScoringAxis,
  ScoringDimension,
} from '../../../generated/prisma/enums';
import { AXES, POINTS_MAX, POINTS_MIN } from '../../rules/rule-set-catalog';
import { NormalizeText, Trim } from '../../users/dto/normalize-text';
import {
  CODE_MAX,
  CODE_PATTERN,
  FREE_TEXT_MAX_LENGTH,
  FACT_PROMPT_MAX,
  HELP_TEXT_MAX,
  MAX_OPTIONS,
  OPTION_TEXT_MAX,
  QUESTION_TEXT_MAX,
} from './limits';

const CODE_MESSAGE =
  'debe empezar por una letra y tener solo minúsculas, dígitos y guion bajo';

/** Puntos que vale una opción en un eje de su pregunta (PF-98). */
export class OptionScoreDto {
  @ApiProperty({ enum: ScoringAxis, enumName: 'ScoringAxis' })
  @IsEnum(ScoringAxis)
  axis!: ScoringAxis;

  @ApiProperty({ minimum: POINTS_MIN, maximum: POINTS_MAX })
  @IsInt()
  @Min(POINTS_MIN)
  @Max(POINTS_MAX)
  points!: number;
}

export class AnswerOptionDto {
  @NormalizeText()
  @IsString()
  @MinLength(1)
  @MaxLength(OPTION_TEXT_MAX)
  text!: string;

  /** Estable entre versiones: es lo que se guarda como respuesta. */
  @ApiProperty({ pattern: CODE_PATTERN.source, maxLength: CODE_MAX })
  @Trim()
  @IsString()
  @MaxLength(CODE_MAX)
  @Matches(CODE_PATTERN, { message: `value ${CODE_MESSAGE}` })
  value!: string;

  /**
   * Nivel de evidencia (PF-98). Solo en preguntas con dimensión; para publicar,
   * obligatorio en todas sus opciones.
   */
  @ApiPropertyOptional({
    enum: EvidenceLevel,
    enumName: 'EvidenceLevel',
    nullable: true,
  })
  @IsOptional()
  @IsEnum(EvidenceLevel)
  evidence?: EvidenceLevel | null;

  /** Puntos por cada eje de la pregunta (PF-98). Uno por eje, como máximo. */
  @ApiPropertyOptional({ type: [OptionScoreDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(AXES.length)
  @ValidateNested({ each: true })
  @Type(() => OptionScoreDto)
  scores?: OptionScoreDto[];
}

/**
 * Pregunta con sus opciones, en el orden en que llegan. Crear y editar reciben
 * la pregunta completa: editar reemplaza también todas sus opciones.
 */
export class QuestionDto {
  /** Estable entre versiones: identifica la misma pregunta aunque cambie su texto. */
  @ApiProperty({ pattern: CODE_PATTERN.source, maxLength: CODE_MAX })
  @Trim()
  @IsString()
  @MaxLength(CODE_MAX)
  @Matches(CODE_PATTERN, { message: `code ${CODE_MESSAGE}` })
  code!: string;

  @NormalizeText()
  @IsString()
  @MinLength(1)
  @MaxLength(QUESTION_TEXT_MAX)
  text!: string;

  @ApiProperty({ enum: QuestionType, enumName: 'QuestionType' })
  @IsEnum(QuestionType)
  type!: QuestionType;

  /** Ayuda o ejemplo bajo la pregunta. Se muestra como texto, nunca como HTML. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(HELP_TEXT_MAX)
  helpText?: string;

  @IsBoolean()
  required!: boolean;

  /** Obligatorio en `FREE_TEXT` y prohibido en las de selección. */
  @ApiPropertyOptional({ minimum: 1, maximum: FREE_TEXT_MAX_LENGTH })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(FREE_TEXT_MAX_LENGTH)
  maxLength?: number;

  /**
   * El cliente puede responder también con su voz (PF-86). Solo en
   * `FREE_TEXT`; por defecto no.
   */
  @IsOptional()
  @IsBoolean()
  allowsVoice?: boolean;

  /**
   * Dimensión a la que suma la pregunta (PF-98). Sin dimensión es informativa.
   * Nunca en `FREE_TEXT`.
   */
  @ApiPropertyOptional({
    enum: ScoringDimension,
    enumName: 'ScoringDimension',
    nullable: true,
  })
  @IsOptional()
  @IsEnum(ScoringDimension)
  dimension?: ScoringDimension | null;

  /**
   * Pide la certeza del cliente ("seguro" o "aproximado") al elegir una opción
   * (PF-106). Solo con dimensión; por defecto no.
   */
  @IsOptional()
  @IsBoolean()
  asksCertainty?: boolean;

  /** Permite responder "No sé" (PF-106). Solo con dimensión; por defecto no. */
  @IsOptional()
  @IsBoolean()
  allowsUnknown?: boolean;

  /** Permite responder "No aplica" (PF-106). Solo con dimensión; por defecto no. */
  @IsOptional()
  @IsBoolean()
  allowsNotApplicable?: boolean;

  /**
   * Hecho que la pregunta recoge aparte del puntaje (PF-107), del catálogo de
   * la metodología. Solo con dimensión y siempre con `factPrompt`.
   */
  @ApiPropertyOptional({ enum: FactCode, enumName: 'FactCode', nullable: true })
  @IsOptional()
  @IsEnum(FactCode)
  factCode?: FactCode | null;

  /** Texto de la subpregunta Sí / No / No sé del hecho (PF-107). */
  @ApiPropertyOptional({ maxLength: FACT_PROMPT_MAX, nullable: true })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(FACT_PROMPT_MAX)
  factPrompt?: string | null;

  /** Ejes a los que suma (Madurez, Potencial o los dos). Solo con dimensión. */
  @ApiPropertyOptional({
    enum: ScoringAxis,
    enumName: 'ScoringAxis',
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(AXES.length)
  @ArrayUnique()
  @IsEnum(ScoringAxis, { each: true })
  axes?: ScoringAxis[];

  /** Al menos 2 en las de selección; ninguna en `FREE_TEXT`. */
  @ApiProperty({ type: [AnswerOptionDto] })
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => AnswerOptionDto)
  options: AnswerOptionDto[] = [];
}
