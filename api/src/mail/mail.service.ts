import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditActorType } from '../../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { ValidatedEnv } from '../config/validate-env';
import { MAIL_PORT, MailPort, SendResult } from './mail.port';
import {
  accountLockedEmail,
  AccountLockedData,
  diagnosticCompletedNoticeEmail,
  DiagnosticCompletedNoticeData,
  diagnosticLinkEmail,
  linkRecoveryEmail,
  LinkMailData,
  newLeadNoticeEmail,
  NewLeadNoticeData,
  passwordResetEmail,
  passwordSetupEmail,
  reportLinkEmail,
  PasswordSetupReason,
  SecurityAlertData,
  securityAlertEmail,
  SecurityNoticeData,
  securityNoticeEmail,
  LeadReceivedData,
  leadReceivedEmail,
} from './templates/emails';
import { RenderedEmail } from './templates/base-template';

export type MailType =
  | 'DIAGNOSTIC_LINK'
  | 'LINK_RECOVERY'
  | 'REPORT_LINK'
  | 'PASSWORD_RESET'
  | 'PASSWORD_SETUP'
  | 'SECURITY_NOTICE'
  | 'ACCOUNT_LOCKED_NOTICE'
  | 'LEAD_RECEIVED'
  | 'NEW_LEAD_NOTICE'
  | 'DIAGNOSTIC_COMPLETED_NOTICE'
  | 'SECURITY_ALERT';

/** Por qué no se intentó un correo (`EMAIL_SUPPRESSED`). */
export type MailSuppressedReason =
  | 'DAILY_LIMIT'
  /** Ya se le envió el mismo correo a esa dirección en la ventana (24 h). */
  | 'RECIPIENT_LIMIT';

/** A qué se asocia el envío en la bitácora (ej. el Caso que lo pidió). */
export interface MailContext {
  entity?: string;
  entityId?: string;
  actorType?: AuditActorType;
  actorId?: string;
}

export interface LinkMailRecipient extends LinkMailData {
  to: string;
}

const EMAIL_PATTERN = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+/g;

/**
 * Quita las direcciones de correo de un texto (el motivo que devuelve el
 * proveedor puede citar al destinatario): ni el log ni la bitácora llevan la
 * dirección, ni siquiera enmascarada (decisión de José, 2026-11-13). Quién
 * recibió qué se reconstruye por la entidad (`entityId`).
 */
export function stripEmails(text: string): string {
  return text.replace(EMAIL_PATTERN, '[correo]');
}

