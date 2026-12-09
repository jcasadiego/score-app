import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { PrismaClient } from '../generated/prisma/client';
import {
  DiagnosticFamily,
  ExternalPlatform,
  UserRole,
} from '../generated/prisma/enums';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { AppThrottlerGuard } from './../src/common/app-throttler.guard';
import { MAIL_PORT } from './../src/mail/mail.port';
import { FakeMarketDataAdapter } from './../src/market-data/adapters/fake-market-data.adapter';
import {
  MARKET_DATA_ADAPTER,
  MarketDataAdapterError,
  type MarketDataQuery,
} from './../src/market-data/market-data.port';
import { PrismaService } from './../src/prisma/prisma.service';

/**
 * Datos de mercado de contraste (PF-114) con el adapter ficticio envuelto para
 * que la prueba lo haga fallar o esperar. Base propia: la bitácora no se borra.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const DATABASE = `score_market_data_${process.pid}`;
const DIAGNOSTICS = '/api/v1/diagnostics';
const ARTIST = '4q3ewBCX7sLwd24euuV69X';

function databaseUrl(name: string): string {
  const url = new URL(process.env.DATABASE_URL as string);
  url.pathname = `/${name}`;
  return url.toString();
}

const fake = new FakeMarketDataAdapter();
const provider = {
  provider: fake.provider,
  simulated: fake.simulated,
  mode: 'ok' as 'ok' | 'error' | 'unavailable' | 'invalid',
  gate: null as Promise<void> | null,
  calls: 0,
  async fetch(query: MarketDataQuery) {
    this.calls += 1;
    if (this.gate) await this.gate;
    if (this.mode === 'error') {
      throw new MarketDataAdapterError('PROVIDER_ERROR');
    }
    if (this.mode === 'unavailable') {
      throw new MarketDataAdapterError('UNAVAILABLE');
    }
    const result = await fake.fetch(query);
    if (this.mode === 'invalid') {
      // Un código de país que la base rechaza (CHECK).
      result.rankings[0] = { ...result.rankings[0], countryCode: 'xx' };
    }
    return result;
  },
};

describe('Datos de mercado (e2e, base propia)', () => {
  const admin = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let app: INestApplication;
  let prisma: PrismaService;
  let approver: { id: string; token: string };
  let reviewer: { id: string; token: string };
  const versions = new Map<DiagnosticFamily, string>();
  let count = 0;

  const server = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const marketData = (id: string) => `${DIAGNOSTICS}/${id}/market-data`;
  const refresh = (id: string, token = reviewer.token) =>
    server()
      .post(`${marketData(id)}/refresh`)
      .set(as(token));

  async function signedIn(name: string, role: UserRole) {
    const user = await prisma.user.create({
      data: { name, email: `${name}@test.local`, passwordHash: 'x', role },
    });
    const session = await prisma.userSession.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const token = await app
      .get(JwtService)
      .signAsync(
        { sub: user.id, ver: user.sessionVersion, sid: session.id },
        { secret: process.env.JWT_SECRET, audience: 'panel-session' },
      );
    return { id: user.id, token };
  }

  async function version(family: DiagnosticFamily) {
    const existing = versions.get(family);
    if (existing) return existing;
    const created = await prisma.questionnaireVersion.create({
      data: {
        family,
        versionNumber: 1,
        status: 'PUBLISHED',
        createdById: approver.id,
        publishedById: approver.id,
        publishedAt: new Date(),
      },
    });
    versions.set(family, created.id);
    return created.id;
  }

  /** Diagnóstico enviado por el cliente, con sus enlaces. */
  async function diagnostic(
    options: {
      family?: DiagnosticFamily;
      completed?: boolean;
      links?: { platform: ExternalPlatform; url: string }[];
    } = {},
  ) {
    count += 1;
    const family = options.family ?? DiagnosticFamily.PROJECT;
    const lead = await prisma.lead.create({
      data: {
        name: `Cliente ${count}`,
        email: `cliente${count}@test.local`,
        family,
      },
    });
    const completed = options.completed ?? true;
    const created = await prisma.diagnostic.create({
      data: {
        leadId: lead.id,
        questionnaireVersionId: await version(family),
        createdById: approver.id,
        creationReason: 'Cortesía para la prueba',
        status: completed ? 'COMPLETED' : 'IN_PROGRESS',
        completedAt: completed ? new Date() : null,
        externalLinks: {
          create: options.links ?? [
            {
              platform: ExternalPlatform.SPOTIFY,
              url: `https://open.spotify.com/artist/${ARTIST}`,
            },
            {
              platform: ExternalPlatform.YOUTUBE,
              url: 'https://www.youtube.com/@BandaDePrueba',
            },
          ],
        },
      },
    });
    return created.id;
  }

  /** Simula que pasó el intervalo mínimo desde la última consulta. */
  const ageRequests = (diagnosticId: string) =>
    prisma.marketDataRequest.updateMany({
      where: { diagnosticId },
      data: { startedAt: new Date(Date.now() - 11 * 60_000) },
    });

  beforeAll(async () => {
    vi.spyOn(AppThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await admin.$executeRawUnsafe(
      `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`,
    );
    await admin.$executeRawUnsafe(`CREATE DATABASE ${DATABASE}`);
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: databaseUrl(DATABASE) },
      stdio: 'pipe',
    });
    process.env.DATABASE_URL = databaseUrl(DATABASE);

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_PORT)
      .useValue({ send: async () => ({ sent: true, providerId: 'e2e' }) })
      .overrideProvider(MARKET_DATA_ADAPTER)
      .useValue(provider)
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    approver = await signedIn('aprobador', UserRole.ADMIN);
    reviewer = await signedIn('revisor', UserRole.REVIEWER);
  }, 60_000);

  afterEach(() => {
    provider.mode = 'ok';
    provider.gate = null;
  });

  afterAll(async () => {
    await app?.close();
    await admin.$executeRawUnsafe(
      `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`,
    );
    await admin.$disconnect();
    vi.restoreAllMocks();
  });

  it('abrir el caso no consulta al proveedor; la primera consulta la pide una persona', async () => {
    const id = await diagnostic();
    const calls = provider.calls;
    const { body } = await server()
      .get(marketData(id))
      .set(as(reviewer.token))
      .expect(200);
    expect(body).toMatchObject({
      enabled: true,
      simulated: true,
      frozen: false,
      completed: true,
      hasIdentifiers: true,
      refreshAvailableAt: null,
      lastRequest: null,
      snapshot: null,
    });
    expect(provider.calls).toBe(calls);

    const { body: refreshed } = await refresh(id).expect(200);
    expect(refreshed.snapshot).toMatchObject({
      provider: 'FAKE',
      simulated: true,
      identifiers: [
        { kind: 'SPOTIFY_ARTIST', externalId: ARTIST },
        { kind: 'YOUTUBE_HANDLE', externalId: '@BandaDePrueba' },
      ],
    });
    expect(
      refreshed.snapshot.metrics.map((m: { code: string }) => m.code),
    ).toEqual([
      'SPOTIFY_MONTHLY_LISTENERS',
      'SPOTIFY_FOLLOWERS',
      'YOUTUBE_SUBSCRIBERS',
    ]);
    expect(typeof refreshed.snapshot.metrics[0].value).toBe('number');
    expect(refreshed.snapshot.metrics[0].points).toHaveLength(6);
    expect(refreshed.lastRequest.status).toBe('SUCCEEDED');
    expect(refreshed.refreshAvailableAt).not.toBeNull();

    // Ver y refrescar quedan en la bitácora, sin cifras ni ids del artista.
    const logs = await prisma.auditLog.findMany({
      where: { entityId: id, action: { startsWith: 'MARKET_DATA_' } },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((log) => log.action)).toEqual([
      'MARKET_DATA_VIEWED',
      'MARKET_DATA_REFRESHED',
    ]);
    expect(logs[1].actorId).toBe(reviewer.id);
    expect(JSON.stringify(logs)).not.toContain(ARTIST);
    expect(logs[1].data).toMatchObject({ outcome: 'SUCCEEDED' });
  });

  it('refrescar dos veces seguidas da 429 y no duplica la instantánea', async () => {
    const id = await diagnostic();
    await refresh(id).expect(200);
    const res = await refresh(id, approver.token).expect(429);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body.code).toBe('MARKET_DATA_REFRESH_TOO_SOON');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(
      await prisma.marketDataRequest.count({ where: { diagnosticId: id } }),
    ).toBe(1);

    // Pasado el intervalo, reemplaza la instantánea en vez de sumar otra.
    await ageRequests(id);
    await refresh(id, approver.token).expect(200);
    const snapshots = await prisma.marketDataSnapshot.findMany({
      where: { diagnosticId: id },
      include: { metrics: { include: { points: true } }, rankings: true },
    });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].metrics).toHaveLength(3);
    expect(snapshots[0].metrics[0].points).toHaveLength(6);
    expect(snapshots[0].rankings).toHaveLength(23);
  });

  it('dos refrescos a la vez consultan al proveedor una sola vez', async () => {
    const id = await diagnostic();
    let open!: () => void;
    provider.gate = new Promise((resolve) => (open = resolve));
    const calls = provider.calls;
    const first = refresh(id).then((res) => res.status);
    // Espera a que la primera reserve la consulta.
    for (let i = 0; i < 100; i++) {
      if (await prisma.marketDataRequest.count({ where: { diagnosticId: id } }))
        break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const second = await refresh(id, approver.token);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('MARKET_DATA_REFRESH_IN_PROGRESS');
    open();
    expect(await first).toBe(200);
    expect(provider.calls - calls).toBe(1);
  });

  it('si el proveedor falla da 502 o 503, conserva la instantánea y deja reintentar enseguida', async () => {
    const id = await diagnostic();
    await refresh(id).expect(200);
    const before = await prisma.marketDataSnapshot.findUniqueOrThrow({
      where: { diagnosticId: id },
    });
    await ageRequests(id);

    provider.mode = 'error';
    const failed = await refresh(id).expect(502);
    expect(failed.headers['content-type']).toContain(
      'application/problem+json',
    );
    expect(failed.body.code).toBe('MARKET_DATA_PROVIDER_ERROR');

    provider.mode = 'unavailable';
    const unavailable = await refresh(id).expect(503);
    expect(unavailable.body.code).toBe('MARKET_DATA_PROVIDER_UNAVAILABLE');

    const { body } = await server()
      .get(marketData(id))
      .set(as(reviewer.token))
      .expect(200);
    expect(body.snapshot.fetchedAt).toBe(before.fetchedAt.toISOString());
    expect(body.lastRequest).toMatchObject({
      status: 'FAILED',
      errorCode: 'UNAVAILABLE',
    });
    expect(body.refreshAvailableAt).toBeNull();

    provider.mode = 'ok';
    await refresh(id).expect(200);
  });

  it('si el proveedor devuelve datos que la base rechaza, da 502 y no deja la consulta colgada', async () => {
    const id = await diagnostic();
    provider.mode = 'invalid';
    const res = await refresh(id).expect(502);
    expect(res.body.code).toBe('MARKET_DATA_PROVIDER_ERROR');
    const [request] = await prisma.marketDataRequest.findMany({
      where: { diagnosticId: id },
    });
    expect(request).toMatchObject({
      status: 'FAILED',
      errorCode: 'INVALID_DATA',
    });
    expect(
      await prisma.marketDataSnapshot.count({ where: { diagnosticId: id } }),
    ).toBe(0);
    provider.mode = 'ok';
    await refresh(id).expect(200);
  });

  it('con la revisión aprobada la instantánea queda fija; al reabrir se puede refrescar', async () => {
    const id = await diagnostic();
    await refresh(id).expect(200);
    await ageRequests(id);
    const review = await prisma.review.create({
      data: { diagnosticId: id, status: 'APPROVED' },
    });

    const res = await refresh(id).expect(409);
    expect(res.body.code).toBe('MARKET_DATA_FROZEN');
    const { body } = await server()
      .get(marketData(id))
      .set(as(reviewer.token))
      .expect(200);
    expect(body.frozen).toBe(true);
    expect(body.snapshot).not.toBeNull();

    await prisma.review.update({
      where: { id: review.id },
      data: { status: 'PENDING' },
    });
    await refresh(id).expect(200);
  });

  it('si la revisión se aprueba mientras se consulta, descarta el resultado', async () => {
    const id = await diagnostic();
    let open!: () => void;
    provider.gate = new Promise((resolve) => (open = resolve));
    const pending = refresh(id);
    const response = pending.then((res) => res);
    for (let i = 0; i < 100; i++) {
      if (await prisma.marketDataRequest.count({ where: { diagnosticId: id } }))
        break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await prisma.review.create({
      data: { diagnosticId: id, status: 'APPROVED' },
    });
    open();
    const res = await response;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('MARKET_DATA_FROZEN');
    expect(
      await prisma.marketDataSnapshot.count({ where: { diagnosticId: id } }),
    ).toBe(0);
  });

  it('solo consulta diagnósticos enviados y con un enlace consultable', async () => {
    const draft = await diagnostic({ completed: false });
    expect((await refresh(draft).expect(409)).body.code).toBe(
      'DIAGNOSTIC_NOT_COMPLETED',
    );

    const noLinks = await diagnostic({
      links: [
        {
          platform: ExternalPlatform.INSTAGRAM,
          url: 'https://instagram.com/banda',
        },
        { platform: ExternalPlatform.SPOTIFY, url: 'https://spotify.link/abc' },
      ],
    });
    const { body } = await server()
      .get(marketData(noLinks))
      .set(as(reviewer.token))
      .expect(200);
    expect(body.hasIdentifiers).toBe(false);
    expect((await refresh(noLinks).expect(409)).body.code).toBe(
      'MARKET_DATA_NO_IDENTIFIERS',
    );
    expect(
      await prisma.marketDataRequest.count({
        where: { diagnosticId: noLinks },
      }),
    ).toBe(0);

    await refresh('no-existe').expect(404);
    await server()
      .get(marketData('no-existe'))
      .set(as(reviewer.token))
      .expect(404);
  });

  it('cada familia guarda sus indicadores (F04: tracción del cartel por ciudad y país)', async () => {
    const id = await diagnostic({ family: DiagnosticFamily.EVENT });
    const { body } = await refresh(id).expect(200);
    const kinds = new Set(
      body.snapshot.rankings.map((r: { kind: string }) => r.kind),
    );
    expect(kinds).toEqual(new Set(['LINKED_ARTIST', 'CITY', 'COUNTRY']));
    expect(body.snapshot.metrics).toEqual([]);
  });

  it('sin sesión no se ve ni se refresca', async () => {
    const id = await diagnostic();
    await server().get(marketData(id)).expect(401);
    await server()
      .post(`${marketData(id)}/refresh`)
      .expect(401);
  });
});
