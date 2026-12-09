import "server-only";
import { callApi, type ResourceMessages } from "./client";

export interface MarketMetric {
  code: string;
  value: number;
  points: { observedAt: string; value: number }[];
}

export interface MarketRankingEntry {
  kind: string;
  position: number;
  name: string;
  countryCode: string | null;
  value: number | null;
}

export interface MarketDataSnapshot {
  id: string;
  provider: string;
  simulated: boolean;
  fetchedAt: string;
  identifiers: { kind: string; externalId: string }[];
  metrics: MarketMetric[];
  rankings: MarketRankingEntry[];
}

/** Lo que devuelve la API; `enabled: false` si la sección está apagada. */
export type MarketData =
  | { enabled: false }
  | {
      enabled: true;
      simulated: boolean;
      /** La revisión está aprobada: ya no se refresca. */
      frozen: boolean;
      completed: boolean;
      hasIdentifiers: boolean;
      refreshAvailableAt: string | null;
      lastRequest: {
        status: "RUNNING" | "SUCCEEDED" | "FAILED";
        errorCode: string | null;
        startedAt: string;
      } | null;
      snapshot: MarketDataSnapshot | null;
    };

const MESSAGES: ResourceMessages = {
  notFound: "No encontramos ese diagnóstico. Puede que ya no exista.",
  conflict: "No se pueden consultar los datos de mercado de este caso.",
};

const base = (diagnosticId: string) =>
  `/diagnostics/${encodeURIComponent(diagnosticId)}/market-data`;

/** La instantánea guardada; nunca consulta al proveedor. */
export function getMarketData(
  token: string,
  diagnosticId: string,
): Promise<MarketData> {
  return callApi(token, base(diagnosticId), MESSAGES);
}

/** Consulta al proveedor y reemplaza la instantánea. */
export function refreshMarketData(
  token: string,
  diagnosticId: string,
): Promise<MarketData> {
  return callApi(token, `${base(diagnosticId)}/refresh`, MESSAGES, {
    method: "POST",
  });
}
