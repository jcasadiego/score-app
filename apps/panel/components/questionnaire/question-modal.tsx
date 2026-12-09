"use client";

import { useState } from "react";
import {
  Alert,
  App,
  Button,
  Checkbox,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Switch,
  Tooltip,
  Typography,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import type { QuestionType } from "@/lib/diagnostics/labels";
import type { QuestionnaireQuestion } from "@/lib/api/questionnaire";
import type { ApiFieldError } from "@/lib/api/errors";
import {
  CODE_MAX,
  CODE_PATTERN,
  DEFAULT_FREE_TEXT_LENGTH,
  FACT_PROMPT_MAX,
  FREE_TEXT_MAX_LENGTH,
  HELP_TEXT_MAX,
  MAX_OPTIONS,
  MIN_CHOICE_OPTIONS,
  OPTION_TEXT_MAX,
  QUESTION_TEXT_MAX,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  suggestCode,
} from "@/lib/questionnaire/labels";
import {
  AXES,
  AXIS_LABELS,
  DIMENSION_LABELS,
  DIMENSIONS,
  EVIDENCE_LABELS,
  EVIDENCE_LEVELS,
  FACT_CODES,
  FACT_LABELS,
  POINTS_MAX,
  POINTS_MIN,
  type EvidenceLevel,
  type FactCode,
  type ScoringAxis,
  type ScoringDimension,
} from "@/lib/rules/labels";
import { saveQuestionAction } from "@/app/(panel)/questionnaire/actions";

const FORM_ID = "question-form";

interface QuestionFormValues {
  text: string;
  code: string;
  type: QuestionType;
  helpText?: string;
  required: boolean;
  maxLength?: number;
  allowsVoice?: boolean;
  /** Sin valor = informativa. */
  dimension?: ScoringDimension;
  axes?: ScoringAxis[];
  asksCertainty?: boolean;
  allowsUnknown?: boolean;
  allowsNotApplicable?: boolean;
  /** Sin valor = no recoge hecho (PF-107). */
  factCode?: FactCode;
  factPrompt?: string;
  options: OptionFormValues[];
}

interface OptionFormValues {
  text: string;
  value: string;
  evidence?: EvidenceLevel;
  points?: Partial<Record<ScoringAxis, number>>;
}

const INFORMATIVE = "";

/** Opción del formulario a partir de la guardada. */
function optionValues(
  option: QuestionnaireQuestion["options"][number],
): OptionFormValues {
  return {
    text: option.text,
    value: option.value,
    evidence: option.evidence ?? undefined,
    points: Object.fromEntries(
      option.scores.map(({ axis, points }) => [axis, points]),
    ),
  };
}

const CODE_RULES = [
  { required: true, message: "Ingresa el código." },
  {
    pattern: CODE_PATTERN,
    message:
      "Solo minúsculas sin tildes, dígitos y guion bajo, empezando por una letra.",
  },
];

interface QuestionModalProps {
  versionId: string;
  /** `null` para crear una pregunta nueva. */
  question: QuestionnaireQuestion | null;
  onClose: () => void;
  /** Tras guardar con éxito, antes de cerrar. */
  onSaved: () => void;
}

/**
 * Crear o editar una pregunta del borrador, con sus opciones. Se monta de nuevo
 * en cada apertura (`key` en el padre), así que su `Form` nunca arrastra los
 * valores de otra pregunta.
 */
export function QuestionModal({
  versionId,
  question,
  onClose,
  onSaved,
}: QuestionModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<QuestionFormValues>();
  const type = Form.useWatch("type", form);
  const dimension = Form.useWatch("dimension", form);
  const axes = Form.useWatch("axes", form) ?? [];
  const factCode = Form.useWatch("factCode", form);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{
    title: string;
    errors?: ApiFieldError[];
  } | null>(null);

  const isChoice = type !== undefined && type !== "FREE_TEXT";
  const scored = isChoice && !!dimension;

  async function submit(values: QuestionFormValues) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const isFreeText = values.type === "FREE_TEXT";
    // Informativa o de texto libre: sin ejes, puntos ni evidencia.
    const dim = !isFreeText && values.dimension ? values.dimension : null;
    const questionAxes = dim
      ? AXES.filter((axis) => values.axes?.includes(axis))
      : [];
    const result = await saveQuestionAction(versionId, question?.id ?? null, {
      code: values.code,
      text: values.text,
      type: values.type,
      helpText: values.helpText,
      required: values.required,
      maxLength: isFreeText ? values.maxLength : undefined,
      allowsVoice: isFreeText && values.allowsVoice === true,
      dimension: dim,
      axes: questionAxes,
      asksCertainty: !!dim && values.asksCertainty === true,
      allowsUnknown: !!dim && values.allowsUnknown === true,
      allowsNotApplicable: !!dim && values.allowsNotApplicable === true,
      factCode: (!!dim && values.factCode) || null,
      factPrompt: (!!dim && values.factCode && values.factPrompt) || null,
      options: isFreeText
        ? []
        : (values.options ?? []).map((option) => ({
            text: option.text,
            value: option.value,
            evidence: dim ? (option.evidence ?? null) : null,
            scores: questionAxes.flatMap((axis) => {
              const points = option.points?.[axis];
              return typeof points === "number" ? [{ axis, points }] : [];
            }),
          })),
    });
    setSaving(false);
    if (result.ok) {
      message.success(question ? "Pregunta guardada." : "Pregunta agregada.");
      onSaved();
      onClose();
    } else {
      // Lo escrito se queda en el formulario para corregirlo.
      setError({
        title: result.error ?? "No pudimos guardar la pregunta.",
        errors: result.errors,
      });
    }
  }

  /** Propone el código desde el texto si todavía está vacío. */
  function suggest(
    path: ["code"] | ["options", number, "value"],
    from: string,
  ) {
    if (!form.getFieldValue(path)) {
      const code = suggestCode(from);
      if (code) form.setFieldValue(path, code);
    }
  }

  return (
    <Modal
      open
      title={question ? "Editar pregunta" : "Nueva pregunta"}
      onCancel={() => !saving && onClose()}
      mask={{ closable: false }}
      width={720}
      okText={question ? "Guardar" : "Agregar"}
      cancelText="Cancelar"
      confirmLoading={saving}
      okButtonProps={{ htmlType: "submit", form: FORM_ID }}
    >
      {error && (
        <Alert
          type="error"
          showIcon
          title={error.title}
          description={
            error.errors?.length ? (
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {error.errors.map((e, i) => (
                  <li key={`${e.field ?? ""}-${i}`}>{e.message}</li>
                ))}
              </ul>
            ) : undefined
          }
          style={{ marginBottom: 16 }}
        />
      )}
      <Form<QuestionFormValues>
        form={form}
        id={FORM_ID}
        layout="vertical"
        onFinish={submit}
        disabled={saving}
        initialValues={
          question
            ? {
                text: question.text,
                code: question.code,
                type: question.type,
                helpText: question.helpText ?? undefined,
                required: question.required,
                maxLength: question.maxLength ?? DEFAULT_FREE_TEXT_LENGTH,
                allowsVoice: question.allowsVoice,
                dimension: question.dimension ?? undefined,
                axes: question.axes,
                asksCertainty: question.asksCertainty,
                allowsUnknown: question.allowsUnknown,
                allowsNotApplicable: question.allowsNotApplicable,
                factCode: question.factCode ?? undefined,
                factPrompt: question.factPrompt ?? undefined,
                options: question.options.map(optionValues),
              }
            : {
                type: "SINGLE_CHOICE",
                required: true,
                maxLength: DEFAULT_FREE_TEXT_LENGTH,
                allowsVoice: false,
                axes: [],
                asksCertainty: false,
                allowsUnknown: false,
                allowsNotApplicable: false,
                options: [
                  { text: "", value: "" },
                  { text: "", value: "" },
                ],
              }
        }
      >
        <Form.Item
          name="text"
          label="Pregunta"
          rules={[
            { required: true, whitespace: true, message: "Escribe la pregunta." },
          ]}
        >
          <Input.TextArea
            autoFocus
            autoSize={{ minRows: 2, maxRows: 5 }}
            maxLength={QUESTION_TEXT_MAX}
            showCount
            onBlur={(e) => suggest(["code"], e.target.value)}
          />
        </Form.Item>

        <Form.Item
          name="code"
          label="Código"
          extra="Identifica la pregunta entre versiones aunque cambie su texto. No lo ve el cliente."
          rules={CODE_RULES}
        >
          <Input maxLength={CODE_MAX} spellCheck={false} />
        </Form.Item>

        <Form.Item name="type" label="Tipo">
          <Radio.Group
            optionType="button"
            options={QUESTION_TYPES.map((t) => ({
              value: t,
              label: QUESTION_TYPE_LABELS[t],
            }))}
          />
        </Form.Item>

        <Form.Item
          name="helpText"
          label="Ayuda o ejemplo (opcional)"
          extra="Se muestra debajo de la pregunta, como texto."
        >
          <Input.TextArea
            autoSize={{ minRows: 2, maxRows: 5 }}
            maxLength={HELP_TEXT_MAX}
            showCount
          />
        </Form.Item>

        <Form.Item name="required" label="Obligatoria" valuePropName="checked">
          <Switch />
        </Form.Item>

        {type === "FREE_TEXT" && (
          <Form.Item
            name="maxLength"
            label="Largo máximo de la respuesta"
            rules={[{ required: true, message: "Indica el largo máximo." }]}
          >
            <InputNumber
              min={1}
              max={FREE_TEXT_MAX_LENGTH}
              precision={0}
              suffix="caracteres"
              style={{ width: 220 }}
            />
          </Form.Item>
        )}

        {type === "FREE_TEXT" && (
          <Form.Item
            name="allowsVoice"
            label="Acepta respuesta por voz"
            valuePropName="checked"
            extra="El cliente podrá grabar su respuesta, además de escribirla. Antes de grabar acepta el uso de su voz."
          >
            <Switch />
          </Form.Item>
        )}

        {isChoice && (
          <Flex wrap gap={16}>
            <Form.Item
              name="dimension"
              label="Dimensión"
              extra="A qué dimensión suma en el cálculo. Informativa: queda en el caso, pero no suma. El cliente no la ve."
              getValueProps={(value) => ({ value: value ?? INFORMATIVE })}
              normalize={(value) => (value === INFORMATIVE ? undefined : value)}
              style={{ flex: "1 1 260px" }}
            >
              <Select
                options={[
                  { value: INFORMATIVE, label: "Informativa (no suma)" },
                  ...DIMENSIONS.map((d) => ({
                    value: d,
                    label: DIMENSION_LABELS[d],
                  })),
                ]}
              />
            </Form.Item>
            {scored && (
              <Form.Item
                name="axes"
                label="Suma a"
                extra="Para publicar, al menos un eje."
                style={{ flex: "1 1 200px" }}
              >
                <Select
                  mode="multiple"
                  placeholder="Elige el eje"
                  options={AXES.map((a) => ({ value: a, label: AXIS_LABELS[a] }))}
                />
              </Form.Item>
            )}
          </Flex>
        )}

        {scored && (
          <Form.Item
            label="Cómo puede responder el cliente"
            extra="Lo que vale cada caso en el cálculo lo fija la metodología; el cliente solo ve las opciones."
          >
            <Flex vertical gap={4}>
              <Form.Item name="asksCertainty" valuePropName="checked" noStyle>
                <Checkbox>
                  Pide certeza: al elegir una opción indica si es segura o aproximada
                </Checkbox>
              </Form.Item>
              <Form.Item name="allowsUnknown" valuePropName="checked" noStyle>
                <Checkbox>
                  Permite &quot;No sé&quot;: aclara si no tiene el dato o si confirma que no existe
                </Checkbox>
              </Form.Item>
              <Form.Item name="allowsNotApplicable" valuePropName="checked" noStyle>
                <Checkbox>Permite &quot;No aplica&quot;</Checkbox>
              </Form.Item>
            </Flex>
          </Form.Item>
        )}

        {scored && (
          <Flex gap={12} wrap>
            <Form.Item
              name="factCode"
              label="Hecho que recoge"
              extra="Lo leen las alertas KO y de coherencia. El cliente solo ve la subpregunta."
              style={{ flex: "1 1 280px" }}
            >
              <Select
                allowClear
                placeholder="Ninguno"
                options={FACT_CODES.map((c) => ({ value: c, label: FACT_LABELS[c] }))}
              />
            </Form.Item>
            {factCode && (
              <Form.Item
                name="factPrompt"
                label="Subpregunta (Sí / No / No sé)"
                style={{ flex: "1 1 280px" }}
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: "Escribe la subpregunta que verá el cliente.",
                  },
                  { max: FACT_PROMPT_MAX },
                ]}
              >
                <Input.TextArea
                  autoSize={{ minRows: 1, maxRows: 4 }}
                  maxLength={FACT_PROMPT_MAX}
                  placeholder="Ej.: ¿Tu repertorio genera ingresos hoy?"
                />
              </Form.Item>
            )}
          </Flex>
        )}

        {isChoice && (
          <Form.List
            name="options"
            rules={[
              {
                validator: async (_, options?: unknown[]) => {
                  if (!options || options.length < MIN_CHOICE_OPTIONS) {
                    throw new Error(
                      `Una pregunta de selección necesita al menos ${MIN_CHOICE_OPTIONS} opciones.`,
                    );
                  }
                },
              },
            ]}
          >
            {(fields, { add, remove, move }, { errors }) => (
              <Flex vertical gap={8}>
                <Typography.Text strong>Opciones</Typography.Text>
                <Typography.Text type="secondary">
                  El valor es lo que se guarda como respuesta y se mantiene
                  entre versiones.
                  {scored &&
                    ` Puntos de ${POINTS_MIN} a ${POINTS_MAX} por eje y nivel de evidencia: obligatorios para publicar.`}
                </Typography.Text>
                {fields.map((field, i) => (
                  <Flex key={field.key} gap={8} align="flex-start" wrap>
                    <Form.Item
                      name={[field.name, "text"]}
                      rules={[
                        {
                          required: true,
                          whitespace: true,
                          message: "Escribe la opción.",
                        },
                      ]}
                      style={{ flex: "2 1 220px", marginBottom: 0 }}
                    >
                      <Input
                        placeholder={`Opción ${i + 1}`}
                        aria-label={`Texto de la opción ${i + 1}`}
                        maxLength={OPTION_TEXT_MAX}
                        onBlur={(e) =>
                          suggest(["options", field.name, "value"], e.target.value)
                        }
                      />
                    </Form.Item>
                    <Form.Item
                      name={[field.name, "value"]}
                      rules={CODE_RULES.map((rule) =>
                        "required" in rule
                          ? { ...rule, message: "Ingresa el valor." }
                          : rule,
                      )}
                      style={{ flex: "1 1 160px", marginBottom: 0 }}
                    >
                      <Input
                        placeholder="valor"
                        aria-label={`Valor de la opción ${i + 1}`}
                        maxLength={CODE_MAX}
                        spellCheck={false}
                      />
                    </Form.Item>
                    {scored &&
                      AXES.filter((axis) => axes.includes(axis)).map((axis) => (
                        <Form.Item
                          key={axis}
                          name={[field.name, "points", axis]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            min={POINTS_MIN}
                            max={POINTS_MAX}
                            precision={0}
                            prefix={AXIS_LABELS[axis]}
                            placeholder="1–5"
                            aria-label={`Puntos en ${AXIS_LABELS[axis]} de la opción ${i + 1}`}
                            style={{ width: 150 }}
                          />
                        </Form.Item>
                      ))}
                    {scored && (
                      <Form.Item
                        name={[field.name, "evidence"]}
                        style={{ flex: "1 1 180px", marginBottom: 0 }}
                      >
                        <Select
                          allowClear
                          placeholder="Evidencia"
                          aria-label={`Evidencia de la opción ${i + 1}`}
                          options={EVIDENCE_LEVELS.map((e) => ({
                            value: e,
                            label: EVIDENCE_LABELS[e],
                          }))}
                        />
                      </Form.Item>
                    )}
                    <Flex gap={4}>
                      <Tooltip title="Subir">
                        <Button
                          icon={<ArrowUpOutlined />}
                          aria-label={`Subir la opción ${i + 1}`}
                          disabled={i === 0}
                          onClick={() => move(i, i - 1)}
                        />
                      </Tooltip>
                      <Tooltip title="Bajar">
                        <Button
                          icon={<ArrowDownOutlined />}
                          aria-label={`Bajar la opción ${i + 1}`}
                          disabled={i === fields.length - 1}
                          onClick={() => move(i, i + 1)}
                        />
                      </Tooltip>
                      <Tooltip title="Quitar">
                        <Button
                          danger
                          icon={<DeleteOutlined />}
                          aria-label={`Quitar la opción ${i + 1}`}
                          onClick={() => remove(field.name)}
                        />
                      </Tooltip>
                    </Flex>
                  </Flex>
                ))}
                {errors.length > 0 && (
                  <Typography.Text type="danger" role="alert">
                    {errors}
                  </Typography.Text>
                )}
                <Button
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() => add({ text: "", value: "" })}
                  disabled={fields.length >= MAX_OPTIONS}
                  style={{ alignSelf: "flex-start" }}
                >
                  Agregar opción
                </Button>
              </Flex>
            )}
          </Form.List>
        )}
      </Form>
    </Modal>
  );
}
