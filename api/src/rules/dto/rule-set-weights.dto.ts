import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../../generated/prisma/enums';
import { WEIGHT_COUNT, WEIGHT_MAX, WEIGHT_MIN } from '../rule-set-catalog';

export class RuleSetWeightDto {
  @ApiProperty({ enum: ScoringProfile, enumName: 'ScoringProfile' })
  @IsEnum(ScoringProfile)
  profile: ScoringProfile;

  @ApiProperty({ enum: ScoringDimension, enumName: 'ScoringDimension' })
  @IsEnum(ScoringDimension)
  dimension: ScoringDimension;

  @ApiProperty({ enum: ScoringAxis, enumName: 'ScoringAxis' })
  @IsEnum(ScoringAxis)
  axis: ScoringAxis;

  @ApiProperty({ minimum: WEIGHT_MIN, maximum: WEIGHT_MAX })
  @IsInt()
  @Min(WEIGHT_MIN)
  @Max(WEIGHT_MAX)
  value: number;
}

/**
 * Todos los pesos del borrador: reemplaza los anteriores. Puede venir
 * incompleto (se guarda igual); lo que se exige para activar lo valida
 * `activationIssues`.
 */
export class RuleSetWeightsDto {
  @ApiProperty({ type: [RuleSetWeightDto], maxItems: WEIGHT_COUNT })
  @IsArray()
  @ArrayMaxSize(WEIGHT_COUNT)
  @ValidateNested({ each: true })
  @Type(() => RuleSetWeightDto)
  weights: RuleSetWeightDto[];
}
