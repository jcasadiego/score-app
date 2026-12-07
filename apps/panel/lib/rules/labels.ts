/**
 * Espejo del catálogo de pesos de `api/src/rules/rule-set-catalog.ts` y de los
 * enums `ScoringProfile`, `ScoringDimension`, `ScoringAxis` y
 * `RuleSetVersionStatus`. Si cambian allá, cambian acá.
 */
export const PROFILES = [
  "PROJECT",
  "B2B_COMPANY",
  "B2B_PROFESSIONAL",
  "CATALOG",
  "EVENT",
] as const;
export type ScoringProfile = (typeof PROFILES)[number];

export const DIMENSIONS = [
  "STRATEGY",
  "PRODUCT",
  "OPERATIONS",
  "FINANCE",
  "LEGAL",
  "MARKET",
  "AUDIENCE",
  "RELATIONSHIPS",
  "DATA",
  "REVENUE",
] as const;
export type ScoringDimension = (typeof DIMENSIONS)[number];

export const AXES = ["MATURITY", "POTENTIAL"] as const;
export type ScoringAxis = (typeof AXES)[number];

export type RuleSetVersionStatus = "DRAFT" | "ACTIVE" | "RETIRED";

export const WEIGHT_MIN = 0;
export const WEIGHT_MAX = 100;
export const AXIS_TOTAL = 100;
export const WEIGHT_COUNT = PROFILES.length * DIMENSIONS.length * AXES.length;

export const PROFILE_LABELS: Record<ScoringProfile, string> = {
  PROJECT: "Artista o proyecto",
  B2B_COMPANY: "Empresa",
  B2B_PROFESSIONAL: "Profesional",
  CATALOG: "Catálogo",
  EVENT: "Evento",
};

export const DIMENSION_LABELS: Record<ScoringDimension, string> = {
  STRATEGY: "Estrategia y propuesta",
  PRODUCT: "Producto y obra",
  OPERATIONS: "Operaciones y ejecución",
  FINANCE: "Finanzas y control",
  LEGAL: "Legal y derechos",
  MARKET: "Mercado y distribución",
  AUDIENCE: "Audiencia y demanda",
  RELATIONSHIPS: "Capital relacional",
  DATA: "Datos e información",
  REVENUE: "Ingresos y monetización",
};

export const AXIS_LABELS: Record<ScoringAxis, string> = {
  MATURITY: "Madurez",
  POTENTIAL: "Potencial",
};

export const STATUS_LABELS: Record<RuleSetVersionStatus, string> = {
  DRAFT: "Borrador",
  ACTIVE: "Activa",
  RETIRED: "Retirada",
};

/** Colores preset de `Tag` de Ant Design (no hex: salen del tema). */
export const STATUS_COLORS: Record<RuleSetVersionStatus, string> = {
  DRAFT: "gold",
  ACTIVE: "green",
  RETIRED: "default",
};

export const weightKey = (
  profile: ScoringProfile,
  axis: ScoringAxis,
  dimension: ScoringDimension,
) => `${profile}.${axis}.${dimension}`;

export function isProfile(value: unknown): value is ScoringProfile {
  return PROFILES.includes(value as ScoringProfile);
}
export function isDimension(value: unknown): value is ScoringDimension {
  return DIMENSIONS.includes(value as ScoringDimension);
}
export function isAxis(value: unknown): value is ScoringAxis {
  return AXES.includes(value as ScoringAxis);
}
