import type {
  DiagnosticFamily,
  MarketDataProvider,
  MarketEntityKind,
  MarketMetricCode,
  MarketRankingKind,
} from '../../generated/prisma/enums';

/**
 * `disabled`: el panel no muestra la sección y no se consulta nada. `fake`:
 * datos ficticios deterministas, sin llamadas externas (nunca con
 * `APP_ENV=production`). Chartmetric llega con PF-115 como otro adapter.
 */
export const MARKET_DATA_DRIVERS = ['disabled', 'fake'] as const;
export type MarketDataDriver = (typeof MARKET_DATA_DRIVERS)[number];

/** El adapter activo, o `null` con `disabled`. */
export const MARKET_DATA_ADAPTER = Symbol('MARKET_DATA_ADAPTER');

/** Un id extraído de un enlace validado del diagnóstico. Nunca una URL. */
export interface MarketIdentifier {
  kind: MarketEntityKind;
  externalId: string;
}

export interface MarketDataQuery {
  family: DiagnosticFamily;
  identifiers: MarketIdentifier[];
  /** Fecha de corte: la evolución termina aquí. */
  asOf: Date;
}

export interface MarketMetricData {
  code: MarketMetricCode;
  value: number;
  /** Evolución según el proveedor, de la más antigua a la más reciente. */
  points: { observedAt: Date; value: number }[];
}

export interface MarketRankingData {
  kind: MarketRankingKind;
  position: number;
  name: string;
  countryCode?: string;
  value?: number;
}

export interface MarketDataResult {
  metrics: MarketMetricData[];
  rankings: MarketRankingData[];
}

/**
 * Un fallo del proveedor ya clasificado. Nunca lleva la llave ni la respuesta
 * del proveedor: solo el código.
 */
export class MarketDataAdapterError extends Error {
  constructor(readonly code: 'PROVIDER_ERROR' | 'UNAVAILABLE' | 'TIMEOUT') {
    super(`Falló la consulta de datos de mercado: ${code}`);
    this.name = 'MarketDataAdapterError';
  }
}

/**
 * Límite entre la API y un proveedor de datos de mercado (mismo criterio que
 * el motor, el CRM y la transcripción). Agregar uno es escribir un adapter.
 * Lo que devuelve es contraste para el panel: no entra al motor, a las
 * alertas ni a la IA del informe.
 */
export interface MarketDataAdapter {
  readonly provider: MarketDataProvider;
  /** `true` si los datos son ficticios. */
  readonly simulated: boolean;
  fetch(query: MarketDataQuery): Promise<MarketDataResult>;
}
