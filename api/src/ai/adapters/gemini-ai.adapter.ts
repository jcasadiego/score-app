import type { AiFailureReason } from '../ai.types';
import {
  AiProviderAdapter,
  AiProviderError,
  AiProviderRequest,
  AiProviderResponse,
} from '../ai-provider.port';

/** Fijo en el código: un valor configurable podría mandar datos y llave a otro servidor. */
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

/** El modelo no respondió por sus filtros: no tiene sentido reintentar igual. */
const REFUSAL_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
]);

/** Lo que se lee de la respuesta; el resto se ignora y nunca se registra. */
interface GenerateContentResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: unknown; thought?: boolean }[] };
  }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
}

export interface GeminiAiAdapterOptions {
  apiKey: string;
  /** Para los tests. */
  fetch?: typeof fetch;
}

/**
 * Adapter de Google Gemini (`models/{model}:generateContent`, PF-117), sin SDK:
 * una llamada HTTPS, sin estado, con salida JSON según el esquema pedido
 * (`responseJsonSchema`). Gemini ignora algunas reglas del esquema (largos de
 * texto); la validación completa la hace `AiService` con zod. Sin reintentos
 * propios, sin caché de contexto ni archivos subidos, y `store: false` para no
 * dejar la petición guardada. Nunca se lee ni registra el cuerpo de un error.
 */
export class GeminiAiAdapter implements AiProviderAdapter {
  readonly name = 'gemini';
  readonly simulated = false;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: GeminiAiAdapterOptions) {
    this.fetchFn = options.fetch ?? fetch;
  }

  async complete(request: AiProviderRequest): Promise<AiProviderResponse> {
    const url = `${BASE_URL}/${encodeURIComponent(request.model)}:generateContent`;
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // En el header, nunca en la URL: las URLs terminan en logs.
          'x-goog-api-key': this.options.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: 'user', parts: [{ text: request.userContent }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: request.jsonSchema,
            maxOutputTokens: request.maxOutputTokens,
          },
          store: false,
        }),
        signal: AbortSignal.timeout(request.timeoutMs),
      });
    } catch (error) {
      const timeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new AiProviderError(timeout ? 'timeout' : 'provider_error');
    }

    if (!response.ok) {
      // El cuerpo no se lee: podría repetir parte de lo enviado.
      await response.body?.cancel().catch(() => undefined);
      throw new AiProviderError(reasonForStatus(response.status));
    }

    let body: GenerateContentResponse;
    try {
      body = (await response.json()) as GenerateContentResponse;
    } catch {
      throw new AiProviderError('provider_error');
    }

    if (body.promptFeedback?.blockReason) {
      throw new AiProviderError('refused');
    }
    const candidate = body.candidates?.[0];
    if (!candidate) throw new AiProviderError('provider_error');
    const finish = candidate.finishReason;
    if (finish && REFUSAL_REASONS.has(finish)) {
      throw new AiProviderError('refused');
    }
    // Cortada por el límite: el JSON quedaría incompleto.
    if (finish === 'MAX_TOKENS') throw new AiProviderError('invalid_output');
    if (finish && finish !== 'STOP') {
      throw new AiProviderError('provider_error');
    }

    const text = (candidate.content?.parts ?? [])
      .filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('');
    const usage = body.usageMetadata ?? {};
    return {
      text,
      servedModel: body.modelVersion ?? request.model,
      inputTokens: usage.promptTokenCount ?? 0,
      // Los tokens de razonamiento se cobran como salida.
      outputTokens:
        (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
    };
  }
}

function reasonForStatus(status: number): AiFailureReason {
  if (status === 429) return 'rate_limited';
  if (status === 408 || status === 504) return 'timeout';
  return 'provider_error';
}