/**
 * Única puerta de salida de correo de la API: los módulos piden "enviar
 * este correo" y no saben qué proveedor hay detrás (`MAIL_PORT`).
 * Nunca lanza: devuelve `{ sent: false, reason }` y cada intento, bien
 * o mal, queda en la bitácora — sin el enlace ni el contenido del correo.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Inject(MAIL_PORT) private readonly provider: MailPort,
    private readonly audit: AuditService,
    private readonly config: ConfigService<ValidatedEnv, true>,
  ) {}

  sendDiagnosticLink(
    recipient: LinkMailRecipient,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'DIAGNOSTIC_LINK',
      recipient.to,
      diagnosticLinkEmail(recipient, this.brand()),
      context,
    );
  }

  sendLinkRecovery(
    recipient: LinkMailRecipient,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'LINK_RECOVERY',
      recipient.to,
      linkRecoveryEmail(recipient, this.brand()),
      context,
    );
  }

  /** El enlace de descarga del informe entregado (PF-42). */
  sendReportLink(
    recipient: LinkMailRecipient & { ttlDays: number; updated?: boolean },
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'REPORT_LINK',
      recipient.to,
      reportLinkEmail(recipient, this.brand()),
      context,
    );
  }

  sendPasswordReset(
    recipient: LinkMailRecipient,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'PASSWORD_RESET',
      recipient.to,
      passwordResetEmail(recipient, this.brand()),
      context,
    );
  }

  sendPasswordSetup(
    recipient: LinkMailRecipient & {
      reason: PasswordSetupReason;
      ttlHours: number;
    },
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'PASSWORD_SETUP',
      recipient.to,
      passwordSetupEmail(recipient, this.brand()),
      context,
    );
  }

  sendSecurityNotice(
    to: string,
    data: SecurityNoticeData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'SECURITY_NOTICE',
      to,
      securityNoticeEmail(data, this.brand()),
      context,
    );
  }

  sendAccountLocked(
    to: string,
    data: AccountLockedData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'ACCOUNT_LOCKED_NOTICE',
      to,
      accountLockedEmail(data, this.brand()),
      context,
    );
  }

  /** Confirmación al lead de que llegó su solicitud (formulario del sitio). */
  sendLeadReceived(
    to: string,
    data: LeadReceivedData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'LEAD_RECEIVED',
      to,
      leadReceivedEmail(data, this.brand()),
      context,
    );
  }

  sendNewLeadNotice(
    to: string,
    data: NewLeadNoticeData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'NEW_LEAD_NOTICE',
      to,
      newLeadNoticeEmail(data, this.brand()),
      context,
    );
  }

  sendDiagnosticCompletedNotice(
    to: string,
    data: DiagnosticCompletedNoticeData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'DIAGNOSTIC_COMPLETED_NOTICE',
      to,
      diagnosticCompletedNoticeEmail(data, this.brand()),
      context,
    );
  }

  /** Alerta de seguridad al correo de soporte (PF-55). */
  sendSecurityAlert(
    to: string,
    data: SecurityAlertData,
    context?: MailContext,
  ): Promise<SendResult> {
    return this.send(
      'SECURITY_ALERT',
      to,
      securityAlertEmail(data, this.brand()),
      context,
    );
  }

  /**
   * Un correo que no se intentó a propósito (ej. el cupo de avisos, PF-36):
   * solo queda en la bitácora, con el tipo y el motivo.
   */
  async recordSuppressed(
    type: MailType,
    reason: MailSuppressedReason,
    context: MailContext = {},
  ): Promise<void> {
    await this.recordAudit('EMAIL_SUPPRESSED', { type, reason }, context);
  }

  private brand() {
    return { logoUrl: this.config.get('MAIL_LOGO_URL', { infer: true }) };
  }

  private async send(
    type: MailType,
    to: string,
    email: RenderedEmail,
    context: MailContext = {},
  ): Promise<SendResult> {
    let result: SendResult;
    try {
      result = await this.provider.send({ to, ...email });
    } catch (error) {
      result = {
        sent: false,
        reason: error instanceof Error ? error.message : 'error desconocido',
      };
    }
    if ('reason' in result)
      result = { ...result, reason: stripEmails(result.reason) };

    // `in` y no `!result.sent`: sin strictNullChecks, TS no estrecha la
    // unión por el literal booleano.
    if ('reason' in result) {
      this.logger.warn(`No se pudo enviar ${type}: ${result.reason}`);
    }

    await this.recordAudit(
      result.sent ? 'EMAIL_SENT' : 'EMAIL_FAILED',
      {
        type,
        ...('reason' in result
          ? { reason: result.reason }
          : { providerId: result.providerId }),
      },
      context,
    );
    return result;
  }

  private async recordAudit(
    action: 'EMAIL_SENT' | 'EMAIL_FAILED' | 'EMAIL_SUPPRESSED',
    data: { type: MailType; reason?: string; providerId?: string },
    context: MailContext,
  ) {
    try {
      await this.audit.record({
        actorType: context.actorType ?? AuditActorType.SYSTEM,
        actorId: context.actorId,
        action,
        entity: context.entity ?? 'Email',
        entityId: context.entityId,
        data,
      });
    } catch (error) {
      // La bitácora caída tampoco debe romper la operación que pidió el correo.
      this.logger.error(
        `No se pudo registrar en la bitácora el envío ${data.type}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
