import {
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../generated/prisma/enums';

/**
 * Catálogo fijo de pesos del motor (PF-96): 5 perfiles × 10 dimensiones × 2
 * ejes. No se crean ni se borran variables desde la API: cambiarlo es un PR.
 * El orden de estas listas es el que se muestra en el panel.
 */
export const PROFILES: ScoringProfile[] = [
  ScoringProfile.PROJECT,
  ScoringProfile.B2B_COMPANY,
  ScoringProfile.B2B_PROFESSIONAL,
  ScoringProfile.CATALOG,
  ScoringProfile.EVENT,
];

export const DIMENSIONS: ScoringDimension[] = [
  ScoringDimension.STRATEGY,
  ScoringDimension.PRODUCT,
  ScoringDimension.OPERATIONS,
  ScoringDimension.FINANCE,
  ScoringDimension.LEGAL,
  ScoringDimension.MARKET,
  ScoringDimension.AUDIENCE,
  ScoringDimension.RELATIONSHIPS,
  ScoringDimension.DATA,
  ScoringDimension.REVENUE,
];

export const AXES: ScoringAxis[] = [
  ScoringAxis.MATURITY,
  ScoringAxis.POTENTIAL,
];

export const WEIGHT_COUNT = PROFILES.length * DIMENSIONS.length * AXES.length;
export const WEIGHT_MIN = 0;
export const WEIGHT_MAX = 100;
/** Lo que suman los pesos de cada perfil y eje en una versión activable. */
export const AXIS_TOTAL = 100;

export interface Weight {
  profile: ScoringProfile;
  dimension: ScoringDimension;
  axis: ScoringAxis;
  value: number;
}

export interface WeightIssue {
  /** `PROJECT.MATURITY` o `PROJECT.MATURITY.STRATEGY`. */
  field: string;
  code: 'WEIGHT_MISSING' | 'WEIGHT_OUT_OF_RANGE' | 'AXIS_TOTAL_NOT_100';
  message: string;
}

export const weightKey = (w: Omit<Weight, 'value'>) =>
  `${w.profile}.${w.axis}.${w.dimension}`;

/**
 * Lo que impide activar un conjunto de pesos: pesos faltantes, fuera de rango y
 * perfiles con un eje que no suma 100. Vacío si se puede activar. Un perfil y
 * eje con pesos faltantes no se suma: el aviso de faltantes ya lo explica.
 */
export function activationIssues(weights: Weight[]): WeightIssue[] {
  const byKey = new Map(weights.map((w) => [weightKey(w), w.value]));
  const issues: WeightIssue[] = [];
  for (const profile of PROFILES) {
    for (const axis of AXES) {
      const missing: ScoringDimension[] = [];
      let total = 0;
      for (const dimension of DIMENSIONS) {
        const value = byKey.get(weightKey({ profile, dimension, axis }));
        if (value === undefined) {
          missing.push(dimension);
          continue;
        }
        if (
          !Number.isInteger(value) ||
          value < WEIGHT_MIN ||
          value > WEIGHT_MAX
        ) {
          issues.push({
            field: `${profile}.${axis}.${dimension}`,
            code: 'WEIGHT_OUT_OF_RANGE',
            message: `${profile} · ${axis} · ${dimension}: el peso debe ser un entero de ${WEIGHT_MIN} a ${WEIGHT_MAX}.`,
          });
        }
        total += value;
      }
      if (missing.length > 0) {
        issues.push({
          field: `${profile}.${axis}`,
          code: 'WEIGHT_MISSING',
          message: `${profile} · ${axis}: faltan los pesos de ${missing.join(', ')}.`,
        });
      } else if (total !== AXIS_TOTAL) {
        issues.push({
          field: `${profile}.${axis}`,
          code: 'AXIS_TOTAL_NOT_100',
          message: `${profile} · ${axis}: los pesos suman ${total} y deben sumar ${AXIS_TOTAL}.`,
        });
      }
    }
  }
  return issues;
}
