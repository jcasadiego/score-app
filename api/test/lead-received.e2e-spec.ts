// Antes de importar AppModule: ConfigModule valida el entorno al cargarse. Sin
// avisos al equipo, para contar solo la confirmación al lead.
vi.hoisted(() => {
  process.env.NEW_LEAD_NOTICE_DAILY_LIMIT = '0';
  process.env.LEAD_RECEIVED_DAILY_LIMIT = '1000';
  process.env.THROTTLE_STORAGE = 'memory';
});

import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/bootstrap';
import { MAIL_PORT, MailMessage } from './../src/mail/mail.port';
import { PrismaService } from './../src/prisma/prisma.service';
import { deleteLeads } from './helpers/leads';

/**
 * Confirmación al lead tras el formulario del sitio: le llega un correo de
 * "recibimos tu solicitud", una sola vez por dirección cada 24 h.
 */
describe('Confirmación al lead (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sent: MailMessage[] = [];
  const leadIds: string[] = [];
  const email = `confirmacion-${randomUUID()}.e2e@example.com`;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MAIL_PORT)
      .useValue({
        send: async (message: MailMessage) => {
          sent.push(message);
          return { sent: true, providerId: 'e2e' };
        },
      })
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (leadIds.length > 0) {
      await deleteLeads(prisma, { id: { in: leadIds } });
    }
    await app.close();
  });

  const submit = () =>
    request(app.getHttpServer())
      .post('/api/v1/leads/prequalification')
      .send({ name: 'Ana <b>Pérez</b>', email, family: 'CATALOG' })
      .expect(201)
      .then((response) => {
        leadIds.push(response.body.id as string);
        return response.body.id as string;
      });

  it('le escribe al lead y deja constancia sin su correo', async () => {
    const id = await submit();

    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].to).toBe(email);
    expect(sent[0].subject).toBe('Recibimos tu solicitud de SCORE');
    expect(sent[0].text).toContain('Hemos recibido tu información');
    // Nada escrito en el formulario público va en el correo.
    expect(sent[0].html + sent[0].text).not.toContain('Pérez');

    const log = await vi.waitFor(() =>
      prisma.auditLog
        .findFirst({
          where: {
            action: 'EMAIL_SENT',
            entityId: id,
            data: { path: ['type'], equals: 'LEAD_RECEIVED' },
          },
        })
        .then((r) => r ?? Promise.reject(new Error('sin registro aún'))),
    );
    expect(log.data).toMatchObject({ type: 'LEAD_RECEIVED' });
    expect(JSON.stringify(log.data)).not.toContain(email);
  });

  it('el mismo correo otra vez no recibe un segundo aviso en 24 h', async () => {
    const id = await submit();

    const log = await vi.waitFor(() =>
      prisma.auditLog
        .findFirst({
          // El aviso al equipo (apagado aquí) también deja su EMAIL_SUPPRESSED.
          where: {
            action: 'EMAIL_SUPPRESSED',
            entityId: id,
            data: { path: ['type'], equals: 'LEAD_RECEIVED' },
          },
        })
        .then((r) => r ?? Promise.reject(new Error('sin registro aún'))),
    );
    expect(log.data).toEqual({
      type: 'LEAD_RECEIVED',
      reason: 'RECIPIENT_LIMIT',
    });
    expect(sent).toHaveLength(1);
  });
});
