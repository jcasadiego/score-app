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

/** Escalas fijas de las opciones del cuestionario (PF-98). */
export const EVIDENCE_LEVELS = ["E1", "E2", "E3", "E4", "E5"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];
export const POINTS_MIN = 1;
export const POINTS_MAX = 5;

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

/** Según la escala de la metodología de referencia (transferencia técnica). */
export const EVIDENCE_LABELS: Record<EvidenceLevel, string> = {
  E1: "E1 · Sin respaldo",
  E2: "E2 · Declarada, aproximada",
  E3: "E3 · Declarada con certeza",
  E4: "E4 · Observada",
  E5: "E5 · Verificada en fuente oficial",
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
export function isEvidence(value: unknown): value is EvidenceLevel {
  return EVIDENCE_LEVELS.includes(value as EvidenceLevel);
}

/**
 * Hechos que leen las reglas KO/COH (PF-107). Espejo del enum `FactCode`; entre
 * paréntesis, el campo de la metodología del cliente.
 */
export const FACT_CODES = [
  "ACTIVE_INCOME_REPERTOIRE",
  "ASSET_EARNS_CURRENT_ROYALTIES",
  "CRITICAL_PERMITS_PENDING_NEAR_DATE",
  "ROYALTY_OR_RIGHTS_MODEL",
  "SOLO_BY_DESIGN",
  "SEPARATES_TOURISM_IMPACT_FROM_REVENUE",
  "SEPARATES_LAYER_ONE_FROM_EXTERNAL_IMPACT",
  "CLEAR_COMPOSITION_RECORDING_SPLIT",
  "OWN_AUDIENCE_COMMUNITY",
  "HYBRID_COMPANY_WITH_AUDIENCE",
] as const;
export type FactCode = (typeof FACT_CODES)[number];

export const FACT_LABELS: Record<FactCode, string> = {
  ACTIVE_INCOME_REPERTOIRE: "Repertorio con ingresos activos (repertorio_ingresos_activos)",
  ASSET_EARNS_CURRENT_ROYALTIES: "El activo genera regalías hoy (activo_genera_regalias_actuales)",
  CRITICAL_PERMITS_PENDING_NEAR_DATE:
    "Permisos críticos pendientes cerca de la fecha (permisos_criticos_pendientes_cerca_fecha)",
  ROYALTY_OR_RIGHTS_MODEL: "Modelo con regalías o derechos (modelo_con_regalias_o_derechos)",
  SOLO_BY_DESIGN: "Trabaja en solitario por diseño (trabaja_en_solitario_por_diseno)",
  SEPARATES_TOURISM_IMPACT_FROM_REVENUE:
    "Separa el impacto turístico de los ingresos (separa_impacto_turistico_de_ingresos)",
  SEPARATES_LAYER_ONE_FROM_EXTERNAL_IMPACT:
    "Separa la capa 1 del impacto externo (separa_capa1_de_impacto_externo)",
  CLEAR_COMPOSITION_RECORDING_SPLIT:
    "Separación clara entre composición y fonograma (separacion_composicion_fonograma_clara)",
  OWN_AUDIENCE_COMMUNITY: "Tiene comunidad o audiencia propia (tiene_comunidad_audiencia_propia)",
  HYBRID_COMPANY_WITH_AUDIENCE: "Empresa híbrida con audiencia (empresa_hibrida_con_audiencia)",
};

export function isFactCode(value: unknown): value is FactCode {
  return FACT_CODES.includes(value as FactCode);
}
