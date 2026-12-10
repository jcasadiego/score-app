import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { GeminiAiAdapter } from './adapters/gemini-ai.adapter';
import { SimulatedAiAdapter } from './adapters/simulated-ai.adapter';
import { AiProviderError } from './ai-provider.port';
import { AiService } from './ai.service';
import type { AiTask } from './ai.types';
import { ContactDataError } from './minimize';

const SCHEMA = z.object({
  answered: z.number().int().min(0),
  summary: z.string(),
});

const TASK: AiTask<z.infer<typeof SCHEMA>> = {
  use: 'flags',
  prompt: { id: 'test.prompt', version: 'v3', instructions: 'Revisa.' },
  data: { answers: { story: 'Lancé un disco. Escríbeme a ana@correo.com' } },
  schema: SCHEMA,
  subject: { entity: 'Diagnostic', entityId: 'diag-1' },
};

describe('AiService', () => {
  let env: Record<string, unknown>;
  let create: ReturnType<typeof vi.fn>;
  let auditRecord: ReturnType<typeof vi.fn>;
  let service: AiService;

  beforeEach(() => {
    vi.restoreAllMocks();
    env = { AI_TIMEOUT_MS: 5000 };
    create = vi.fn().mockResolvedValue({ id: 'log-1' });
    auditRecord = vi.fn().mockResolvedValue(undefined);
    service = new AiService(
      { aiCallLog: { create } } as unknown as PrismaService,
      { record: auditRecord } as unknown as AuditService,
      { get: (key: string) => env[key] } as unknown as ConfigService<
        never,
        true
      >,
    );
  });

  it('sin configuración usa el simulado: responde con la forma pedida y lo marca', async () => {
    const result = await service.run(TASK);
    expect(result).toEqual({
      ok: true,
      value: { answered: 0, summary: 'Respuesta simulada' },
      simulated: true,
      callLogId: 'log-1',
    });
  });

  it('elige proveedor y modelo por uso, con el general como respaldo', () => {
    env.AI_PROVIDER = 'claude';
    env.AI_MODEL = 'claude-sonnet-5-5';
    env.AI_REPORT_PROVIDER = 'claude';
    expect(service.configFor('flags')).toEqual({
      provider: 'claude',
      model: 'claude-sonnet-5-5',
    });
    expect(service.configFor('report')).toEqual({
      provider: 'claude',
      model: 'claude-sonnet-5-5',
    });
    env.AI_REPORT_MODEL = 'claude-opus-5-5';
    expect(service.configFor('report').model).toBe('claude-opus-5-5');
  });

  it('sin modelo usa el de cada proveedor', () => {
    env.AI_PROVIDER = 'gemini';
    expect(service.configFor('flags')).toEqual({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    });
    env.AI_PROVIDER = 'claude';
    expect(service.configFor('flags').model).toBe('claude-opus-5-5');
  });

  it('el modelo general no pasa a un uso con otro proveedor', () => {
    env.AI_PROVIDER = 'gemini';
    env.AI_MODEL = 'gemini-3.6-flash';
    env.AI_REPORT_PROVIDER = 'claude';
    expect(service.configFor('flags').model).toBe('gemini-3.6-flash');
    expect(service.configFor('report')).toEqual({
      provider: 'claude',
      model: 'claude-opus-5-5',
    });
  });

  it('con gemini llama al adapter de Gemini y estima el costo por el modelo pedido', async () => {
    env.AI_PROVIDER = 'gemini';
    env.GEMINI_API_KEY = 'llave-de-prueba';
    const complete = vi
      .spyOn(GeminiAiAdapter.prototype, 'complete')
      .mockResolvedValue({
        text: '{"answered":2,"summary":"ok"}',
        // Una versión puntual sin precio propio en la tabla.
        servedModel: 'gemini-3.5-flash-lite-001',
        inputTokens: 100_000,
        outputTokens: 10_000,
      });
    const result = await service.run(TASK);
    expect(result).toMatchObject({ ok: true, simulated: false });
    expect(complete.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(create.mock.calls[0][0].data).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      servedModel: 'gemini-3.5-flash-lite-001',
      estimatedCostUsd: 0.055,
    });
  });

  it('desactivada responde "disabled", distinto de un resultado vacío, y no llama a nadie', async () => {
    env.AI_PROVIDER = 'disabled';
    const complete = vi.spyOn(SimulatedAiAdapter.prototype, 'complete');
    expect(await service.run(TASK)).toEqual({ ok: false, reason: 'disabled' });
    expect(complete).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('una respuesta que no cumple la estructura es un error, nunca un dato', async () => {
    vi.spyOn(SimulatedAiAdapter.prototype, 'complete').mockResolvedValue({
      text: '{"answered":"muchas"}',
      servedModel: 'stub',
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(await service.run(TASK)).toEqual({
      ok: false,
      reason: 'invalid_output',
      callLogId: 'log-1',
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      outcome: 'FAILED',
      failureReason: 'invalid_output',
    });
  });

  it('un fallo del proveedor no lanza: devuelve el motivo y queda registrado', async () => {
    vi.spyOn(SimulatedAiAdapter.prototype, 'complete').mockRejectedValue(
      new AiProviderError('timeout'),
    );
    expect(await service.run(TASK)).toEqual({
      ok: false,
      reason: 'timeout',
      callLogId: 'log-1',
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('a la IA solo llegan los datos minimizados y separados de las instrucciones', async () => {
    const complete = vi.spyOn(SimulatedAiAdapter.prototype, 'complete');
    await service.run(TASK);
    const request = complete.mock.calls[0][0];
    expect(request.system).toContain('Revisa.');
    expect(request.system).not.toContain('Lancé un disco');
    expect(request.userContent).toContain('Lancé un disco');
    expect(request.userContent).not.toContain('ana@correo.com');
    expect(request.jsonSchema).not.toHaveProperty('$schema');
  });

  it('un dato de contacto en los datos es un error de quien llama', async () => {
    await expect(
      service.run({ ...TASK, data: { email: 'ana@correo.com' } }),
    ).rejects.toThrow(ContactDataError);
  });

  it('el registro y la bitácora guardan metadatos, nunca contenido', async () => {
    await service.run(TASK);
    const logged = JSON.stringify([
      create.mock.calls[0][0],
      auditRecord.mock.calls[0][0],
    ]);
    expect(create.mock.calls[0][0].data).toMatchObject({
      use: 'flags',
      provider: 'stub',
      model: 'claude-opus-5-5',
      promptId: 'test.prompt',
      promptVersion: 'v3',
      outcome: 'SUCCEEDED',
      entity: 'Diagnostic',
      entityId: 'diag-1',
      estimatedCostUsd: 0,
    });
    expect(auditRecord.mock.calls[0][0]).toMatchObject({
      action: 'AI_TASK_RUN',
      entityId: 'diag-1',
    });
    expect(logged).not.toContain('Lancé un disco');
    expect(logged).not.toContain('Respuesta simulada');
  });

  it('un fallo al registrar no cambia el resultado, pero no hay id del registro', async () => {
    create.mockRejectedValue(new Error('base caída'));
    const result = await service.run(TASK);
    expect(result.ok).toBe(true);
    expect(result.callLogId).toBeUndefined();
  });

  describe('tope por hora (PF-119)', () => {
    let count: ReturnType<typeof vi.fn>;
    let complete: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      count = vi.fn().mockResolvedValue(0);
      service = new AiService(
        { aiCallLog: { create, count } } as unknown as PrismaService,
        { record: auditRecord } as unknown as AuditService,
        { get: (key: string) => env[key] } as unknown as ConfigService<
          never,
          true
        >,
      );
      env.AI_PROVIDER = 'gemini';
      env.GEMINI_API_KEY = 'llave-de-prueba';
      env.AI_MAX_CALLS_PER_HOUR = 5;
      complete = vi
        .spyOn(GeminiAiAdapter.prototype, 'complete')
        .mockResolvedValue({
          text: '{"answered":1,"summary":"ok"}',
          servedModel: 'gemini-3.5-flash-lite',
          inputTokens: 10,
          outputTokens: 5,
        });
    });

    it('al llegar al tope no llama al proveedor, responde call_limit y lo registra sin bitácora', async () => {
      count.mockResolvedValue(5);
      const result = await service.run(TASK);
      expect(result).toEqual({
        ok: false,
        reason: 'call_limit',
        callLogId: 'log-1',
      });
      expect(complete).not.toHaveBeenCalled();
      expect(create.mock.calls[0][0].data).toMatchObject({
        provider: 'gemini',
        outcome: 'FAILED',
        failureReason: 'call_limit',
        durationMs: 0,
      });
      // Nada salió a un tercero.
      expect(auditRecord).not.toHaveBeenCalled();
    });

    it('cuenta solo llamadas reales de alertas e informe, sin las frenadas', async () => {
      count.mockResolvedValue(4);
      expect((await service.run(TASK)).ok).toBe(true);
      const { where } = count.mock.calls[0][0];
      expect(where.use).toEqual({ in: ['flags', 'report'] });
      expect(where.provider).toEqual({ notIn: ['stub', 'simulated'] });
      expect(where.OR).toEqual([
        { failureReason: null },
        { failureReason: { not: 'call_limit' } },
      ]);
    });

    it('sin tope, o con el simulado, ni siquiera cuenta', async () => {
      delete env.AI_MAX_CALLS_PER_HOUR;
      await service.run(TASK);
      env.AI_MAX_CALLS_PER_HOUR = 1;
      env.AI_PROVIDER = 'stub';
      expect((await service.run(TASK)).ok).toBe(true);
      expect(count).not.toHaveBeenCalled();
    });
  });

  it('si falla solo la bitácora, el id del registro de uso sigue llegando', async () => {
    auditRecord.mockRejectedValue(new Error('bitácora caída'));
    expect((await service.run(TASK)).callLogId).toBe('log-1');
  });
});
