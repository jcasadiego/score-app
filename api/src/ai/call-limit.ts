import type { PrismaService } from '../prisma/prisma.service';

/**
 * Motivo con el que se registra una llamada que no salió por el tope por hora
 * (PF-119). No cuenta para el tope: nunca llegó al proveedor.
 */
export const CALL_LIMIT_REASON = 'call_limit';

/** Ventana del tope. */
export const CALL_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/** Proveedores que no llaman a nadie ni cuestan: no cuentan para el tope. */
const SIMULATED_PROVIDERS = ['stub', 'simulated'];

/**
 * Llamadas a un proveedor real en la última hora para esos usos, contadas en
 * `ai_call_logs` (índice por `created_at`): vale con varias instancias de la
 * API. Dos llamadas simultáneas pueden pasar el tope por una o dos: es un freno
 * de costo, no una cuota exacta.
 */
export function realCallsInLastHour(
  prisma: PrismaService,
  uses: string[],
): Promise<number> {
  return prisma.aiCallLog.count({
    where: {
      createdAt: { gte: new Date(Date.now() - CALL_LIMIT_WINDOW_MS) },
      use: { in: uses },
      provider: { notIn: SIMULATED_PROVIDERS },
      OR: [
        { failureReason: null },
        { failureReason: { not: CALL_LIMIT_REASON } },
      ],
    },
  });
}
