"use client";

import { useState } from "react";
import {
  Badge,
  Button,
  Flex,
  InputNumber,
  Space,
  Table,
  Tabs,
  Typography,
  type TableColumnsType,
} from "antd";
import type { RuleSetWeight } from "@/lib/api/rule-sets";
import {
  AXES,
  AXIS_LABELS,
  AXIS_TOTAL,
  DIMENSION_LABELS,
  DIMENSIONS,
  PROFILE_LABELS,
  PROFILES,
  WEIGHT_MAX,
  WEIGHT_MIN,
  weightKey,
  type ScoringAxis,
  type ScoringDimension,
  type ScoringProfile,
} from "@/lib/rules/labels";

/** Los pesos que se envían al guardar (solo los que tienen valor). */
export type WeightValues = RuleSetWeight[];

interface WeightsEditorProps {
  weights: RuleSetWeight[];
  editable: boolean;
  busy: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (values: WeightValues) => void;
  onActivate: () => void;
  /** Falso con cambios sin guardar: se activa lo guardado, no lo de pantalla. */
  canActivate: boolean;
}

type Values = Record<string, number | null>;

function toValues(weights: RuleSetWeight[]): Values {
  const values: Values = {};
  for (const w of weights) {
    values[weightKey(w.profile, w.axis, w.dimension)] = w.value;
  }
  return values;
}

interface AxisState {
  total: number;
  missing: number;
}

function axisState(
  values: Values,
  profile: ScoringProfile,
  axis: ScoringAxis,
): AxisState {
  let total = 0;
  let missing = 0;
  for (const dimension of DIMENSIONS) {
    const value = values[weightKey(profile, axis, dimension)];
    if (value === null || value === undefined) missing += 1;
    else total += value;
  }
  return { total, missing };
}

const axisOk = ({ total, missing }: AxisState) =>
  missing === 0 && total === AXIS_TOTAL;

/**
 * Tabla de pesos por perfil: dimensiones en filas, Madurez y Potencial en
 * columnas, con la suma de cada eje. Editable solo en un borrador del
 * Aprobador. Lo editado vive aquí hasta guardar; el padre lo vuelve a montar
 * (`key`) con lo del servidor después de cada guardado.
 */
export function WeightsEditor({
  weights,
  editable,
  busy,
  onDirtyChange,
  onSave,
  onActivate,
  canActivate,
}: WeightsEditorProps) {
  const [values, setValues] = useState<Values>(() => toValues(weights));
  const [dirty, setDirty] = useState(false);

  function change(key: string, value: number | null) {
    setValues((current) => ({ ...current, [key]: value }));
    if (!dirty) {
      setDirty(true);
      onDirtyChange(true);
    }
  }

  function save() {
    const out: WeightValues = [];
    for (const profile of PROFILES) {
      for (const axis of AXES) {
        for (const dimension of DIMENSIONS) {
          const value = values[weightKey(profile, axis, dimension)];
          if (value !== null && value !== undefined) {
            out.push({ profile, axis, dimension, value });
          }
        }
      }
    }
    onSave(out);
  }

  const allOk = PROFILES.every((profile) =>
    AXES.every((axis) => axisOk(axisState(values, profile, axis))),
  );

  function columns(profile: ScoringProfile): TableColumnsType<ScoringDimension> {
    return [
      {
        title: "Dimensión",
        key: "dimension",
        render: (_, dimension) => DIMENSION_LABELS[dimension],
      },
      ...AXES.map((axis) => ({
        title: AXIS_LABELS[axis],
        key: axis,
        width: 160,
        align: "right" as const,
        render: (_: unknown, dimension: ScoringDimension) => {
          const key = weightKey(profile, axis, dimension);
          const value = values[key];
          if (!editable) return value ?? "—";
          return (
            <InputNumber
              aria-label={`${AXIS_LABELS[axis]} de ${DIMENSION_LABELS[dimension]} (${PROFILE_LABELS[profile]})`}
              min={WEIGHT_MIN}
              max={WEIGHT_MAX}
              precision={0}
              step={1}
              value={value ?? null}
              onChange={(next) =>
                change(key, typeof next === "number" ? next : null)
              }
              disabled={busy}
              style={{ width: 96 }}
            />
          );
        },
      })),
    ];
  }

  function summary(profile: ScoringProfile) {
    return (
      <Table.Summary.Row>
        <Table.Summary.Cell index={0}>
          <Typography.Text strong>Suma</Typography.Text>
        </Table.Summary.Cell>
        {AXES.map((axis, i) => {
          const state = axisState(values, profile, axis);
          const ok = axisOk(state);
          return (
            <Table.Summary.Cell key={axis} index={i + 1} align="right">
              <Typography.Text strong type={ok ? "success" : "danger"}>
                {state.total} de {AXIS_TOTAL}
              </Typography.Text>
              {state.missing > 0 && (
                <Typography.Text type="danger" style={{ display: "block" }}>
                  {state.missing === 1
                    ? "Falta 1 peso"
                    : `Faltan ${state.missing} pesos`}
                </Typography.Text>
              )}
            </Table.Summary.Cell>
          );
        })}
      </Table.Summary.Row>
    );
  }

  return (
    <Flex vertical gap={16}>
      <Tabs
        items={PROFILES.map((profile) => {
          const ok = AXES.every((axis) =>
            axisOk(axisState(values, profile, axis)),
          );
          return {
            key: profile,
            label: (
              <Space size={6}>
                {PROFILE_LABELS[profile]}
                {!ok && (
                  <Badge
                    status="error"
                    aria-label="Algún eje no suma 100"
                    title="Algún eje no suma 100"
                  />
                )}
              </Space>
            ),
            children: (
              <Table<ScoringDimension>
                rowKey={(dimension) => dimension}
                size="small"
                dataSource={[...DIMENSIONS]}
                columns={columns(profile)}
                pagination={false}
                scroll={{ x: 520 }}
                summary={() => (
                  <Table.Summary fixed>{summary(profile)}</Table.Summary>
                )}
              />
            ),
          };
        })}
      />

      {editable && (
        <Flex wrap gap={12} justify="flex-end" align="center">
          {dirty && (
            <Typography.Text type="secondary">
              Tienes cambios sin guardar.
            </Typography.Text>
          )}
          {!dirty && !allOk && (
            <Typography.Text type="secondary">
              Para activar, cada perfil y eje debe sumar 100.
            </Typography.Text>
          )}
          <Button onClick={save} disabled={!dirty} loading={busy}>
            Guardar borrador
          </Button>
          <Button
            type="primary"
            onClick={onActivate}
            disabled={busy || dirty || !canActivate || !allOk}
          >
            Activar
          </Button>
        </Flex>
      )}
    </Flex>
  );
}
