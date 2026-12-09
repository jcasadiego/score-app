"use client";

import type { RefObject } from "react";
import type { Question, SavedRecording } from "@/lib/api/types";
import { Card } from "@/components/ui";
import {
  CERTAINTY_LABELS,
  type Draft,
  FACT_LABELS,
  needsCertainty,
} from "./answer-draft";
import { SaveStatusLine } from "./save-status";
import type { SaveStatus } from "./use-autosave";
import { VoiceRecorder } from "./voice-recorder";

const OPTION_CLASS =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line-strong bg-surface px-4 py-3 text-base has-[:checked]:border-brand has-[:checked]:bg-canvas has-[:checked]:font-medium";

export function RequiredTag({ required }: { required: boolean }) {
  return (
    <span className="ml-2 align-middle text-sm font-normal text-ink-muted">
      {" "}
      {required ? "(obligatoria)" : "(opcional)"}
    </span>
  );
}

/** Una pregunta. El texto de la pregunta es la etiqueta de su respuesta. */
export function QuestionStep({
  headingRef,
  question,
  draft,
  status,
  missing,
  onChange,
  onBlur,
  onRetry,
  voice,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  question: Question;
  draft: Draft;
  status?: SaveStatus;
  missing: boolean;
  onChange: (draft: Draft, isText: boolean) => void;
  onBlur: () => void;
  onRetry: () => void;
  /** Solo en preguntas que aceptan voz (PF-87). */
  voice?: {
    recording: SavedRecording | null;
    consentGiven: boolean;
    onConsent: () => void;
    onSaved: (recording: SavedRecording) => void;
    onDeleted: () => void;
  };
}) {
  const base = `q-${question.id}`;
  const helpId = question.helpText ? `${base}-help` : undefined;
  const statusId = `${base}-status`;
  const missingId = `${base}-missing`;
  const describedBy = [helpId, missing ? missingId : undefined, statusId]
    .filter(Boolean)
    .join(" ");

  const heading = (
    <h1
      ref={headingRef}
      tabIndex={-1}
      id={`${base}-title`}
      className="font-display text-xl font-medium leading-snug sm:text-2xl"
    >
      {question.text}
      <RequiredTag required={question.required} />
    </h1>
  );
  const help = question.helpText && (
    <p id={helpId} className="mt-2 text-base leading-relaxed text-ink-muted">
      {question.helpText}
    </p>
  );
  const missingNotice = missing && (
    <p id={missingId} className="mt-3 text-sm font-medium text-danger">
      {question.allowsVoice
        ? "Esta pregunta es obligatoria: respóndela por escrito o con tu voz para poder enviar."
        : "Esta pregunta es obligatoria: respóndela para poder enviar."}
    </p>
  );

  if (question.type === "FREE_TEXT") {
    const max = question.maxLength ?? 5000;
    return (
      <Card>
        {heading}
        {help}
        {missingNotice}
        <textarea
          aria-labelledby={`${base}-title`}
          aria-describedby={`${describedBy} ${base}-count`}
          aria-invalid={missing || status?.state === "error" || undefined}
          value={draft.text}
          maxLength={max}
          rows={6}
          onChange={(e) =>
            onChange(
              {
                text: e.target.value,
                optionIds: [],
                kind: "ANSWERED",
                certainty: null,
                fact: null,
              },
              true,
            )
          }
          onBlur={onBlur}
          className="mt-4 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-base leading-relaxed"
        />
        <div className="mt-1 flex items-start justify-between gap-4">
          <SaveStatusLine id={statusId} status={status} onRetry={onRetry} />
          <p id={`${base}-count`} className="shrink-0 text-sm text-ink-muted">
            {draft.text.length} / {max}
          </p>
        </div>
        {question.allowsVoice && voice && (
          <VoiceRecorder questionId={question.id} {...voice} />
        )}
      </Card>
    );
  }

  const multiple = question.type === "MULTIPLE_CHOICE";
  // Elegir una opción deja atrás "No sé" o "No aplica"; la certeza se
  // conserva si ya la había indicado (PF-106).
  const toggle = (optionId: string, checked: boolean) => {
    const current = draft.kind === "ANSWERED" ? draft.optionIds : [];
    const optionIds = multiple
      ? checked
        ? [...current, optionId]
        : current.filter((id) => id !== optionId)
      : [optionId];
    onChange(
      {
        text: "",
        optionIds,
        kind: "ANSWERED",
        certainty: optionIds.length > 0 ? draft.certainty : null,
        fact: optionIds.length > 0 ? draft.fact : null,
      },
      false,
    );
  };
  const setState = (kind: Draft["kind"]) =>
    onChange(
      { text: "", optionIds: [], kind, certainty: null, fact: null },
      false,
    );
  const setCertainty = (certainty: Draft["certainty"]) =>
    onChange({ ...draft, certainty }, false);
  const setFact = (fact: Draft["fact"]) => onChange({ ...draft, fact }, false);

  const chose = draft.kind === "ANSWERED" && draft.optionIds.length > 0;
  const unknown =
    draft.kind === "UNKNOWN" ||
    draft.kind === "UNKNOWN_FACT" ||
    draft.kind === "CONFIRMED_ABSENCE";
  const pendingCertainty = needsCertainty(question, draft);
  const offersStates = question.allowsUnknown || question.allowsNotApplicable;
  // A medias no se guarda: no se muestra "Guardado" hasta completarla.
  const pending = pendingCertainty || draft.kind === "UNKNOWN";

  return (
    <Card>
      <fieldset aria-describedby={describedBy}>
        <legend className="contents">{heading}</legend>
        {help}
        {multiple && (
          <p className="mt-2 text-sm text-ink-muted">
            Puedes elegir más de una.
          </p>
        )}
        {missingNotice}
        <div className="mt-4 flex flex-col gap-3">
          {question.options.map((option) => (
            <label key={option.id} className={OPTION_CLASS}>
              <input
                type={multiple ? "checkbox" : "radio"}
                name={base}
                value={option.id}
                checked={
                  draft.kind === "ANSWERED" &&
                  draft.optionIds.includes(option.id)
                }
                onChange={(e) => toggle(option.id, e.target.checked)}
                className="size-5 shrink-0 accent-brand"
              />
              <span>{option.text}</span>
            </label>
          ))}
        </div>
        {offersStates && (
          <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-sm text-ink-muted">
              Si no puedes elegir una opción:
            </p>
            {question.allowsUnknown && (
              <label className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${base}-state`}
                  checked={unknown}
                  onChange={() => setState("UNKNOWN")}
                  className="size-5 shrink-0 accent-brand"
                />
                <span>No sé</span>
              </label>
            )}
            {question.allowsNotApplicable && (
              <label className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${base}-state`}
                  checked={draft.kind === "NOT_APPLICABLE"}
                  onChange={() => setState("NOT_APPLICABLE")}
                  className="size-5 shrink-0 accent-brand"
                />
                <span>No aplica a mi caso</span>
              </label>
            )}
          </div>
        )}
      </fieldset>
      {question.asksCertainty && chose && (
        <div className="mt-5 border-t border-line pt-4">
          <fieldset
            aria-describedby={
              pendingCertainty ? `${base}-certainty-hint` : undefined
            }
          >
            <legend className="text-base font-medium">
              ¿Qué tan segura es tu respuesta?
            </legend>
            {pendingCertainty && (
              <p
                id={`${base}-certainty-hint`}
                className="mt-1 text-sm text-ink-muted"
              >
                Elige una para guardar tu respuesta.
              </p>
            )}
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              {(["SURE", "APPROXIMATE"] as const).map((certainty) => (
                <label key={certainty} className={`${OPTION_CLASS} sm:flex-1`}>
                  <input
                    type="radio"
                    name={`${base}-certainty`}
                    checked={draft.certainty === certainty}
                    onChange={() => setCertainty(certainty)}
                    className="size-5 shrink-0 accent-brand"
                  />
                  <span>{CERTAINTY_LABELS[certainty]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {question.factPrompt && chose && (
        <div className="mt-5 border-t border-line pt-4">
          <fieldset aria-describedby={`${base}-fact-hint`}>
            <legend className="text-base font-medium">
              {question.factPrompt}
            </legend>
            <p id={`${base}-fact-hint`} className="mt-1 text-sm text-ink-muted">
              Opcional.
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              {(["YES", "NO", "UNKNOWN"] as const).map((fact) => (
                <label key={fact} className={`${OPTION_CLASS} sm:flex-1`}>
                  <input
                    type="radio"
                    name={`${base}-fact`}
                    checked={draft.fact === fact}
                    onChange={() => setFact(fact)}
                    className="size-5 shrink-0 accent-brand"
                  />
                  <span>{FACT_LABELS[fact]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {unknown && (
        <div className="mt-5 border-t border-line pt-4">
          <fieldset
            aria-describedby={
              draft.kind === "UNKNOWN" ? `${base}-unknown-hint` : undefined
            }
          >
            <legend className="text-base font-medium">
              ¿Por qué no lo sabes?
            </legend>
            {draft.kind === "UNKNOWN" && (
              <p
                id={`${base}-unknown-hint`}
                className="mt-1 text-sm text-ink-muted"
              >
                Elige una para guardar tu respuesta.
              </p>
            )}
            <div className="mt-3 flex flex-col gap-3">
              <label className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${base}-unknown`}
                  checked={draft.kind === "UNKNOWN_FACT"}
                  onChange={() => setState("UNKNOWN_FACT")}
                  className="size-5 shrink-0 accent-brand"
                />
                <span>No tengo el dato o no sé dónde verlo</span>
              </label>
              <label className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${base}-unknown`}
                  checked={draft.kind === "CONFIRMED_ABSENCE"}
                  onChange={() => setState("CONFIRMED_ABSENCE")}
                  className="size-5 shrink-0 accent-brand"
                />
                <span>Sé que eso no existe o no lo hacemos</span>
              </label>
            </div>
          </fieldset>
        </div>
      )}
      <div className="mt-3">
        <SaveStatusLine
          id={statusId}
          status={pending ? undefined : status}
          onRetry={onRetry}
        />
      </div>
    </Card>
  );
}
