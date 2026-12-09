import {
  DiagnosticFamily,
  MarketEntityKind,
  MarketMetricCode,
  MarketRankingKind,
} from '../../../generated/prisma/enums';
import type { MarketDataQuery, MarketIdentifier } from '../market-data.port';
import { FakeMarketDataAdapter } from './fake-market-data.adapter';

const asOf = new Date('2026-12-09T15:00:00Z');
const spotify: MarketIdentifier = {
  kind: MarketEntityKind.SPOTIFY_ARTIST,
  externalId: '4q3ewBCX7sLwd24euuV69X',
};
const youtube: MarketIdentifier = {
  kind: MarketEntityKind.YOUTUBE_HANDLE,
  externalId: '@MiBanda',
};

const query = (
  family: DiagnosticFamily,
  identifiers = [spotify],
): MarketDataQuery => ({
  family,
  identifiers,
  asOf,
});

describe('FakeMarketDataAdapter', () => {
  const adapter = new FakeMarketDataAdapter();

  it('se declara ficticio', () => {
    expect(adapter.simulated).toBe(true);
    expect(adapter.provider).toBe('FAKE');
  });

  it('es determinista: la misma consulta da los mismos números, en cualquier orden', async () => {
    const a = await adapter.fetch(
      query(DiagnosticFamily.PROJECT, [spotify, youtube]),
    );
    const b = await adapter.fetch(
      query(DiagnosticFamily.PROJECT, [youtube, spotify]),
    );
    expect(a).toEqual(b);
    const other = await adapter.fetch(
      query(DiagnosticFamily.PROJECT, [
        { ...spotify, externalId: 'B'.repeat(22) },
      ]),
    );
    expect(other).not.toEqual(a);
  });

  it('F01: oyentes y seguidores con evolución que termina en el valor actual, y listas', async () => {
    const result = await adapter.fetch(query(DiagnosticFamily.PROJECT));
    expect(result.metrics.map((m) => m.code)).toEqual([
      MarketMetricCode.SPOTIFY_MONTHLY_LISTENERS,
      MarketMetricCode.SPOTIFY_FOLLOWERS,
    ]);
    const [listeners] = result.metrics;
    expect(listeners.points).toHaveLength(6);
    expect(listeners.points.at(-1)).toEqual({
      observedAt: new Date('2026-12-01T00:00:00Z'),
      value: listeners.value,
    });
    expect(listeners.points[0].observedAt).toEqual(
      new Date('2026-07-01T00:00:00Z'),
    );
    const kinds = new Set(result.rankings.map((r) => r.kind));
    expect(kinds).toEqual(
      new Set([
        MarketRankingKind.TOP_TRACK,
        MarketRankingKind.PLAYLIST,
        MarketRankingKind.CHART,
        MarketRankingKind.COUNTRY,
        MarketRankingKind.CITY,
      ]),
    );
    for (const entry of result.rankings) {
      if (entry.countryCode) expect(entry.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(entry.position).toBeGreaterThanOrEqual(1);
    }
  });

  it('F01 con solo YouTube trae suscriptores y no los indicadores de Spotify', async () => {
    const result = await adapter.fetch(
      query(DiagnosticFamily.PROJECT, [youtube]),
    );
    expect(result.metrics.map((m) => m.code)).toEqual([
      MarketMetricCode.YOUTUBE_SUBSCRIBERS,
    ]);
  });

  it.each([
    [
      DiagnosticFamily.B2B,
      [MarketRankingKind.LINKED_ARTIST, MarketRankingKind.RELEASE],
    ],
    [
      DiagnosticFamily.CATALOG,
      [
        MarketRankingKind.RECORDING,
        MarketRankingKind.PLAYLIST,
        MarketRankingKind.CHART,
        MarketRankingKind.COUNTRY,
      ],
    ],
    [
      DiagnosticFamily.EVENT,
      [
        MarketRankingKind.LINKED_ARTIST,
        MarketRankingKind.CITY,
        MarketRankingKind.COUNTRY,
      ],
    ],
  ])('%s trae sus listas propias', async (family, kinds) => {
    const result = await adapter.fetch(query(family));
    expect(new Set(result.rankings.map((r) => r.kind))).toEqual(new Set(kinds));
  });

  it('los nombres se marcan como ficticios', async () => {
    const result = await adapter.fetch(query(DiagnosticFamily.CATALOG));
    const named = result.rankings.filter(
      (r) => r.kind !== MarketRankingKind.COUNTRY,
    );
    for (const entry of named) expect(entry.name).toMatch(/ficti/);
  });
});
