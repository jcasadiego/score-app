import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiagnosticFamily, UserRole } from '../../generated/prisma/enums';
import { panelLink } from '../config/panel-url';
import { ValidatedEnv } from '../config/validate-env';
import { MailService } from '../mail/mail.service';
import { SendResult } from '../mail/mail.port';
import { UsersService } from '../users/users.service';
import { NoticeBudgetService } from './notice-budget.service';

export interface NewLeadNotification {
  id: string;
  name: string;
  family: DiagnosticFamily;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export interface LeadReceivedNotification {
  id: string;
  name: string;
  email: string;
}

export interface DiagnosticCompletedNotification {
  diagnosticId: string;
  leadName: string;
  family: DiagnosticFamily;
}

/**
 * Quién recibe cada aviso: solo el rol que tiene que actuar (PF-38). El lead
 * nuevo lo atiende el Aprobador, que registra el pago y genera el diagnóstico;
 * el diagnóstico completado lo revisan ambos roles. Los dos roles pueden ver
 * leads y diagnósticos, así que nadie recibe datos que no puede ver en el panel.
 */
export const NOTICE_RECIPIENTS = {
  NEW_LEAD: [UserRole.ADMIN],
  DIAGNOSTIC_COMPLETED: [UserRole.ADMIN, UserRole.REVIEWER],
} as const satisfies Record<string, readonly UserRole[]>;

type Notice = keyof typeof NOTICE_RECIPIENTS;

/**
 * Avisos por correo al equipo: van a los usuarios activos con el rol que
 * corresponde (`NOTICE_RECIPIENTS`). Quien dispara el aviso no lo espera y no puede fallar por él: se procesa en
 * segundo plano y cada envío, bien o mal, queda en Auditoría vía `MailService`.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly users: UsersService,
    private readonly mail: MailService,
    private readonly config: ConfigService<ValidatedEnv, true>,
    private readonly budget: NoticeBudgetService,
  ) {}

  /**
   * Lo dispara el formulario público, así que tiene un cupo global por día
   * (`NEW_LEAD_NOTICE_DAILY_LIMIT`, PF-36): un spam desde muchas IP no puede
   * agotar la cuota de correo que comparten los correos críticos.
   */
  notifyNewLead(lead: NewLeadNotification): void {
    this.notifyTeam(
      'NEW_LEAD',
      (to) =>
        this.mail.sendNewLeadNotice(
          to,
          {
            name: lead.name,
            family: lead.family,
            utmSource: lead.utmSource,
            utmMedium: lead.utmMedium,
            utmCampaign: lead.utmCampaign,
            link: panelLink(this.config, '/leads').href,
          },
          { entity: 'Lead', entityId: lead.id },
        ),
      () => this.withinNewLeadBudget(lead.id),
    );
  }

  /**
   * Confirmación al lead de que llegó su solicitud. Como el formulario es
   * público y cualquiera puede escribir un correo ajeno, sale una sola vez por
   * dirección cada 24 h y con un cupo global por día
   * (`LEAD_RECEIVED_DAILY_LIMIT`). No se espera y nunca hace fallar el
   * registro del lead.
   */
  notifyLeadReceived(lead: LeadReceivedNotification): void {
    const run = async () => {
      if (!(await this.withinLeadReceivedBudget(lead))) return;
      await this.mail.sendLeadReceived(
        lead.email,
        { name: lead.name },
        { entity: 'Lead', entityId: lead.id },
      );
    };
    void run().catch((error: unknown) =>
      this.logger.error(
        'Falló la confirmación al lead',
        error instanceof Error ? error.stack : undefined,
      ),
    );
  }

