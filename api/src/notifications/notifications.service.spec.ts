import type { Mock } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnv } from '../config/validate-env';
import { MailService } from '../mail/mail.service';
import { UsersService } from '../users/users.service';
import { NoticeBudgetService } from './notice-budget.service';
import { NotificationsService } from './notifications.service';

const LEAD = {
  id: 'lead-1',
  name: 'Ana Pérez',
  family: 'CATALOG' as const,
  utmSource: 'instagram',
};

describe('NotificationsService', () => {
  let users: { findActiveEmails: Mock };
  let mail: {
    sendNewLeadNotice: Mock;
    sendLeadReceived: Mock;
    sendDiagnosticCompletedNotice: Mock;
    recordSuppressed: Mock;
  };
  let budget: { consume: Mock };
  let service: NotificationsService;
  let leadReceivedLimit: number;

  beforeEach(() => {
    leadReceivedLimit = 5;
    users = {
      findActiveEmails: vi.fn().mockResolvedValue(['a@mfp.com', 'b@mfp.com']),
    };
    mail = {
      sendNewLeadNotice: vi.fn().mockResolvedValue({ sent: true }),
      sendLeadReceived: vi.fn().mockResolvedValue({ sent: true }),
      sendDiagnosticCompletedNotice: vi.fn().mockResolvedValue({ sent: true }),
      recordSuppressed: vi.fn().mockResolvedValue(undefined),
    };
    budget = { consume: vi.fn().mockResolvedValue(1) };
    const config = {
      get: vi.fn((key: string) =>
        key === 'NEW_LEAD_NOTICE_DAILY_LIMIT'
          ? 3
          : key === 'LEAD_RECEIVED_DAILY_LIMIT'
            ? leadReceivedLimit
            : 'https://panel.example.com',
      ),
    };
    service = new NotificationsService(
      users as unknown as UsersService,
      mail as unknown as MailService,
      config as unknown as ConfigService<ValidatedEnv, true>,
      budget as unknown as NoticeBudgetService,
    );
  });

  it('avisa del lead nuevo a cada destinatario, con enlace a Leads', async () => {
    service.notifyNewLead(LEAD);

    await vi.waitFor(() =>
      expect(mail.sendNewLeadNotice).toHaveBeenCalledTimes(2),
    );
    expect(mail.sendNewLeadNotice).toHaveBeenCalledWith(
      'a@mfp.com',
      expect.objectContaining({
        name: 'Ana Pérez',
        family: 'CATALOG',
        utmSource: 'instagram',
        link: 'https://panel.example.com/leads',
      }),
      { entity: 'Lead', entityId: 'lead-1' },
    );
    expect(mail.sendNewLeadNotice.mock.calls[1][0]).toBe('b@mfp.com');
  });

  it('el lead nuevo va solo a los Aprobadores', async () => {
    service.notifyNewLead(LEAD);

    await vi.waitFor(() =>
      expect(users.findActiveEmails).toHaveBeenCalledOnce(),
    );
    expect(users.findActiveEmails).toHaveBeenCalledWith(['ADMIN']);
  });

  it('el diagnóstico completado va a Revisores y Aprobadores', async () => {
    service.notifyDiagnosticCompleted({
      diagnosticId: 'diag-1',
      leadName: 'Ana Pérez',
      family: 'B2B',
    });

    await vi.waitFor(() =>
      expect(users.findActiveEmails).toHaveBeenCalledOnce(),
    );
    expect(users.findActiveEmails).toHaveBeenCalledWith(['ADMIN', 'REVIEWER']);
  });

  it('avisa del diagnóstico completado con enlace escapado a su detalle', async () => {
    service.notifyDiagnosticCompleted({
      diagnosticId: '../users',
      leadName: 'Ana Pérez',
      family: 'B2B',
    });

    await vi.waitFor(() =>
      expect(mail.sendDiagnosticCompletedNotice).toHaveBeenCalledTimes(2),
    );
    expect(mail.sendDiagnosticCompletedNotice).toHaveBeenCalledWith(
      'a@mfp.com',
      {
        leadName: 'Ana Pérez',
        family: 'B2B',
        link: 'https://panel.example.com/diagnostics/..%2Fusers',
      },
      { entity: 'Diagnostic', entityId: '../users' },
    );
  });

  it('sin destinatarios no envía nada ni falla', async () => {
    users.findActiveEmails.mockResolvedValue([]);

    expect(() => service.notifyNewLead(LEAD)).not.toThrow();

    await vi.waitFor(() =>
      expect(users.findActiveEmails).toHaveBeenCalledOnce(),
    );
    expect(mail.sendNewLeadNotice).not.toHaveBeenCalled();
  });

  it('si falla la consulta de destinatarios, no se propaga a quien avisó', async () => {
    users.findActiveEmails.mockRejectedValue(new Error('db caída'));

    expect(() => service.notifyNewLead(LEAD)).not.toThrow();

    await vi.waitFor(() =>
      expect(users.findActiveEmails).toHaveBeenCalledOnce(),
    );
    expect(mail.sendNewLeadNotice).not.toHaveBeenCalled();
  });

  describe('cupo diario de avisos de lead nuevo (PF-36)', () => {
    it('hasta el cupo, avisa normal', async () => {
      budget.consume.mockResolvedValue(3);

      service.notifyNewLead(LEAD);

      await vi.waitFor(() =>
        expect(mail.sendNewLeadNotice).toHaveBeenCalledTimes(2),
      );
      expect(budget.consume).toHaveBeenCalledWith('NEW_LEAD_NOTICE');
      expect(mail.recordSuppressed).not.toHaveBeenCalled();
    });

    it('pasado el cupo, no envía y deja constancia sin datos del lead', async () => {
      budget.consume.mockResolvedValue(4);

      service.notifyNewLead(LEAD);

      await vi.waitFor(() =>
        expect(mail.recordSuppressed).toHaveBeenCalledOnce(),
      );
      expect(mail.recordSuppressed).toHaveBeenCalledWith(
        'NEW_LEAD_NOTICE',
        'DAILY_LIMIT',
        { entity: 'Lead', entityId: 'lead-1' },
      );
      expect(users.findActiveEmails).not.toHaveBeenCalled();
      expect(mail.sendNewLeadNotice).not.toHaveBeenCalled();
    });

    it('si el contador falla, avisa igual', async () => {
      budget.consume.mockRejectedValue(new Error('db caída'));

      expect(() => service.notifyNewLead(LEAD)).not.toThrow();

      await vi.waitFor(() =>
        expect(mail.sendNewLeadNotice).toHaveBeenCalledTimes(2),
      );
      expect(mail.recordSuppressed).not.toHaveBeenCalled();
    });

    it('si falla la constancia, no se propaga a quien avisó', async () => {
      budget.consume.mockResolvedValue(10);
      mail.recordSuppressed.mockRejectedValue(new Error('bitácora caída'));

      expect(() => service.notifyNewLead(LEAD)).not.toThrow();

      await vi.waitFor(() =>
        expect(mail.recordSuppressed).toHaveBeenCalledOnce(),
      );
      expect(mail.sendNewLeadNotice).not.toHaveBeenCalled();
    });

    it('el diagnóstico completado no gasta el cupo', async () => {
      service.notifyDiagnosticCompleted({
        diagnosticId: 'diag-1',
        leadName: 'Ana Pérez',
        family: 'B2B',
      });

      await vi.waitFor(() =>
        expect(mail.sendDiagnosticCompletedNotice).toHaveBeenCalledTimes(2),
      );
      expect(budget.consume).not.toHaveBeenCalled();
    });
  });

  describe('confirmación al lead', () => {
    const RECEIVED = {
      id: 'lead-1',
      name: 'Ana Pérez',
      email: 'ana@example.com',
    };
    const CONTEXT = { entity: 'Lead', entityId: 'lead-1' };

    it('le escribe al lead con su nombre', async () => {
      service.notifyLeadReceived(RECEIVED);
      await vi.waitFor(() =>
        expect(mail.sendLeadReceived).toHaveBeenCalledWith(
          'ana@example.com',
          { name: 'Ana Pérez' },
          CONTEXT,
        ),
      );
      expect(budget.consume).toHaveBeenCalledWith(
        'LEAD_RECEIVED:ana@example.com',
      );
      expect(budget.consume).toHaveBeenCalledWith('LEAD_RECEIVED');
    });

    it('una sola vez por dirección: la repetida no gasta el cupo global', async () => {
      budget.consume.mockResolvedValueOnce(2);
      service.notifyLeadReceived(RECEIVED);
      await vi.waitFor(() =>
        expect(mail.recordSuppressed).toHaveBeenCalledWith(
          'LEAD_RECEIVED',
          'RECIPIENT_LIMIT',
          CONTEXT,
        ),
      );
      expect(mail.sendLeadReceived).not.toHaveBeenCalled();
      expect(budget.consume).toHaveBeenCalledTimes(1);
    });

    it('pasado el cupo global no envía y deja constancia', async () => {
      budget.consume.mockResolvedValueOnce(1).mockResolvedValueOnce(6);
      service.notifyLeadReceived(RECEIVED);
      await vi.waitFor(() =>
        expect(mail.recordSuppressed).toHaveBeenCalledWith(
          'LEAD_RECEIVED',
          'DAILY_LIMIT',
          CONTEXT,
        ),
      );
      expect(mail.sendLeadReceived).not.toHaveBeenCalled();
    });

    it('si el contador falla, no envía (podría ser un correo ajeno)', async () => {
      budget.consume.mockRejectedValue(new Error('base caída'));
      service.notifyLeadReceived(RECEIVED);
      await vi.waitFor(() => expect(budget.consume).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 10));
      expect(mail.sendLeadReceived).not.toHaveBeenCalled();
    });

    it('con cupo 0 está apagada', async () => {
      leadReceivedLimit = 0;
      service.notifyLeadReceived(RECEIVED);
      await new Promise((r) => setTimeout(r, 10));
      expect(budget.consume).not.toHaveBeenCalled();
      expect(mail.sendLeadReceived).not.toHaveBeenCalled();
    });

    it('si falla el envío, no se propaga a quien registró el lead', async () => {
      mail.sendLeadReceived.mockRejectedValue(new Error('proveedor caído'));
      expect(() => service.notifyLeadReceived(RECEIVED)).not.toThrow();
      await vi.waitFor(() => expect(mail.sendLeadReceived).toHaveBeenCalled());
    });
  });
});
