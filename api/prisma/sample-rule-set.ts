import type { PrismaClient } from '../generated/prisma/client';
import { SEED_TRANSACTION } from './sample-questionnaire';

/**
 * Pesos de EJEMPLO del motor (PF-96), solo para desarrollo y QA. Son los pesos
 * experimentales de la transferencia técnica (los
 * `<familia>_metodologia_experimental.json` de `score-next/experimental`), marcados allí como
 * `HIPOTESIS_EXPERIMENTAL_NO_APROBADA`: no son los aprobados por el cliente. La
 * versión queda con `isSample = true` y nunca se carga en producción.
 *
 * Orden de cada lista: STRATEGY, PRODUCT, OPERATIONS, FINANCE, LEGAL, MARKET,
 * AUDIENCE, RELATIONSHIPS, DATA, REVENUE.
 */

type SampleProfile =
  'PROJECT' | 'B2B_COMPANY' | 'B2B_PROFESSIONAL' | 'CATALOG' | 'EVENT';
type SampleDimension =
  | 'STRATEGY'
  | 'PRODUCT'
  | 'OPERATIONS'
  | 'FINANCE'
  | 'LEGAL'
  | 'MARKET'
  | 'AUDIENCE'
  | 'RELATIONSHIPS'
  | 'DATA'
  | 'REVENUE';

const SAMPLE_DIMENSIONS: SampleDimension[] = [
  'STRATEGY',
  'PRODUCT',
  'OPERATIONS',
  'FINANCE',
  'LEGAL',
  'MARKET',
  'AUDIENCE',
  'RELATIONSHIPS',
  'DATA',
  'REVENUE',
];

export const SAMPLE_WEIGHTS: Record<
  SampleProfile,
  { source: string; maturity: number[]; potential: number[] }
> = {
  PROJECT: {
    source: 'F01-EXP-0.3',
    maturity: [10, 12, 10, 16, 14, 8, 12, 6, 4, 8],
    potential: [8, 18, 4, 8, 6, 14, 14, 12, 4, 12],
  },
  B2B_COMPANY: {
    source: 'F02-EMP-EXP-0.1',
    maturity: [8, 10, 18, 18, 12, 10, 0, 8, 6, 10],
    potential: [10, 14, 12, 8, 8, 18, 0, 12, 8, 10],
  },
  B2B_PROFESSIONAL: {
    source: 'F02-PRO-EXP-0.1',
    maturity: [8, 16, 10, 14, 14, 8, 0, 16, 4, 10],
    potential: [10, 18, 10, 6, 6, 14, 0, 18, 4, 14],
  },
  CATALOG: {
    source: 'F03-EXP-0.1',
    maturity: [0, 10, 8, 14, 24, 6, 10, 0, 12, 16],
    potential: [0, 10, 4, 4, 16, 22, 14, 0, 12, 18],
  },
  EVENT: {
    source: 'F04-EXP-0.1',
    maturity: [6, 8, 16, 16, 14, 12, 10, 4, 4, 10],
    potential: [6, 14, 8, 4, 6, 16, 16, 12, 6, 12],
  },
};

/** Los 100 pesos de ejemplo, uno por fila. */
export function sampleWeights() {
  return (
    Object.entries(SAMPLE_WEIGHTS) as [
      SampleProfile,
      (typeof SAMPLE_WEIGHTS)[SampleProfile],
    ][]
  ).flatMap(([profile, { maturity, potential }]) =>
    SAMPLE_DIMENSIONS.flatMap((dimension, i) => [
      { profile, dimension, axis: 'MATURITY' as const, value: maturity[i] },
      { profile, dimension, axis: 'POTENTIAL' as const, value: potential[i] },
    ]),
  );
}

/**
 * Carga la versión de ejemplo y la activa (retira la activa, si la hay).
 * Idempotente: si ya existió una versión de ejemplo, no hace nada, para no
 * pisar lo que el Aprobador haya activado después. Tampoco con un borrador
 * abierto (solo puede haber uno).
 */
export async function seedSampleRuleSet(prisma: PrismaClient): Promise<void> {
  const [sample, draft] = await Promise.all([
    prisma.ruleSetVersion.findFirst({
      where: { isSample: true },
      select: { number: true },
    }),
    prisma.ruleSetVersion.findFirst({
      where: { status: 'DRAFT' },
      select: { number: true },
    }),
  ]);
  if (sample) {
    console.log(`Pesos de ejemplo: ya existen (v${sample.number})`);
    return;
  }
  if (draft) {
    console.warn('Pesos de ejemplo: omitidos, hay un borrador abierto');
    return;
  }

  const version = await prisma.$transaction(async (tx) => {
    // Se crea como borrador y se activa después: el trigger no deja agregar
    // pesos a una versión activa.
    const created = await tx.ruleSetVersion.create({
      data: {
        isSample: true,
        weights: { createMany: { data: sampleWeights() } },
      },
      select: { id: true, number: true },
    });
    const now = new Date();
    const previous = await tx.ruleSetVersion.findFirst({
      where: { status: 'ACTIVE' },
      select: { id: true, number: true },
    });
    if (previous) {
      await tx.ruleSetVersion.update({
        where: { id: previous.id },
        data: { status: 'RETIRED', retiredAt: now },
      });
    }
    await tx.ruleSetVersion.update({
      where: { id: created.id },
      data: { status: 'ACTIVE', activatedAt: now },
    });
    await tx.auditLog.create({
      data: {
        actorType: 'SYSTEM',
        action: 'RULE_SET_VERSION_ACTIVATED',
        entity: 'RuleSetVersion',
        entityId: created.id,
        data: {
          number: created.number,
          retired: previous?.number ?? null,
          sample: true,
        },
      },
    });
    return created;
  }, SEED_TRANSACTION);
  console.log(`Pesos de ejemplo: activos como v${version.number}`);
}
