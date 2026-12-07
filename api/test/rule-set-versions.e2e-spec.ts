import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { PrismaClient } from '../generated/prisma/client';
import { UserRole } from '../generated/prisma/enums';
import { sampleWeights } from '../prisma/sample-rule-set';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { AppThrottlerGuard } from './../src/common/app-throttler.guard';
import { PrismaService } from './../src/prisma/prisma.service';
import {
  SCORING_ENGINE_PORT,
  type ScoringEnginePort,
} from './../src/scoring-engine/scoring-engine.port';

/**
 * "Una versión activa y un borrador" es una regla sobre toda la tabla, y una
 * versión activa o retirada no se puede borrar. Por eso este e2e usa una base
 * propia, creada y borrada aquí. Corre con el adapter simulado, que al iniciar
 * activa una versión del sistema sin pesos (la v1).
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const DATABASE = `score_rule_sets_${process.pid}`;
const VERSIONS = '/api/v1/rule-set-versions';

function databaseUrl(name: string): string {
  const url = new URL(process.env.DATABASE_URL as string);
  url.pathname = `/${name}`;
  return url.toString();
}

interface VersionBody {
  id: string;
  number: number;
  status: string;
  weights: {
    profile: string;
    dimension: string;
    axis: string;
    value: number;
  }[];
  createdBy: { id: string; name: string } | null;
  activatedBy: { id: string; name: string } | null;
}

describe('Versiones de pesos del motor (e2e, base propia)', () => {
  const admin = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  let app: INestApplication;
  let prisma: PrismaService;
  let approver: { id: string; token: string };
  let reviewer: { id: string; token: string };

  const server = () => request(app.getHttpServer());
  const as = (user: { token: string }) => ({
    Authorization: `Bearer ${user.token}`,
  });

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

  async function newDraft(): Promise<VersionBody> {
    const { body } = await server()
      .post(VERSIONS)
      .set(as(approver))
      .expect(201);
    return body as VersionBody;
  }

  const putWeights = (number: number, weights: object[]) =>
    server()
      .put(`${VERSIONS}/${number}/weights`)
      .set(as(approver))
      .send({ weights });

  const activate = (number: number) =>
    server().post(`${VERSIONS}/${number}/activate`).set(as(approver));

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
    // `PrismaService` lee la URL al construirse: toda la app usa la base propia.
    process.env.DATABASE_URL = databaseUrl(DATABASE);
    process.env.SCORING_ENGINE_DRIVER = 'stub';

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    approver = await signedIn('aprobador', UserRole.ADMIN);
    reviewer = await signedIn('revisor', UserRole.REVIEWER);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    // FORCE: un trabajo en segundo plano puede seguir con una conexión abierta
    // después de app.close() y bloquear el DROP (55006).
    await admin.$executeRawUnsafe(
      `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`,
    );
    await admin.$disconnect();
    vi.restoreAllMocks();
  });

  describe('permisos', () => {
    it('sin sesión responde 401', async () => {
      await server().get(VERSIONS).expect(401);
    });

    it.each([
      ['post', VERSIONS],
      ['put', `${VERSIONS}/1/weights`],
      ['delete', `${VERSIONS}/1`],
      ['post', `${VERSIONS}/1/activate`],
    ] as const)('Revisor recibe 403 en %s %s', async (method, path) => {
      const { body } = await server()
        [method](path)
        .set(as(reviewer))
        .send({ weights: [] })
        .expect(403);
      expect(body.code).toBe('FORBIDDEN');
    });

    it('Revisor ve el historial y el detalle', async () => {
      const { body } = await server()
        .get(`${VERSIONS}?page=1&pageSize=5`)
        .set(as(reviewer))
        .expect(200);
      expect(body).toMatchObject({ total: 1, page: 1, pageSize: 5 });
      // La del adapter simulado: activa, a nombre del sistema y sin pesos.
      expect(body.data[0]).toMatchObject({
        number: 1,
        status: 'ACTIVE',
        createdBy: null,
        activatedBy: null,
        weightCount: 0,
      });
      await server().get(`${VERSIONS}/1`).set(as(reviewer)).expect(200);
    });

    it('un número de versión inválido responde 400 y uno inexistente 404', async () => {
      await server().get(`${VERSIONS}/abc`).set(as(reviewer)).expect(400);
      await server()
        .get(`${VERSIONS}/99999999999`)
        .set(as(reviewer))
        .expect(400);
      const { body } = await server()
        .get(`${VERSIONS}/9999`)
        .set(as(reviewer))
        .expect(404);
      expect(body.code).toBe('NOT_FOUND');
    });
  });

  describe('ciclo de un borrador', () => {
    let first: VersionBody;

    it('crea el borrador copiando la versión activa (sin pesos)', async () => {
      first = await newDraft();
      expect(first).toMatchObject({
        status: 'DRAFT',
        weights: [],
        createdBy: { id: approver.id, name: 'aprobador' },
      });
    });

    it('no permite un segundo borrador, ni con peticiones simultáneas', async () => {
      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          server().post(VERSIONS).set(as(approver)),
        ),
      );
      expect(responses.map((r) => r.status)).toEqual([409, 409, 409, 409]);
      expect(responses[0].body.code).toBe('RULE_SET_DRAFT_EXISTS');
    });

    it('guarda un borrador incompleto, pero no lo activa', async () => {
      await putWeights(first.number, [
        {
          profile: 'PROJECT',
          dimension: 'STRATEGY',
          axis: 'MATURITY',
          value: 40,
        },
      ]).expect(200);
      const { body } = await activate(first.number).expect(422);
      expect(body.code).toBe('RULE_SET_VERSION_INVALID');
      expect(body.errors).toHaveLength(10);
      expect(body.errors).toContainEqual(
        expect.objectContaining({
          field: 'PROJECT.MATURITY',
          code: 'WEIGHT_MISSING',
        }),
      );
    });

    it('rechaza pesos fuera de rango, repetidos o fuera del catálogo', async () => {
      const weight = {
        profile: 'PROJECT',
        dimension: 'STRATEGY',
        axis: 'MATURITY',
        value: 10,
      };
      const cases = [
        [{ ...weight, value: 101 }],
        [{ ...weight, value: -1 }],
        [{ ...weight, value: 1.5 }],
        [weight, weight],
        [{ ...weight, profile: 'B2B' }],
        [{ ...weight, dimension: 'OTHER' }],
        Array.from({ length: 101 }, () => weight),
      ];
      for (const weights of cases) {
        const { body } = await putWeights(first.number, weights).expect(400);
        expect(body.code).toBe('VALIDATION_FAILED');
      }
      // Lo guardado no cambió.
      const { body } = await server()
        .get(`${VERSIONS}/${first.number}`)
        .set(as(approver))
        .expect(200);
      expect(body.weights).toEqual([
        {
          profile: 'PROJECT',
          dimension: 'STRATEGY',
          axis: 'MATURITY',
          value: 40,
        },
      ]);
    });

    it('dice qué perfil y eje no suma 100', async () => {
      const weights = sampleWeights().map((w) =>
        w.profile === 'EVENT' &&
        w.axis === 'POTENTIAL' &&
        w.dimension === 'DATA'
          ? { ...w, value: w.value + 5 }
          : w,
      );
      await putWeights(first.number, weights).expect(200);
      const { body } = await activate(first.number).expect(422);
      expect(body.errors).toEqual([
        expect.objectContaining({
          field: 'EVENT.POTENTIAL',
          code: 'AXIS_TOTAL_NOT_100',
        }),
      ]);
    });

    it('activa el borrador válido y retira la versión anterior', async () => {
      await putWeights(first.number, sampleWeights()).expect(200);
      const { body } = await activate(first.number).expect(200);
      expect(body).toMatchObject({
        number: first.number,
        status: 'ACTIVE',
        activatedBy: { id: approver.id, name: 'aprobador' },
      });
      expect(body.weights).toHaveLength(100);
      const previous = await prisma.ruleSetVersion.findUniqueOrThrow({
        where: { number: 1 },
      });
      expect(previous.status).toBe('RETIRED');
      expect(previous.retiredAt).not.toBeNull();
    });

    it('el próximo cálculo registra la versión nueva', async () => {
      const engine = app.get<ScoringEnginePort>(SCORING_ENGINE_PORT);
      const output = await engine.evaluate({
        family: 'PROJECT',
        questionnaireVersion: 1,
        answers: {},
      });
      expect(output.ruleSetVersionNumber).toBe(first.number);
    });

    it('una versión activa o retirada no se edita, ni se descarta, ni se reactiva', async () => {
      for (const number of [first.number, 1]) {
        const responses = [
          await putWeights(number, sampleWeights()),
          await server().delete(`${VERSIONS}/${number}`).set(as(approver)),
          await activate(number),
        ];
        for (const response of responses) {
          expect(response.status).toBe(409);
          expect(response.body.code).toBe('RULE_SET_VERSION_NOT_DRAFT');
        }
      }
    });

    it('la base tampoco deja cambiar los pesos de una versión activa', async () => {
      await expect(
        prisma.ruleSetWeight.updateMany({
          where: { ruleSetVersion: { number: first.number } },
          data: { value: 0 },
        }),
      ).rejects.toThrow();
    });

    it('un borrador nuevo copia los pesos de la activa, y se puede descartar', async () => {
      const draft = await newDraft();
      expect(draft.weights).toHaveLength(100);
      await server()
        .delete(`${VERSIONS}/${draft.number}`)
        .set(as(approver))
        .expect(204);
      await server()
        .get(`${VERSIONS}/${draft.number}`)
        .set(as(approver))
        .expect(404);
      // Descartado, se puede abrir otro.
      const again = await newDraft();
      await server()
        .delete(`${VERSIONS}/${again.number}`)
        .set(as(approver))
        .expect(204);
    });

    it('cada escritura queda en la bitácora con su actor y sin los valores', async () => {
      const logs = await prisma.auditLog.findMany({
        where: { entity: 'RuleSetVersion', actorType: 'PANEL_USER' },
        orderBy: { createdAt: 'asc' },
      });
      const actions = logs.map((log) => log.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'RULE_SET_DRAFT_CREATED',
          'RULE_SET_WEIGHTS_UPDATED',
          'RULE_SET_VERSION_ACTIVATED',
          'RULE_SET_DRAFT_DISCARDED',
        ]),
      );
      expect(logs.every((log) => log.actorId === approver.id)).toBe(true);
      const activated = logs.find(
        (log) => log.action === 'RULE_SET_VERSION_ACTIVATED',
      );
      expect(activated?.data).toEqual({ number: first.number, retired: 1 });
      const updated = logs.find(
        (log) => log.action === 'RULE_SET_WEIGHTS_UPDATED',
      );
      expect(Object.keys(updated?.data as object).sort()).toEqual([
        'number',
        'weightCount',
      ]);
      // Los intentos rechazados no dejan registro de éxito.
      expect(
        actions.filter((a) => a === 'RULE_SET_VERSION_ACTIVATED'),
      ).toHaveLength(1);
    });
  });
});
