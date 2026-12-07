import type { ApiFieldError } from "@/lib/api/errors";
import {
  AXIS_LABELS,
  DIMENSION_LABELS,
  isAxis,
  isDimension,
  isProfile,
  PROFILE_LABELS,
} from "@/lib/rules/labels";

/**
 * Texto de un problema de publicación. La cobertura de dimensiones (PF-98)
 * llega con códigos de la API en `field` (`EVENT.POTENTIAL.FINANCE`): aquí se
 * pasa a palabras. El resto ya viene redactado por la API.
 */
export function publicationIssueText(error: ApiFieldError): string {
  if (error.code !== "DIMENSION_NOT_COVERED") return error.message;
  const [profile, axis, dimension] = (error.field ?? "").split(".");
  if (!isProfile(profile) || !isAxis(axis) || !isDimension(dimension)) {
    return error.message;
  }
  return `${PROFILE_LABELS[profile]} · ${AXIS_LABELS[axis]}: "${DIMENSION_LABELS[dimension]}" tiene peso en la versión activa y no hay ninguna pregunta que sume a ese eje.`;
}
