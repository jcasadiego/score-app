import { sampleWeights } from '../../prisma/sample-rule-set';
import {
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../generated/prisma/enums';
import {
  activationIssues,
  AXES,
  DIMENSIONS,
  PROFILES,
  WEIGHT_COUNT,
  type Weight,
} from './rule-set-catalog';

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

/** 10 pesos de 10 en cada perfil y eje: activable. */
function evenWeights(): Weight[] {
  return PROFILES.flatMap((profile) =>
    AXES.flatMap((axis) =>
      DIMENSIONS.map((dimension) => ({ profile, dimension, axis, value: 10 })),
    ),
  );
}

describe('catálogo de pesos', () => {
  it('son 100 variables: 5 perfiles × 10 dimensiones × 2 ejes', () => {
    expect(WEIGHT_COUNT).toBe(100);
    expect(PROFILES).toEqual(Object.values(ScoringProfile));
    expect(DIMENSIONS).toEqual(Object.values(ScoringDimension));
    expect(AXES).toEqual(Object.values(ScoringAxis));
  });
});

describe('activationIssues', () => {
  it('acepta los 100 pesos con cada perfil y eje sumando 100', () => {
    expect(activationIssues(evenWeights())).toEqual([]);
  });

  it('acepta ceros: una dimensión puede no aplicar a un perfil', () => {
    const weights = evenWeights().map((w) =>
      w.profile === 'CATALOG' && w.axis === 'MATURITY'
        ? {
            ...w,
            value:
              w.dimension === 'STRATEGY'
                ? 0
                : w.dimension === 'LEGAL'
                  ? 20
                  : 10,
          }
        : w,
    );
    expect(activationIssues(weights)).toEqual([]);
  });

  it('sin pesos, avisa los 10 perfiles y ejes como incompletos', () => {
    const issues = activationIssues([]);
    expect(issues).toHaveLength(10);
    expect(new Set(codes(issues))).toEqual(new Set(['WEIGHT_MISSING']));
  });

  it('dice qué perfil y eje no suma 100 y cuánto suma', () => {
    const weights = evenWeights().map((w) =>
      w.profile === 'EVENT' && w.axis === 'POTENTIAL' && w.dimension === 'DATA'
        ? { ...w, value: 15 }
        : w,
    );
    expect(activationIssues(weights)).toEqual([
      expect.objectContaining({
        field: 'EVENT.POTENTIAL',
        code: 'AXIS_TOTAL_NOT_100',
        message: expect.stringContaining('suman 105'),
      }),
    ]);
  });

  it('nombra las dimensiones que faltan', () => {
    const weights = evenWeights().filter(
      (w) =>
        !(
          w.profile === 'PROJECT' &&
          w.axis === 'MATURITY' &&
          ['FINANCE', 'DATA'].includes(w.dimension)
        ),
    );
    expect(activationIssues(weights)).toEqual([
      expect.objectContaining({
        field: 'PROJECT.MATURITY',
        code: 'WEIGHT_MISSING',
        message: expect.stringContaining('FINANCE, DATA'),
      }),
    ]);
  });

  it('marca cada peso fuera de rango, además de la suma', () => {
    const weights = evenWeights().map((w, i) =>
      i === 0 ? { ...w, value: 101 } : i === 1 ? { ...w, value: -1 } : w,
    );
    expect(codes(activationIssues(weights))).toEqual([
      'WEIGHT_OUT_OF_RANGE',
      'WEIGHT_OUT_OF_RANGE',
      'AXIS_TOTAL_NOT_100',
    ]);
  });
});

describe('pesos de ejemplo', () => {
  it('traen los 100 pesos, sin repetir, y se pueden activar', () => {
    const weights = sampleWeights() as Weight[];
    expect(weights).toHaveLength(WEIGHT_COUNT);
    expect(
      new Set(weights.map((w) => `${w.profile}.${w.axis}.${w.dimension}`)).size,
    ).toBe(WEIGHT_COUNT);
    expect(activationIssues(weights)).toEqual([]);
  });
});
