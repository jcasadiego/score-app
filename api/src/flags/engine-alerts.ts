import { FlagSeverity } from '../../generated/prisma/enums';

/** Largo máximo del mensaje de un flag (`flags.message`). */
const MESSAGE_MAX = 1000;
/** Tope de alertas por cálculo: el catálogo tiene bastantes menos. */
const ALERTS_MAX = 50;
const QUESTIONS_MAX = 20;

/**
 * Las reglas KO y de riesgo piden atención primero; el resto son observaciones.
 * Ninguna es un tope: el revisor pide aclaración al cliente y decide (PF-111).
 */
const SEVERITY_BY_TYPE: Record<string, FlagSeverity> = {
  KO: FlagSeverity.HIGH,
  RISK: FlagSeverity.HIGH,
  COHERENCE: FlagSeverity.MEDIUM,
  ECONOMIC_PERFORMANCE: FlagSeverity.LOW,
  IMPROVEMENT: FlagSeverity.LOW,
};

export interface EngineAlertFlag {
  severity: FlagSeverity;
  message: string;
  questionCodes: string[];
}

/**
 * Las alertas que activó el motor interno (`output.alerts`, PF-97/107), como
 * flags del caso: así se marcan revisadas o descartadas como las demás y
 * cuentan para aprobar. Lee la salida a la defensiva (el motor simulado no
 * trae alertas) y descarta lo que no tenga forma de alerta.
 */
export function engineAlertFlags(
  output: Record<string, unknown>,
): EngineAlertFlag[] {
  const alerts = output.alerts;
  if (!Array.isArray(alerts)) return [];
  const flags: EngineAlertFlag[] = [];
  for (const alert of alerts.slice(0, ALERTS_MAX)) {
    if (!alert || typeof alert !== 'object') continue;
    const { code, type, description, questions } = alert as Record<
      string,
      unknown
    >;
    if (typeof code !== 'string' || typeof description !== 'string') continue;
    const message = `${code} · ${description.trim()}`;
    flags.push({
      severity:
        (typeof type === 'string' && SEVERITY_BY_TYPE[type]) ||
        FlagSeverity.MEDIUM,
      message:
        message.length > MESSAGE_MAX
          ? `${message.slice(0, MESSAGE_MAX - 1)}…`
          : message,
      questionCodes: Array.isArray(questions)
        ? [
            ...new Set(
              questions.filter((q): q is string => typeof q === 'string'),
            ),
          ].slice(0, QUESTIONS_MAX)
        : [],
    });
  }
  return flags;
}
