import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, type AiProviderRequest } from '../ai-provider.port';
import { GeminiAiAdapter } from './gemini-ai.adapter';

const REQUEST: AiProviderRequest = {
  model: 'gemini-3.5-flash-lite',
  system: 'Instrucciones',
  userContent: '<client_data>{}</client_data>',
  jsonSchema: {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  },
  maxOutputTokens: 1000,
  timeoutMs: 5000,
};

const KEY = 'llave-de-prueba';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const reply = (overrides: object = {}) => ({
  candidates: [
    {
      finishReason: 'STOP',
      content: { role: 'model', parts: [{ text: '{"ok":true}' }] },
    },
  ],
  usageMetadata: {
    promptTokenCount: 120,
    candidatesTokenCount: 30,
    thoughtsTokenCount: 10,
  },
  modelVersion: 'gemini-3.5-flash-lite',
  ...overrides,
});

function adapterWith(fetchFn: ReturnType<typeof vi.fn>) {
  return new GeminiAiAdapter({
    apiKey: KEY,
    fetch: fetchFn as unknown as typeof fetch,
  });
}

async function failure(fetchFn: ReturnType<typeof vi.fn>) {
  const error = await adapterWith(fetchFn)
    .complete(REQUEST)
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AiProviderError);
  return (error as AiProviderError).reason;
}

describe('GeminiAiAdapter', () => {
  it('manda instrucciones y datos por canales separados, con esquema JSON y la llave en el header', async () => {
    const fetchFn = vi.fn().mockResolvedValue(json(reply()));
    const response = await adapterWith(fetchFn).complete(REQUEST);

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    expect(url).not.toContain(KEY);
    expect(init.headers['x-goog-api-key']).toBe(KEY);
    const body = JSON.parse(init.body);
    expect(body.systemInstruction).toEqual({
      parts: [{ text: 'Instrucciones' }],
    });
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: '<client_data>{}</client_data>' }] },
    ]);
    expect(body.generationConfig).toEqual({
      responseMimeType: 'application/json',
      responseJsonSchema: REQUEST.jsonSchema,
      maxOutputTokens: 1000,
    });
    expect(body.store).toBe(false);
    expect(body).not.toHaveProperty('cachedContent');
    expect(response).toEqual({
      text: '{"ok":true}',
      servedModel: 'gemini-3.5-flash-lite',
      inputTokens: 120,
      // El razonamiento se cobra como salida.
      outputTokens: 40,
    });
  });

  it('une las partes de texto y deja fuera las de razonamiento', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      json(
        reply({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  { text: 'pensando…', thought: true },
                  { text: '{"ok":' },
                  { text: 'true}' },
                ],
              },
            },
          ],
        }),
      ),
    );
    expect((await adapterWith(fetchFn).complete(REQUEST)).text).toBe(
      '{"ok":true}',
    );
  });

  it('sin modelVersion informa el modelo pedido', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json(reply({ modelVersion: undefined })));
    expect((await adapterWith(fetchFn).complete(REQUEST)).servedModel).toBe(
      'gemini-3.5-flash-lite',
    );
  });

  it.each([
    [429, 'rate_limited'],
    [408, 'timeout'],
    [504, 'timeout'],
    [401, 'provider_error'],
    [403, 'provider_error'],
    [400, 'provider_error'],
    [500, 'provider_error'],
  ])('HTTP %i se clasifica como %s', async (status, reason) => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json({ error: { message: 'secreto' } }, status));
    expect(await failure(fetchFn)).toBe(reason);
  });

  it('un timeout de la petición es "timeout"', async () => {
    const error = new Error('tiempo agotado');
    error.name = 'TimeoutError';
    expect(await failure(vi.fn().mockRejectedValue(error))).toBe('timeout');
  });

  it('un fallo de red es "provider_error"', async () => {
    expect(
      await failure(vi.fn().mockRejectedValue(new TypeError('fetch failed'))),
    ).toBe('provider_error');
  });

  it('un prompt bloqueado es "refused"', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        json({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }),
      );
    expect(await failure(fetchFn)).toBe('refused');
  });

  it.each(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'])(
    'una respuesta detenida por %s es "refused"',
    async (finishReason) => {
      const fetchFn = vi.fn().mockResolvedValue(
        json(
          reply({
            candidates: [{ finishReason, content: { parts: [] } }],
          }),
        ),
      );
      expect(await failure(fetchFn)).toBe('refused');
    },
  );

  it('cortada por el límite de tokens es "invalid_output": el JSON quedaría incompleto', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      json(
        reply({
          candidates: [
            { finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{' }] } },
          ],
        }),
      ),
    );
    expect(await failure(fetchFn)).toBe('invalid_output');
  });

  it('otro motivo de cierre o sin candidatos es "provider_error"', async () => {
    expect(
      await failure(
        vi
          .fn()
          .mockResolvedValue(
            json(reply({ candidates: [{ finishReason: 'OTHER' }] })),
          ),
      ),
    ).toBe('provider_error');
    expect(
      await failure(vi.fn().mockResolvedValue(json({ candidates: [] }))),
    ).toBe('provider_error');
  });

  it('una respuesta que no es JSON es "provider_error"', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response('<html>', { status: 200 }));
    expect(await failure(fetchFn)).toBe('provider_error');
  });

  it('el error nunca lleva la llave ni el cuerpo de la respuesta', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(json({ error: { message: 'secreto' } }, 500));
    const error = await adapterWith(fetchFn)
      .complete(REQUEST)
      .catch((e: unknown) => e);
    const text = `${String(error)} ${JSON.stringify(error)}`;
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('secreto');
  });
});
