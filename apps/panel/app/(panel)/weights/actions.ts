"use server";

import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/auth/dal";
import { getToken, renewSessionIfNeeded } from "@/lib/auth/session";
import { redirectIfSessionExpired } from "@/lib/auth/expire-session";
import { ApiError, type ApiFieldError } from "@/lib/api/errors";
import {
  activateVersion,
  createDraft,
  discardDraft,
  replaceWeights,
  type RuleSetWeight,
} from "@/lib/api/rule-sets";
import {
  isAxis,
  isDimension,
  isProfile,
  WEIGHT_COUNT,
  WEIGHT_MAX,
  WEIGHT_MIN,
} from "@/lib/rules/labels";

export interface WeightsActionResult {
  ok: boolean;
  error?: string;
  /** Detalle por campo de la API (qué perfil y eje no cumple). */
  errors?: ApiFieldError[];
  /** Número de la versión creada. */
  number?: number;
}

const PATH = "/weights";

async function sessionToken(): Promise<string> {
  await verifySession();
  const token = await getToken();
  if (!token) {
    throw new ApiError(401, "Tu sesión expiró. Vuelve a iniciar sesión.");
  }
  await renewSessionIfNeeded();
  return token;
}

function isVersionNumber(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

/**
 * Una Server Action es un endpoint público: no se confía en los tipos. Aquí
 * solo se arma la forma; las reglas las valida la API, que es la que decide.
 */
function toWeights(raw: unknown): RuleSetWeight[] | null {
  if (!Array.isArray(raw) || raw.length > WEIGHT_COUNT) return null;
  const weights: RuleSetWeight[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) return null;
    const w = item as Record<string, unknown>;
    if (
      !isProfile(w.profile) ||
      !isDimension(w.dimension) ||
      !isAxis(w.axis) ||
      !Number.isInteger(w.value) ||
      (w.value as number) < WEIGHT_MIN ||
      (w.value as number) > WEIGHT_MAX
    ) {
      return null;
    }
    weights.push({
      profile: w.profile,
      dimension: w.dimension,
      axis: w.axis,
      value: w.value as number,
    });
  }
  return weights;
}

async function failure(
  error: unknown,
  fallback: string,
): Promise<WeightsActionResult> {
  await redirectIfSessionExpired(error);
  if (error instanceof ApiError) {
    return { ok: false, error: error.message, errors: error.errors };
  }
  return { ok: false, error: fallback };
}

/** Solo Aprobador (lo valida la API). Copia los pesos de la versión activa. */
export async function createDraftAction(): Promise<WeightsActionResult> {
  try {
    const token = await sessionToken();
    const draft = await createDraft(token);
    revalidatePath(PATH);
    return { ok: true, number: draft.number };
  } catch (error) {
    return failure(error, "No pudimos crear el borrador. Intenta de nuevo.");
  }
}

/** Reemplaza todos los pesos del borrador; puede quedar incompleto. */
export async function saveWeightsAction(
  number: number,
  weights: unknown,
): Promise<WeightsActionResult> {
  try {
    const token = await sessionToken();
    const input = toWeights(weights);
    if (!isVersionNumber(number) || !input) {
      throw new ApiError(
        400,
        `Cada peso debe ser un entero de ${WEIGHT_MIN} a ${WEIGHT_MAX}.`,
      );
    }
    await replaceWeights(token, number, input);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos guardar los pesos. Intenta de nuevo.");
  }
}

export async function discardDraftAction(
  number: number,
): Promise<WeightsActionResult> {
  try {
    const token = await sessionToken();
    if (!isVersionNumber(number)) {
      throw new ApiError(400, "Esa versión no es válida.");
    }
    await discardDraft(token, number);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos descartar el borrador. Intenta de nuevo.");
  }
}

export async function activateVersionAction(
  number: number,
): Promise<WeightsActionResult> {
  try {
    const token = await sessionToken();
    if (!isVersionNumber(number)) {
      throw new ApiError(400, "Esa versión no es válida.");
    }
    await activateVersion(token, number);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos activar la versión. Intenta de nuevo.");
  }
}
