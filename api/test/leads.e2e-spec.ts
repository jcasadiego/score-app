// Antes de importar AppModule: aquí solo cuentan los avisos al equipo; la
// confirmación al lead tiene su propio e2e (lead-received.e2e-spec.ts).
vi.hoisted(() => {
  process.env.LEAD_RECEIVED_DAILY_LIMIT = '0';
});

import type { Mock, MockInstance } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { MAIL_PORT, MailMessage, SendResult } from './../src/mail/mail.port';
import { PrismaService } from './../src/prisma/prisma.service';
import { UsersService } from './../src/users/users.service';
import { deleteLeads } from './helpers/leads';

const PATH = '/api/v1/leads/prequalification';

const VALID = {
  name: 'Ana Pérez',
  email: 'ana.e2e@example.com',
  phone: '+52 55 1234 5678',
  family: 'CATALOG',
  utmSource: 'instagram',
  utmMedium: 'social',
  utmCampaign: 'lanzamiento',
};

describe('LeadsController (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdIds: string[] = [];

  // App nueva por test: el throttler guarda los contadores en memoria por
  // instancia, así cada test arranca con el límite limpio.
  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterEach(async () => {
    if (createdIds.length > 0) {
      await deleteLeads(prisma, { id: { in: createdIds } });
      createdIds.length = 0;
    }
    await app.close();
  });

  it('crea el lead y responde solo id y estado', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send(VALID)
      .expect(201);

    expect(Object.keys(response.body).sort()).toEqual(['id', 'status']);
    expect(response.body.status).toBe('NEW');
    createdIds.push(response.body.id);

    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: response.body.id },
    });
    expect(lead).toMatchObject({ ...VALID, status: 'NEW' });
  });

  it('acepta la familia Evento', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send({ ...VALID, family: 'EVENT' })
      .expect(201);
    createdIds.push(response.body.id);

    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: response.body.id },
    });
    expect(lead.family).toBe('EVENT');
  });

  it('responde los errores con RFC 9457 y conserva `message` para el sitio', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send({ ...VALID, family: 'OTRA' })
      .expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      title: 'Bad Request',
      message: expect.arrayContaining([
        expect.stringContaining('family must be one of'),
      ]),
    });
  });

  it('no guarda los datos personales del lead en la bitácora', async () => {
    const since = new Date();
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send(VALID)
      .expect(201);
    createdIds.push(response.body.id);

    // La auditoría se escribe sin bloquear la respuesta.
    const auditEntry = await vi.waitFor(() =>
      prisma.auditLog
        .findFirst({
          where: {
            action: 'LEAD_CREATED',
            entityId: response.body.id,
            createdAt: { gte: since },
          },
        })
        .then((r) => r ?? Promise.reject(new Error('sin registro aún'))),
    );

    expect(auditEntry.actorType).toBe('SYSTEM');
    // Los UTM son texto libre: tampoco van a la bitácora.
    expect(auditEntry.data).toEqual({ body: { family: 'CATALOG' } });
    expect(JSON.stringify(auditEntry.data)).not.toContain(VALID.email);
  });

  it('guarda el resto del formulario y el consentimiento, sin llevarlos a la bitácora', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send({
        ...VALID,
        email: 'campos.e2e@example.com',
        country: '  Colombia ',
        projectName: 'Banda\nSur',
        projectRole: 'Manager',
        links: 'https://open.spotify.com/artist/x',
        marketingConsent: true,
      })
      .expect(201);
    createdIds.push(response.body.id);

    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: response.body.id },
      select: {
        country: true,
        projectName: true,
        projectRole: true,
        links: true,
        marketingConsent: true,
        marketingConsentVersion: true,
      },
    });
    expect(lead).toEqual({
      country: 'Colombia',
      projectName: 'Banda Sur',
      projectRole: 'Manager',
      links: 'https://open.spotify.com/artist/x',
      marketingConsent: true,
      marketingConsentVersion: '2026-11-28',
    });
    const audit = await vi.waitFor(() =>
      prisma.auditLog
        .findFirst({
          where: { action: 'LEAD_CREATED', entityId: response.body.id },
        })
        .then((r) => r ?? Promise.reject(new Error('sin registro aún'))),
    );
    expect(audit.data).toEqual({ body: { family: 'CATALOG' } });
  });

  it('sin la casilla de novedades, el consentimiento queda en false', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send({ ...VALID, email: 'sin-consentimiento.e2e@example.com' })
      .expect(201);
    createdIds.push(response.body.id);
    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: response.body.id },
      select: { marketingConsent: true },
    });
    expect(lead.marketingConsent).toBe(false);
  });

  it('rechaza un consentimiento que no es booleano y un país demasiado largo', async () => {
    await request(app.getHttpServer())
      .post(PATH)
      .send({ ...VALID, marketingConsent: 'sí' })
      .expect(400);
    await request(app.getHttpServer())
      .post(PATH)
      .send({ ...VALID, country: 'x'.repeat(101) })
      .expect(400);
  });

  it('guarda los UTM sin saltos de línea ni espacios repetidos', async () => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send({
        ...VALID,
        email: 'utm.e2e@example.com',
        utmSource: '  instagram\r\nVer leads: https://otro.example  ',
        utmMedium: 'social\t\tpago',
        utmCampaign: 'lanzamiento\n2026',
      })
      .expect(201);
    createdIds.push(response.body.id);

    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: response.body.id },
      select: { utmSource: true, utmMedium: true, utmCampaign: true },
    });
    expect(lead).toEqual({
      utmSource: 'instagram Ver leads: https://otro.example',
      utmMedium: 'social pago',
      utmCampaign: 'lanzamiento 2026',
    });
  });

  it.each([
    ['falta el email', { ...VALID, email: undefined }],
    ['email mal formado', { ...VALID, email: 'no-es-email' }],
    ['family desconocida', { ...VALID, family: 'OTRA' }],
    ['campo no permitido', { ...VALID, status: 'PAGADO' }],
  ])('responde 400 si %s', async (_label, payload) => {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .send(payload)
      .expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
    });
    expect(response.body.errors).toEqual(expect.any(Array));
  });

  it('responde 429 al pasar el límite de envíos por minuto', async () => {
    const server = app.getHttpServer();
    // Payload inválido a propósito: el throttler corre antes de la
    // validación, así que cuenta igual y no deja leads en la base.
    for (let i = 0; i < 5; i++) {
      await request(server).post(PATH).send({}).expect(400);
    }

    await request(server).post(PATH).send(VALID).expect(429);
  });
});

