import type { Mock } from 'vitest';
import { TranscriptionAdapterError } from '../transcription.port';
import { GeminiTranscriptionAdapter } from './gemini-transcription.adapter';

const AUDIO = Buffer.from('audio de prueba');
const KEY = 'llave-de-prueba';

const answer = (text: unknown, overrides: object = {}) =>
  Response.json({
    candidates: [
      {
        finishReason: 'STOP',
        content: { parts: [{ text: JSON.stringify({ text }) }] },
        ...overrides,
      },
    ],
  });

describe('GeminiTranscriptionAdapter', () => {
  let fetchMock: Mock;

  function build() {
    return new GeminiTranscriptionAdapter({
      apiKey: KEY,
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 5_000,
      fetch: fetchMock as unknown as typeof fetch,
    });
  }

  async function failure(
    contentType = 'audio/webm',
  ): Promise<TranscriptionAdapterError> {
    try {
      await build().transcribe({ audio: AUDIO, contentType });
    } catch (error) {
      return error as TranscriptionAdapterError;
    }
    throw new Error('no falló');
  }

  beforeEach(() => {
    fetchMock = vi.fn();
  });

  it('envía el audio dentro de la petición con la instrucción fija y devuelve el texto', async () => {
    fetchMock.mockResolvedValue(answer('Hola, soy artista.'));
    expect(
      await build().transcribe({ audio: AUDIO, contentType: 'audio/webm' }),
    ).toEqual({ text: 'Hola, soy artista.' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    expect(url).not.toContain(KEY);
    expect(init.headers['x-goog-api-key']).toBe(KEY);
    const body = JSON.parse(init.body);
    expect(body.systemInstruction.parts[0].text).toContain('literalmente');
    expect(body.contents[0].parts[0].inlineData).toEqual({
      mimeType: 'audio/webm',
      data: AUDIO.toString('base64'),
    });
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.store).toBe(false);
  });

  it('el audio de Safari (audio/mp4) se envía como audio/m4a', async () => {
    fetchMock.mockResolvedValue(answer('Hola.'));
    await build().transcribe({ audio: AUDIO, contentType: 'audio/mp4' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.contents[0].parts[0].inlineData.mimeType).toBe('audio/m4a');
  });

  it('un tipo que Gemini no acepta es INVALID_AUDIO, sin llamar', async () => {
    expect((await failure('audio/ogg')).code).toBe('INVALID_AUDIO');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'AUTH_FAILED'],
    [403, 'AUTH_FAILED'],
    [408, 'TIMEOUT'],
    [504, 'TIMEOUT'],
    [400, 'INVALID_AUDIO'],
    [413, 'INVALID_AUDIO'],
    [500, 'PROVIDER_ERROR'],
    [503, 'PROVIDER_ERROR'],
  ])('clasifica el estado %i como %s', async (status, code) => {
    fetchMock.mockResolvedValue(
      new Response('{"error":{"message":"texto del proveedor"}}', { status }),
    );
    const error = await failure();
    expect(error.code).toBe(code);
    // Nunca lleva la respuesta del proveedor ni la llave.
    expect(error.message).not.toContain('texto del proveedor');
    expect(error.message).not.toContain(KEY);
  });

  it('429 lleva la espera que pide el proveedor', async () => {
    fetchMock.mockResolvedValue(
      new Response(null, { status: 429, headers: { 'retry-after': '20' } }),
    );
    const error = await failure();
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.retryAfterMs).toBe(20_000);
  });

  it('el tiempo de espera agotado es TIMEOUT; un fallo de red, PROVIDER_ERROR', async () => {
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error('x'), { name: 'TimeoutError' }),
    );
    expect((await failure()).code).toBe('TIMEOUT');
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await failure()).code).toBe('PROVIDER_ERROR');
  });

  it('un audio bloqueado por los filtros es INVALID_AUDIO', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ promptFeedback: { blockReason: 'SAFETY' } }),
    );
    expect((await failure()).code).toBe('INVALID_AUDIO');
    fetchMock.mockResolvedValueOnce(
      answer('', { finishReason: 'PROHIBITED_CONTENT' }),
    );
    expect((await failure()).code).toBe('INVALID_AUDIO');
  });

  it('sin palabras (texto vacío) es INVALID_AUDIO: no se guarda como transcripción', async () => {
    fetchMock.mockResolvedValue(answer('   '));
    expect((await failure()).code).toBe('INVALID_AUDIO');
  });

  it('cortada por el límite, sin candidatos o sin el JSON pedido es PROVIDER_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(
      answer('Hola', { finishReason: 'MAX_TOKENS' }),
    );
    expect((await failure()).code).toBe('PROVIDER_ERROR');
    fetchMock.mockResolvedValueOnce(Response.json({ candidates: [] }));
    expect((await failure()).code).toBe('PROVIDER_ERROR');
    fetchMock.mockResolvedValueOnce(
      Response.json({
        candidates: [
          { finishReason: 'STOP', content: { parts: [{ text: 'Hola' }] } },
        ],
      }),
    );
    expect((await failure()).code).toBe('PROVIDER_ERROR');
  });
});
