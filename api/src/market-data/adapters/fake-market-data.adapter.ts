import {
  DiagnosticFamily,
  MarketDataProvider,
  MarketMetricCode,
  MarketRankingKind,
} from '../../../generated/prisma/enums';
import type {
  MarketDataAdapter,
  MarketDataQuery,
  MarketDataResult,
  MarketMetricData,
  MarketRankingData,
} from '../market-data.port';

const COUNTRIES = ['MX', 'CO', 'ES', 'US', 'AR', 'VE', 'CL', 'PE'];
const CITIES: [string, string][] = [
  ['Ciudad de México', 'MX'],
  ['Bogotá', 'CO'],
  ['Madrid', 'ES'],
  ['Medellín', 'CO'],
  ['Buenos Aires', 'AR'],
  ['Caracas', 'VE'],
  ['Santiago', 'CL'],
  ['Lima', 'PE'],
];
/** Meses de evolución que devuelve. */
const HISTORY_MONTHS = 6;

/** FNV-1a de 32 bits: la misma consulta da siempre los mismos números. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** Mulberry32: generador determinista a partir de la semilla. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Datos ficticios deterministas (PF-114) para construir y probar el panel sin
 * proveedor: mismos ids, familia y fecha de corte, mismos números. Los nombres
 * dicen "ficticio" para que nadie los confunda con datos reales. Nunca corre con
 * `APP_ENV=production` (`validate-env.ts`).
 */
export class FakeMarketDataAdapter implements MarketDataAdapter {
  readonly provider = MarketDataProvider.FAKE;
  readonly simulated = true;

  fetch(query: MarketDataQuery): Promise<MarketDataResult> {
    const key = query.identifiers
      .map((identifier) => `${identifier.kind}:${identifier.externalId}`)
      .sort()
      .join('|');
    const random = generator(hash(`${query.family}|${key}`));
    const between = (min: number, max: number) =>
      Math.round(min + random() * (max - min));

    const hasSpotify = query.identifiers.some((identifier) =>
      identifier.kind.startsWith('SPOTIFY_'),
    );
    const hasYoutube = query.identifiers.some((identifier) =>
      identifier.kind.startsWith('YOUTUBE_'),
    );

    const metric = (
      code: MarketMetricCode,
      min: number,
      max: number,
    ): MarketMetricData => {
      const value = between(min, max);
      const points = Array.from({ length: HISTORY_MONTHS }, (_, i) => {
        const monthsBack = HISTORY_MONTHS - 1 - i;
        const observedAt = new Date(
          Date.UTC(
            query.asOf.getUTCFullYear(),
            query.asOf.getUTCMonth() - monthsBack,
            1,
          ),
        );
        // Crece hacia el valor actual, con algo de ruido.
        const factor = 1 - monthsBack * (0.04 + random() * 0.04);
        return {
          observedAt,
          value: monthsBack === 0 ? value : Math.round(value * factor),
        };
      });
      return { code, value, points };
    };

    const list = (
      kind: MarketRankingKind,
      label: string,
      size: number,
      range?: [number, number],
    ): MarketRankingData[] => {
      const values = range
        ? Array.from({ length: size }, () => between(range[0], range[1])).sort(
            (a, b) => b - a,
          )
        : [];
      return Array.from({ length: size }, (_, i) => ({
        kind,
        position: i + 1,
        name: `${label} ${i + 1}`,
        ...(range && { value: values[i] }),
      }));
    };

    const territories = (
      kind: typeof MarketRankingKind.COUNTRY | typeof MarketRankingKind.CITY,
      size: number,
      range: [number, number],
    ): MarketRankingData[] => {
      const offset = between(0, COUNTRIES.length - 1);
      const values = Array.from({ length: size }, () =>
        between(range[0], range[1]),
      ).sort((a, b) => b - a);
      return Array.from({ length: size }, (_, i) => {
        if (kind === MarketRankingKind.COUNTRY) {
          const code = COUNTRIES[(offset + i) % COUNTRIES.length];
          return {
            kind,
            position: i + 1,
            name: code,
            countryCode: code,
            value: values[i],
          };
        }
        const [city, code] = CITIES[(offset + i) % CITIES.length];
        return {
          kind,
          position: i + 1,
          name: city,
          countryCode: code,
          value: values[i],
        };
      });
    };

    const metrics: MarketMetricData[] = [];
    const rankings: MarketRankingData[] = [];
    switch (query.family) {
      case DiagnosticFamily.PROJECT:
        if (hasSpotify) {
          metrics.push(
            metric(MarketMetricCode.SPOTIFY_MONTHLY_LISTENERS, 2_000, 250_000),
            metric(MarketMetricCode.SPOTIFY_FOLLOWERS, 500, 60_000),
          );
        }
        if (hasYoutube) {
          metrics.push(
            metric(MarketMetricCode.YOUTUBE_SUBSCRIBERS, 300, 80_000),
          );
        }
        rankings.push(
          ...list(
            MarketRankingKind.TOP_TRACK,
            'Canción ficticia',
            5,
            [10_000, 900_000],
          ),
          ...list(
            MarketRankingKind.PLAYLIST,
            'Playlist ficticia',
            5,
            [1_000, 400_000],
          ),
          ...list(MarketRankingKind.CHART, 'Chart ficticio', 3),
          ...territories(MarketRankingKind.COUNTRY, 5, [500, 80_000]),
          ...territories(MarketRankingKind.CITY, 5, [200, 30_000]),
        );
        break;
      case DiagnosticFamily.B2B:
        rankings.push(
          ...list(
            MarketRankingKind.LINKED_ARTIST,
            'Artista ficticio',
            5,
            [1_000, 300_000],
          ),
          ...list(MarketRankingKind.RELEASE, 'Lanzamiento ficticio', 5),
        );
        break;
      case DiagnosticFamily.CATALOG:
        metrics.push(
          metric(MarketMetricCode.CATALOG_STREAMS, 50_000, 5_000_000),
        );
        rankings.push(
          ...list(
            MarketRankingKind.RECORDING,
            'Grabación ficticia',
            5,
            [5_000, 2_000_000],
          ),
          ...list(
            MarketRankingKind.PLAYLIST,
            'Playlist ficticia',
            5,
            [1_000, 400_000],
          ),
          ...list(MarketRankingKind.CHART, 'Chart ficticio', 3),
          ...territories(MarketRankingKind.COUNTRY, 5, [1_000, 500_000]),
        );
        break;
      case DiagnosticFamily.EVENT:
        rankings.push(
          ...list(
            MarketRankingKind.LINKED_ARTIST,
            'Artista ficticio del cartel',
            5,
            [1_000, 500_000],
          ),
          ...territories(MarketRankingKind.CITY, 5, [500, 60_000]),
          ...territories(MarketRankingKind.COUNTRY, 5, [1_000, 150_000]),
        );
        break;
    }
    return Promise.resolve({ metrics, rankings });
  }
}
