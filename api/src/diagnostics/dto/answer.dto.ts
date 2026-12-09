import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  AnswerCertainty,
  AnswerKind,
  FactValue,
} from '../../../generated/prisma/enums';
import { ANSWER_TEXT_MAX, ID_MAX, MAX_SELECTED_OPTIONS } from './limits';

/**
 * `text` en las de texto libre; `optionIds` en las de selección. Con `kind`
 * "No sé" o "No aplica" (PF-106), ninguno de los dos.
 */
export class AnswerDto {
  @ApiPropertyOptional({ maxLength: ANSWER_TEXT_MAX })
  @IsOptional()
  @IsString()
  @MaxLength(ANSWER_TEXT_MAX)
  text?: string;

  @ApiPropertyOptional({ type: [String], maxItems: MAX_SELECTED_OPTIONS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SELECTED_OPTIONS)
  @IsString({ each: true })
  @MaxLength(ID_MAX, { each: true })
  optionIds?: string[];

  /** Cómo se respondió (PF-106). Sin valor, `ANSWERED`. */
  @ApiPropertyOptional({ enum: AnswerKind, enumName: 'AnswerKind' })
  @IsOptional()
  @IsEnum(AnswerKind)
  kind?: AnswerKind;

  /** Certeza, solo con opciones y si la pregunta la pide (PF-106). */
  @ApiPropertyOptional({ enum: AnswerCertainty, enumName: 'AnswerCertainty' })
  @IsOptional()
  @IsEnum(AnswerCertainty)
  certainty?: AnswerCertainty;

  /**
   * Sí / No / No sé del hecho de la pregunta (PF-107), solo con opciones y si
   * la pregunta lo recoge. Sin valor, omitido.
   */
  @ApiPropertyOptional({ enum: FactValue, enumName: 'FactValue' })
  @IsOptional()
  @IsEnum(FactValue)
  fact?: FactValue;
}