  /**
   * Lo dispara el envío del diagnóstico (`DiagnosticSessionsService.submit`).
   * El enlace apunta al detalle del panel, `/diagnostics/:id`.
   */
  notifyDiagnosticCompleted(diagnostic: DiagnosticCompletedNotification): void {
    const id = encodeURIComponent(diagnostic.diagnosticId);
    this.notifyTeam('DIAGNOSTIC_COMPLETED', (to) =>
      this.mail.sendDiagnosticCompletedNotice(
        to,
        {
          leadName: diagnostic.leadName,
          family: diagnostic.family,
          link: panelLink(this.config, `/diagnostics/${id}`).href,
        },
        { entity: 'Diagnostic', entityId: diagnostic.diagnosticId },
      ),
    );
  }

  private notifyTeam(
    notice: Notice,
    send: (to: string) => Promise<SendResult>,
    allowed?: () => Promise<boolean>,
  ): void {
    const run = async () => {
      if (allowed && !(await allowed())) return;
      await this.sendToRecipients(NOTICE_RECIPIENTS[notice], send);
    };
    void run().catch((error: unknown) =>
      this.logger.error(
        `Falló el aviso ${notice} al equipo`,
        error instanceof Error ? error.stack : undefined,
      ),
    );
  }

  /**
   * Pasado el cupo no se envía y queda `EMAIL_SUPPRESSED` en la bitácora, uno
   * por lead. Si el contador falla, se envía igual: la protección nunca debe
   * dejar al equipo sin el aviso de un lead real por un error propio.
   */
  private async withinNewLeadBudget(leadId: string): Promise<boolean> {
    const limit = this.config.get('NEW_LEAD_NOTICE_DAILY_LIMIT', {
      infer: true,
    });
    let count: number;
    try {
      count = await this.budget.consume('NEW_LEAD_NOTICE');
    } catch (error) {
      this.logger.error(
        'No se pudo contar el cupo de avisos de lead nuevo; se envía igual',
        error instanceof Error ? error.stack : undefined,
      );
      return true;
    }
    if (count <= limit) return true;

    if (count === limit + 1) {
      this.logger.warn(
        `Se alcanzó el cupo diario de avisos de lead nuevo (${limit}): los siguientes quedan solo en la bitácora`,
      );
    }
    await this.mail.recordSuppressed('NEW_LEAD_NOTICE', 'DAILY_LIMIT', {
      entity: 'Lead',
      entityId: leadId,
    });
    return false;
  }

  /**
   * Primero la dirección (una por 24 h) y después el cupo global, para que los
   * repetidos no lo gasten. Si el contador falla no se envía: a diferencia del
   * aviso al equipo, aquí el riesgo es escribirle a alguien que no lo pidió.
   */
  private async withinLeadReceivedBudget(
    lead: LeadReceivedNotification,
  ): Promise<boolean> {
    const limit = this.config.get('LEAD_RECEIVED_DAILY_LIMIT', {
      infer: true,
    });
    const context = { entity: 'Lead', entityId: lead.id };
    if (limit === 0) return false;
    let perRecipient: number;
    let global: number;
    try {
      // La clave se guarda como hash (NoticeBudgetService): sin el correo.
      perRecipient = await this.budget.consume(`LEAD_RECEIVED:${lead.email}`);
      if (perRecipient > 1) {
        await this.mail.recordSuppressed(
          'LEAD_RECEIVED',
          'RECIPIENT_LIMIT',
          context,
        );
        return false;
      }
      global = await this.budget.consume('LEAD_RECEIVED');
    } catch (error) {
      this.logger.error(
        'No se pudo contar el cupo de confirmaciones al lead; no se envía',
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    }
    if (global <= limit) return true;
    if (global === limit + 1) {
      this.logger.warn(
        `Se alcanzó el cupo diario de confirmaciones al lead (${limit}): las siguientes quedan solo en la bitácora`,
      );
    }
    await this.mail.recordSuppressed('LEAD_RECEIVED', 'DAILY_LIMIT', context);
    return false;
  }

  /** Uno por uno y no en paralelo, para no chocar con el límite del proveedor. */
  private async sendToRecipients(
    roles: readonly UserRole[],
    send: (to: string) => Promise<SendResult>,
  ): Promise<void> {
    for (const email of await this.users.findActiveEmails(roles)) {
      await send(email);
    }
  }
}
