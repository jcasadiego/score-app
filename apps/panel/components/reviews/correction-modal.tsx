"use client";

import { useTransition } from "react";
import {
  Button,
  Checkbox,
  Flex,
  Form,
  Input,
  Modal,
  Radio,
  Typography,
} from "antd";
import type {
  AnswerCertainty,
  AnswerKind,
  DiagnosticQuestion,
  FactValue,
} from "@/lib/api/diagnostics";
import {
  ANSWER_STATE_LABELS,
  CERTAINTY_LABELS,
  FACT_VALUE_LABELS,
} from "@/lib/diagnostics/labels";
import type { AnswerCorrection } from "@/lib/api/reviews";
import { REVIEW_REASON_MAX } from "@/lib/reviews/labels";
import { AnswerView } from "@/components/diagnostics/diagnostic-detail";
import {
  correctAnswerAction,
  type ReviewActionResult,
} from "@/app/(panel)/reviews/actions";

interface CorrectionValues {
  kind: AnswerKind;
  certainty?: AnswerCertainty;
  fact?: FactValue;
  text?: string;
  optionIds?: string[];
  single?: string;
  reason: string;
}

const FORM_ID = "correction-form";

/**
 * Corrige una respuesta según el tipo de pregunta, con motivo obligatorio.
 * Arranca con el valor efectivo (la última corrección o la original). El
 * padre la monta con una `key` por apertura y la mantiene abierta ante un 412,
 * para no perder lo escrito.
 */
