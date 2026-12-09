/**
 * Prueba manual de la transcripción (`pnpm transcription:test <archivo>`,
 * PF-118). Transcribe un audio local (WebM de Chrome/Firefox o MP4/M4A de
 * Safari, hasta 5 MB) con el proveedor de `.env` (`TRANSCRIPTION_PROVIDER`;
 * vacío = simulado). Usar solo grabaciones de prueba propias: con un proveedor
 * real el audio sale de SCORE. No necesita Postgres ni el almacenamiento.
 */
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { readFile } from 'node:fs/promises';
import { validateEnv, type ValidatedEnv } from '../src/config/validate-env';
import {
  AUDIO_CONTENT_TYPES,
  MAX_RECORDING_BYTES,
  detectAudioFormat,
} from '../src/diagnostics/recording-rules';
import {
  createTranscriptionAdapter,
  transcriptionProvider,
} from '../src/transcription/transcription.service';
import { TranscriptionAdapterError } from '../src/transcription/transcription.port';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })],
})
class TranscriptionSmokeModule {}

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error('Uso: pnpm transcription:test <archivo .webm, .m4a o .mp4>');
    process.exitCode = 1;
    return;
  }
  const audio = await readFile(path);
  if (audio.length > MAX_RECORDING_BYTES) {
    console.error('El audio supera los 5 MB que admite el diagnóstico.');
    process.exitCode = 1;
    return;
  }
  // Mismo control que al subir una grabación: el formato sale del contenido.
  const format =
    detectAudioFormat(audio, 'audio/webm') ??
    detectAudioFormat(audio, 'audio/mp4');
  if (!format) {
    console.error('No es un WebM ni un MP4/M4A.');
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(
    TranscriptionSmokeModule,
    { logger: ['error', 'warn'] },
  );
  try {
    const config = app.get<ConfigService<ValidatedEnv, true>>(ConfigService);
    const provider = transcriptionProvider(config);
    const adapter = createTranscriptionAdapter(provider, config);
    if (!adapter) {
      console.error('TRANSCRIPTION_PROVIDER=disabled: no hay a quién enviar.');
      process.exitCode = 1;
      return;
    }
    const contentType = AUDIO_CONTENT_TYPES[format];
    console.log(
      `Proveedor: ${adapter.name} · modelo: ${adapter.model} · ${contentType}, ${(audio.length / 1024).toFixed(0)} KB`,
    );
    const started = Date.now();
    try {
      const { text } = await adapter.transcribe({ audio, contentType });
      console.log(`✔ ${Date.now() - started} ms, ${text.length} caracteres`);
      console.log(text);
    } catch (error) {
      const code =
        error instanceof TranscriptionAdapterError ? error.code : 'inesperado';
      console.error(`✘ Falló con ${code} (${Date.now() - started} ms)`);
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

void main();
