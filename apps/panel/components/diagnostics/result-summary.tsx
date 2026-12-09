"use client";

import { Alert, Descriptions, Flex, Space, Tag, Typography } from "antd";
import {
  AXIS_GAP_LABELS,
  CONFIDENCE_LEVEL_LABELS,
  LEVEL_LABELS,
} from "@/lib/diagnostics/calculation-labels";
import {
  DIMENSION_LABELS,
  PROFILE_LABELS,
  type ScoringDimension,
  type ScoringProfile,
} from "@/lib/rules/labels";

type Axis = "maturity" | "potential";

interface AxisCoverage {
  answered: number;
  applicable: number;
  questionsPct: number;
  weightPct: number;
  sufficient: boolean;
}

/** Lo que guarda el motor interno en `Calculation.output` (PF-97, PF-106). */
interface InternalOutput {
  experimental?: boolean;
  profile?: string;
  maturity: number | null;
  maturityLevel: string | null;
  potential: number | null;
  potentialLevel: string | null;
  confidence: number | null;
  confidenceLevel: string | null;
  weakSupport?: boolean;
  coverage?: Record<Axis, AxisCoverage>;
  dimensionsWithoutData?: Record<Axis, string[]>;
  criticalDimensionsWithoutData?: Record<Axis, string[]>;
  nearBoundary?: Record<Axis, boolean>;
  axisGap?: { difference: number; direction: string } | null;
  humanReviewRequired?: boolean;
}

const AXIS_NAMES: Record<Axis, string> = {
  maturity: "Madurez",
  potential: "Potencial",
};
const AXES: Axis[] = ["maturity", "potential"];

/** ¿La salida es del motor interno (con niveles), no la del simulado? */
export function isInternalOutput(output: Record<string, unknown>): boolean {
  return (
    "maturityLevel" in output &&
    "potentialLevel" in output &&
    typeof output.coverage === "object" &&
    output.coverage !== null
  );
}

function score(value: number | null | undefined): string {
  return typeof value === "number"
    ? value.toLocaleString("es", { maximumFractionDigits: 2 })
    : "—";
}

function percent(value: number): string {
  return `${value.toLocaleString("es", { maximumFractionDigits: 1 })} %`;
}

function dimensions(codes: string[] | undefined): string {
  if (!codes || codes.length === 0) return "Ninguna";
  return codes
    .map((code) => DIMENSION_LABELS[code as ScoringDimension] ?? code)
    .join(", ");
}

/**
 * El resultado del motor interno, para decidir (PF-111): niveles en español,
 * Confianza, cobertura y suficiencia, dimensiones críticas sin datos, cercanía
 * a la frontera de nivel y brecha Madurez–Potencial. Sin pesos ni umbrales
 * (metodología confidencial): la salida no los trae.
 */
export function ResultSummary({ output }: { output: Record<string, unknown> }) {
  const result = output as unknown as InternalOutput;
  const insufficient = AXES.filter(
    (axis) => result.coverage?.[axis] && !result.coverage[axis].sufficient,
  );
  const level = (axis: Axis) => {
    const code = axis === "maturity" ? result.maturityLevel : result.potentialLevel;
    return code ? (LEVEL_LABELS[code] ?? code) : "Sin nivel";
  };

  return (
    <Flex vertical gap={12}>
      <Space wrap size={[8, 4]}>
        {result.experimental && <Tag color="gold">Metodología experimental</Tag>}
        {result.profile && (
          <Tag>
            {PROFILE_LABELS[result.profile as ScoringProfile] ?? result.profile}
          </Tag>
        )}
        {result.humanReviewRequired && (
          <Tag color="orange">El motor pide revisión humana</Tag>
        )}
      </Space>

      {insufficient.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title="Cobertura insuficiente: el resultado no tiene datos suficientes para emitirse tal cual."
          description={
            <ul style={{ margin: 0, paddingInlineStart: 20 }}>
              {insufficient.map((axis) => {
                const coverage = result.coverage![axis];
                const critical = result.criticalDimensionsWithoutData?.[axis] ?? [];
                return (
                  <li key={axis}>
                    {AXIS_NAMES[axis]}: responde {coverage.answered} de{" "}
                    {coverage.applicable} preguntas que aplican (
                    {percent(coverage.questionsPct)}) y cubre{" "}
                    {percent(coverage.weightPct)} del peso.
                    {critical.length > 0 &&
                      ` Faltan datos en dimensiones críticas: ${dimensions(critical)}.`}
                  </li>
                );
              })}
            </ul>
          }
        />
      )}

      <Descriptions
        size="small"
        bordered
        column={1}
        items={[
          ...AXES.map((axis) => ({
            key: axis,
            label: AXIS_NAMES[axis],
            children: (
              <Space wrap size={[8, 4]}>
                <Typography.Text strong>{level(axis)}</Typography.Text>
                <Typography.Text type="secondary">
                  {score(axis === "maturity" ? result.maturity : result.potential)} de 5
                </Typography.Text>
                {result.nearBoundary?.[axis] && (
                  <Tag color="blue">Cerca de la frontera de nivel</Tag>
                )}
              </Space>
            ),
          })),
          {
            key: "confidence",
            label: "Confianza",
            children: (
              <Space wrap size={[8, 4]}>
                <Typography.Text strong>
                  {result.confidenceLevel
                    ? (CONFIDENCE_LEVEL_LABELS[result.confidenceLevel] ??
                      result.confidenceLevel)
                    : "—"}
                </Typography.Text>
                <Typography.Text type="secondary">
                  {score(result.confidence)} de 1
                </Typography.Text>
                {result.weakSupport && <Tag color="orange">Respaldo débil</Tag>}
              </Space>
            ),
          },
          {
            key: "gap",
            label: "Brecha Madurez–Potencial",
            children: result.axisGap
              ? `${score(result.axisGap.difference)} · ${
                  AXIS_GAP_LABELS[result.axisGap.direction] ?? result.axisGap.direction
                }`
              : "Sin brecha relevante",
          },
          ...AXES.map((axis) => {
            const coverage = result.coverage?.[axis];
            return {
              key: `coverage-${axis}`,
              label: `Cobertura de ${AXIS_NAMES[axis]}`,
              children: coverage ? (
                <Space wrap size={[8, 4]}>
                  <Typography.Text>
                    {coverage.answered} de {coverage.applicable} preguntas (
                    {percent(coverage.questionsPct)}) · {percent(coverage.weightPct)}{" "}
                    del peso
                  </Typography.Text>
                  <Tag color={coverage.sufficient ? "green" : "red"}>
                    {coverage.sufficient ? "Suficiente" : "Insuficiente"}
                  </Tag>
                </Space>
              ) : (
                "—"
              ),
            };
          }),
          ...AXES.map((axis) => ({
            key: `critical-${axis}`,
            label: `Críticas sin datos (${AXIS_NAMES[axis]})`,
            children: dimensions(result.criticalDimensionsWithoutData?.[axis]),
          })),
          ...AXES.map((axis) => ({
            key: `without-${axis}`,
            label: `Dimensiones sin datos (${AXIS_NAMES[axis]})`,
            children: dimensions(result.dimensionsWithoutData?.[axis]),
          })),
        ]}
      />
    </Flex>
  );
}