export function CorrectionModal({
  question,
  current,
  reviewId,
  version,
  diagnosticId,
  onDone,
  onCancel,
}: {
  question: DiagnosticQuestion;
  current: AnswerCorrection | null;
  reviewId: string;
  version: number;
  diagnosticId: string;
  onDone: (result: ReviewActionResult) => void;
  onCancel: () => void;
}) {
  const [saving, startSaving] = useTransition();
  // Un `Form` por apertura: el padre monta el modal con una `key` nueva.
  const [form] = Form.useForm<CorrectionValues>();
  const kind = Form.useWatch("kind", form);
  const answer = question.answer;

  const effectiveText = current ? current.textValue : (answer?.text ?? null);
  // Respondida solo por voz: se parte de la transcripción automática para
  // corregirla. La corrección queda como el texto efectivo de la respuesta.
  const transcript =
    answer?.recording?.transcription?.status === "COMPLETED"
      ? (answer.recording.transcription.text ?? null)
      : null;
  const fromTranscript = !effectiveText && !!transcript;
  const effectiveOptions = current
    ? current.options.map(({ id }) => id)
    : (answer?.optionIds ?? []);
  // Estado, certeza y hecho efectivos (PF-106, PF-107), corregibles (PF-111).
  const effectiveKind = current ? current.kind : (answer?.kind ?? "ANSWERED");
  const effectiveCertainty = current ? current.certainty : (answer?.certainty ?? null);
  const effectiveFact = current ? current.fact : (answer?.fact ?? null);
  const kindOptions = (
    [
      "ANSWERED",
      ...(question.allowsUnknown ? (["UNKNOWN_FACT", "CONFIRMED_ABSENCE"] as const) : []),
      ...(question.allowsNotApplicable ? (["NOT_APPLICABLE"] as const) : []),
    ] as AnswerKind[]
  ).map((value) => ({ value, label: ANSWER_STATE_LABELS[value] }));
  // La certeza va solo con opciones (la API la rechaza en texto libre).
  const asksCertainty = question.asksCertainty && question.type !== "FREE_TEXT";
  const asksFact = !!question.factPrompt && question.type !== "FREE_TEXT";
  const answered = (kind ?? effectiveKind) === "ANSWERED";
  const initialValues: CorrectionValues = {
    reason: "",
    kind: effectiveKind,
    ...(effectiveCertainty && { certainty: effectiveCertainty }),
    ...(effectiveFact && { fact: effectiveFact }),
    ...(question.type === "FREE_TEXT" && {
      text: (fromTranscript ? transcript : effectiveText) ?? "",
    }),
    ...(question.type === "SINGLE_CHOICE" && { single: effectiveOptions[0] }),
    ...(question.type === "MULTIPLE_CHOICE" && { optionIds: effectiveOptions }),
  };

  function submit(values: CorrectionValues) {
    if (!answer) return;
    const value =
      values.kind !== "ANSWERED"
        ? { kind: values.kind }
        : question.type === "FREE_TEXT"
        ? { text: values.text ?? "" }
        : {
            optionIds:
              question.type === "SINGLE_CHOICE"
                ? values.single
                  ? [values.single]
                  : []
                : (values.optionIds ?? []),
            ...(asksCertainty && values.certainty && { certainty: values.certainty }),
            ...(asksFact && values.fact && { fact: values.fact }),
          };
    startSaving(async () => {
      onDone(
        await correctAnswerAction(reviewId, version, diagnosticId, {
          answerId: answer.id,
          ...value,
          reason: values.reason,
        }),
      );
    });
  }

  const options = question.options.map((option) => ({
    value: option.id,
    label: <span style={{ overflowWrap: "anywhere" }}>{option.text}</span>,
  }));

  return (
    <Modal
      open
      title="Corregir respuesta"
      onCancel={() => !saving && onCancel()}
      mask={{ closable: !saving }}
      footer={[
        <Button key="cancel" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>,
        <Button
          key="submit"
          type="primary"
          htmlType="submit"
          form={FORM_ID}
          loading={saving}
        >
          Guardar corrección
        </Button>,
      ]}
    >
      <Flex vertical gap={12}>
        <Typography.Text strong style={{ overflowWrap: "anywhere" }}>
          {question.text}
        </Typography.Text>
        <Flex vertical gap={4}>
          <Typography.Text type="secondary">Original del cliente</Typography.Text>
          <AnswerView question={question} />
        </Flex>

        <Form<CorrectionValues>
          id={FORM_ID}
          form={form}
          layout="vertical"
          initialValues={initialValues}
          onFinish={submit}
          disabled={saving}
        >
          {kindOptions.length > 1 && (
            <Form.Item name="kind" label="Estado de la respuesta">
              <Radio.Group
                options={kindOptions}
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
              />
            </Form.Item>
          )}
          {!answered && (
            <Typography.Paragraph type="secondary">
              Sin valor: la pregunta queda como &quot;{ANSWER_STATE_LABELS[kind ?? effectiveKind]}&quot;
              y se recalcula así.
            </Typography.Paragraph>
          )}
          {answered && question.type === "FREE_TEXT" && (
            <Form.Item
              name="text"
              label="Valor corregido"
              extra={
                fromTranscript
                  ? "Precargado con la transcripción automática del audio: revísalo contra la grabación."
                  : undefined
              }
              rules={[
                { required: true, whitespace: true, message: "Escribe el valor corregido." },
              ]}
            >
              <Input.TextArea rows={4} autoFocus />
            </Form.Item>
          )}
          {answered && question.type === "SINGLE_CHOICE" && (
            <Form.Item
              name="single"
              label="Valor corregido"
              rules={[{ required: true, message: "Elige una opción." }]}
            >
              <Radio.Group
                options={options}
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
              />
            </Form.Item>
          )}
          {answered && question.type === "MULTIPLE_CHOICE" && (
            <Form.Item
              name="optionIds"
              label="Valor corregido"
              rules={[
                { required: true, type: "array", min: 1, message: "Elige al menos una opción." },
              ]}
            >
              <Checkbox.Group
                options={options}
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
              />
            </Form.Item>
          )}
          {answered && asksCertainty && (
            <Form.Item
              name="certainty"
              label="Certeza"
              rules={[{ required: true, message: "Elige la certeza." }]}
            >
              <Radio.Group
                options={(["SURE", "APPROXIMATE"] as const).map((value) => ({
                  value,
                  label: CERTAINTY_LABELS[value],
                }))}
              />
            </Form.Item>
          )}
          {answered && asksFact && (
            <Form.Item
              name="fact"
              label={<span style={{ overflowWrap: "anywhere" }}>{question.factPrompt}</span>}
              extra="Opcional. Alimenta las alertas del motor."
            >
              <Radio.Group
                options={(["YES", "NO", "UNKNOWN"] as const).map((value) => ({
                  value,
                  label: FACT_VALUE_LABELS[value],
                }))}
              />
            </Form.Item>
          )}
          <Typography.Paragraph type="secondary">
            El motivo queda registrado junto a quién corrigió y cuándo. La
            respuesta original no se pierde.
          </Typography.Paragraph>
          <Form.Item
            name="reason"
            label="Motivo (obligatorio)"
            rules={[
              { required: true, whitespace: true, message: "Escribe por qué corriges." },
            ]}
          >
            <Input.TextArea rows={3} maxLength={REVIEW_REASON_MAX} showCount />
          </Form.Item>
        </Form>
      </Flex>
    </Modal>
  );
}