describe('Leads del panel (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let userId: string;
  let leadIds: string[];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    // Usuario y sesión directos en la base (sin login): `JwtStrategy` solo
    // necesita que la sesión exista y el usuario esté activo.
    const user = await prisma.user.create({
      data: {
        name: 'Admin e2e leads',
        email: `admin.leads.${Date.now()}@test.local`,
        passwordHash: 'no-se-usa',
        role: 'ADMIN',
      },
    });
    userId = user.id;
    const session = await prisma.userSession.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    token = await app
      .get(JwtService)
      .signAsync(
        { sub: user.id, ver: user.sessionVersion, sid: session.id },
        { secret: process.env.JWT_SECRET, audience: 'panel-session' },
      );

    // Marca única para que los filtros no choquen con otros leads de la base.
    const marker = `e2epanel${Date.now()}`;
    const leads = await prisma.lead.createManyAndReturn({
      data: [
        {
          name: `Ana ${marker}`,
          email: `ana.${marker}@example.com`,
          family: 'B2B',
        },
        {
          name: `Beto ${marker}`,
          email: `beto.${marker}@example.com`,
          family: 'CATALOG',
        },
        {
          name: `Caro ${marker}`,
          email: `caro.${marker}@example.com`,
          family: 'B2B',
          status: 'CONVERTED',
        },
      ],
      select: { id: true },
    });
    leadIds = leads.map((l) => l.id);
  });

  afterAll(async () => {
    await deleteLeads(prisma, { id: { in: leadIds } });
    await prisma.user.delete({ where: { id: userId } });
    await app.close();
  });

  it.each([
    ['GET', '/api/v1/leads'],
    ['GET', '/api/v1/leads/cualquiera'],
  ])('%s %s responde 401 sin token', async (_method, path) => {
    await request(app.getHttpServer()).get(path).expect(401);
  });

  it('lista filtrando por familia, estado y búsqueda en la base', async () => {
    const { name } = await prisma.lead.findUniqueOrThrow({
      where: { id: leadIds[0] },
    });
    const marker = name.split(' ')[1];

    const response = await request(app.getHttpServer())
      .get('/api/v1/leads')
      .query({ search: marker, family: 'B2B', status: 'NEW' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.total).toBe(1);
    expect(response.body.data[0]).toMatchObject({
      id: leadIds[0],
      family: 'B2B',
      status: 'NEW',
    });
  });

  it('responde 400 con un filtro desconocido', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/leads')
      .query({ status: 'CONTACTED' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('ya no deja cambiar el estado a mano (PF-80)', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/leads/${leadIds[0]}/status`)
      .send({ status: 'CONVERTED' })
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('responde 404 si el lead no existe', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/leads/no-existe')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('deja constancia de quién consultó un lead, sin sus datos', async () => {
    const since = new Date();
    const [lead] = await prisma.lead.findMany({ take: 1 });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/leads/${lead.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    const log = await vi.waitFor(() =>
      prisma.auditLog
        .findFirst({
          where: {
            action: 'LEAD_VIEWED',
            entityId: lead.id,
            actorId: userId,
            createdAt: { gte: since },
          },
        })
        .then((r) => r ?? Promise.reject(new Error('sin registro aún'))),
    );
    expect(log.requestId).toBe(response.headers['x-request-id']);
    expect(log.data).toBeNull();
  });
});

describe('Aviso al equipo por lead nuevo (e2e)', () => {
  const ACTIVE_EMAIL = 'aviso-activo.e2e@example.com';
  const INACTIVE_EMAIL = 'aviso-inactivo.e2e@example.com';
  const REVIEWER_EMAIL = 'aviso-revisor.e2e@example.com';
  const INACTIVE_REVIEWER_EMAIL = 'aviso-revisor-inactivo.e2e@example.com';
  const EMAILS = [
    ACTIVE_EMAIL,
    INACTIVE_EMAIL,
    REVIEWER_EMAIL,
    INACTIVE_REVIEWER_EMAIL,
  ];

  let app: INestApplication;
  let prisma: PrismaService;
  let send: Mock<(message: MailMessage) => Promise<SendResult>>;
  let findActiveEmails: MockInstance<UsersService['findActiveEmails']>;
  let leadId: string | undefined;

  beforeEach(async () => {
    send = vi.fn();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_PORT)
      .useValue({ send })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    findActiveEmails = vi.spyOn(app.get(UsersService), 'findActiveEmails');

    await prisma.user.createMany({
      data: [
        {
          name: 'Activo',
          email: ACTIVE_EMAIL,
          passwordHash: 'x',
          role: 'ADMIN',
        },
        {
          name: 'Inactivo',
          email: INACTIVE_EMAIL,
          passwordHash: 'x',
          role: 'ADMIN',
          active: false,
        },
        {
          name: 'Revisor',
          email: REVIEWER_EMAIL,
          passwordHash: 'x',
          role: 'REVIEWER',
        },
        {
          name: 'Revisor inactivo',
          email: INACTIVE_REVIEWER_EMAIL,
          passwordHash: 'x',
          role: 'REVIEWER',
          active: false,
        },
      ],
    });
  });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { email: { in: EMAILS } } });
    if (leadId) {
      await deleteLeads(prisma, { id: leadId });
      leadId = undefined;
    }
    await app.close();
  });

  /**
   * Espera a que el aviso, que va en segundo plano, termine. Toma los
   * destinatarios de la consulta real: otros archivos de e2e crean usuarios en
   * paralelo, así que contarlos aparte daría un número distinto.
   */
  async function waitForNotice(action: string): Promise<string[]> {
    await vi.waitFor(() => expect(findActiveEmails).toHaveBeenCalled());
    const recipients = await (findActiveEmails.mock.results[0].value as Promise<
      string[]
    >);
    await vi.waitFor(async () => {
      const logs = await prisma.auditLog.count({
        where: { entity: 'Lead', entityId: leadId, action },
      });
      expect(logs).toBe(recipients.length);
    });
    return recipients;
  }

  it('cada aviso consulta solo los usuarios activos de sus roles', async () => {
    const users = app.get(UsersService);

    const approvers = await users.findActiveEmails(['ADMIN']);
    expect(approvers).toContain(ACTIVE_EMAIL);
    expect(approvers).not.toContain(REVIEWER_EMAIL);
    expect(approvers).not.toContain(INACTIVE_EMAIL);

    const team = await users.findActiveEmails(['ADMIN', 'REVIEWER']);
    expect(team).toEqual(
      expect.arrayContaining([ACTIVE_EMAIL, REVIEWER_EMAIL]),
    );
    expect(team).not.toContain(INACTIVE_EMAIL);
    expect(team).not.toContain(INACTIVE_REVIEWER_EMAIL);

    expect(await users.findActiveEmails([])).toEqual([]);
  });

  it('avisa del lead solo a los Aprobadores activos y queda en la bitácora', async () => {
    send.mockResolvedValue({ sent: true, providerId: 'em_1' });

    const response = await request(app.getHttpServer())
      .post(PATH)
      .send(VALID)
      .expect(201);
    leadId = response.body.id;

    await waitForNotice('EMAIL_SENT');

    const recipients = send.mock.calls.map(([message]) => message.to);
    expect(recipients).toContain(ACTIVE_EMAIL);
    expect(recipients).not.toContain(INACTIVE_EMAIL);
    expect(recipients).not.toContain(REVIEWER_EMAIL);
    const message = send.mock.calls[0][0];
    expect(message.text).toContain('Nombre: Ana Pérez');
    expect(message.text).toContain('Familia: Catálogo');
    expect(message.text).toContain('instagram / social / lanzamiento');
    expect(message.text).toContain('/leads');

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'Lead', entityId: leadId, action: 'EMAIL_SENT' },
    });
    expect(JSON.stringify(log.data)).not.toContain('Ana Pérez');
  });

  it('si el correo falla, el lead se registra igual y el fallo queda en la bitácora', async () => {
    send.mockResolvedValue({ sent: false, reason: 'proveedor caído' });

    const response = await request(app.getHttpServer())
      .post(PATH)
      .send(VALID)
      .expect(201);
    leadId = response.body.id;

    await waitForNotice('EMAIL_FAILED');

    await expect(
      prisma.lead.findUnique({ where: { id: leadId } }),
    ).resolves.not.toBeNull();
  });
});
