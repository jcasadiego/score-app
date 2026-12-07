"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "antd";
import type { ApiFieldError } from "@/lib/api/errors";
import type {
  RuleSetVersionDetail,
  RuleSetVersionSummary,
  RuleSetVersionsPage,
} from "@/lib/api/rule-sets";
import {
  AXIS_LABELS,
  isAxis,
  isProfile,
  PROFILE_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  WEIGHT_COUNT,
} from "@/lib/rules/labels";
import { LocalDate } from "@/components/local-date";
import {
  activateVersionAction,
  createDraftAction,
  discardDraftAction,
  saveWeightsAction,
} from "@/app/(panel)/weights/actions";
import { WeightsEditor, type WeightValues } from "./weights-editor";

interface WeightsScreenProps {
  history: RuleSetVersionsPage;
  selected: RuleSetVersionDetail | null;
  draftNumber: number | null;
  activeNumber: number | null;
  /** Solo Aprobador. Ocultar es cortesía: quien valida el permiso es la API. */
  canEdit: boolean;
}

interface ActionError {
  title: string;
  errors?: ApiFieldError[];
}

/** `PROJECT.MATURITY` → "Artista o proyecto · Madurez". */
function fieldLabel(field: string | undefined): string | null {
  const [profile, axis] = (field ?? "").split(".");
  if (!isProfile(profile) || !isAxis(axis)) return null;
  return `${PROFILE_LABELS[profile]} · ${AXIS_LABELS[axis]}`;
}

const ISSUE_TEXT: Record<string, string> = {
  WEIGHT_MISSING: "faltan pesos por completar.",
  WEIGHT_OUT_OF_RANGE: "hay un peso fuera del rango de 0 a 100.",
};

function issueText(error: ApiFieldError): string {
  const label = fieldLabel(error.field);
  if (!label) return error.message;
  if (error.code === "AXIS_TOTAL_NOT_100") {
    const total = /suman (\d+)/.exec(error.message)?.[1];
    return `${label}: los pesos suman ${total ?? "otro valor"} y deben sumar 100.`;
  }
  return `${label}: ${ISSUE_TEXT[error.code ?? ""] ?? error.message}`;
}

function who(user: { name: string } | null): string {
  return user?.name ?? "Sistema";
}

/**
 * Pesos del motor de cálculo (PF-96). Muestra una versión (por defecto, el
 * borrador; si no hay, la activa) con una tabla por perfil, y el historial.
 * El Aprobador edita el borrador, lo descarta o lo activa; el Revisor solo ve.
 * Los datos vienen del servidor y cada cambio los recarga con `revalidatePath`.
 */
export function WeightsScreen({
  history,
  selected,
  draftNumber,
  activeNumber,
  canEdit,
}: WeightsScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { message, modal } = App.useApp();
  const [pending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<ActionError | null>(null);
  // Si hay cambios sin guardar en el editor: no se activa lo que no se guardó.
  const [dirty, setDirty] = useState(false);

  const editable = canEdit && selected?.status === "DRAFT";

  function navigate(changes: { version?: number; page?: number }) {
    const params = new URLSearchParams(searchParams);
    if (changes.version !== undefined) {
      params.set("version", String(changes.version));
    }
    if (changes.page !== undefined) {
      if (changes.page > 1) params.set("page", String(changes.page));
      else params.delete("page");
    }
    setActionError(null);
    startTransition(() => router.push(`${pathname}?${params}`));
  }

  function run(
    action: () => Promise<{
      ok: boolean;
      error?: string;
      errors?: ApiFieldError[];
    }>,
    success: string,
    after?: () => void,
  ) {
    setActionError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        message.success(success);
        after?.();
      } else {
        setActionError({
          title: result.error ?? "No pudimos completar la acción.",
          errors: result.errors,
        });
      }
    });
  }

  function createDraft() {
    modal.confirm({
      title: "¿Crear un borrador de pesos?",
      content: activeNumber
        ? `Copia los pesos de la versión ${activeNumber}, que es la activa. Los cálculos no cambian hasta que actives el borrador.`
        : "Empieza vacío: no hay una versión activa para copiar.",
      okText: "Crear borrador",
      cancelText: "Cancelar",
      onOk: () =>
        run(createDraftAction, "Borrador creado.", () => {
          // El borrador pasa a ser la versión por defecto.
          const params = new URLSearchParams(searchParams);
          params.delete("version");
          params.delete("page");
          router.push(params.size ? `${pathname}?${params}` : pathname);
        }),
    });
  }

  function save(version: RuleSetVersionDetail, values: WeightValues) {
    run(
      () => saveWeightsAction(version.number, values),
      "Pesos guardados.",
      () => setDirty(false),
    );
  }

  function activate(version: RuleSetVersionDetail) {
    modal.confirm({
      title: `¿Activar la versión ${version.number}?`,
      content: (
        <>
          {activeNumber
            ? `La versión ${activeNumber} queda retirada. `
            : ""}
          Los cálculos nuevos y los recálculos usarán estos pesos; los
          resultados que ya existen no cambian. Una versión activa ya no se
          puede modificar.
        </>
      ),
      okText: "Activar",
      cancelText: "Cancelar",
      onOk: () =>
        run(() => activateVersionAction(version.number), "Versión activada."),
    });
  }

  function discard(version: RuleSetVersionDetail) {
    modal.confirm({
      title: `¿Descartar el borrador ${version.number}?`,
      content: "Se pierden los cambios del borrador. La versión activa no cambia.",
      okText: "Descartar",
      okButtonProps: { danger: true },
      cancelText: "Cancelar",
      onOk: () =>
        run(
          () => discardDraftAction(version.number),
          "Borrador descartado.",
          () => {
            setDirty(false);
            const params = new URLSearchParams(searchParams);
            params.delete("version");
            router.push(params.size ? `${pathname}?${params}` : pathname);
          },
        ),
    });
  }

  const columns: TableColumnsType<RuleSetVersionSummary> = [
    {
      title: "Versión",
      dataIndex: "number",
      render: (number: number, row) => (
        <Space size={4} wrap>
          <Button
            type="link"
            style={{ padding: 0 }}
            onClick={() => navigate({ version: number })}
            aria-current={selected?.number === number ? "true" : undefined}
          >
            Versión {number}
          </Button>
          {row.isSample && <Tag>De ejemplo</Tag>}
        </Space>
      ),
    },
    {
      title: "Estado",
      dataIndex: "status",
      render: (status: RuleSetVersionSummary["status"]) => (
        <Tag color={STATUS_COLORS[status]}>{STATUS_LABELS[status]}</Tag>
      ),
    },
    {
      title: "Creada",
      key: "created",
      render: (_, row) => (
        <>
          {who(row.createdBy)} · <LocalDate iso={row.createdAt} />
        </>
      ),
    },
    {
      title: "Activada",
      key: "activated",
      render: (_, row) =>
        row.activatedAt ? (
          <>
            {who(row.activatedBy)} · <LocalDate iso={row.activatedAt} />
          </>
        ) : (
          "—"
        ),
    },
    {
      title: "Retirada",
      dataIndex: "retiredAt",
      render: (retiredAt: string | null) =>
        retiredAt ? <LocalDate iso={retiredAt} /> : "—",
    },
    {
      title: "Pesos",
      dataIndex: "weightCount",
      render: (count: number) => `${count} de ${WEIGHT_COUNT}`,
    },
  ];

  return (
    <Flex vertical gap={16}>
      <Flex wrap gap={12} justify="space-between" align="center">
        <Typography.Title level={3} style={{ margin: 0 }}>
          Pesos del motor
        </Typography.Title>
        {canEdit && draftNumber === null && (
          <Button type="primary" onClick={createDraft} loading={pending}>
            Crear borrador
          </Button>
        )}
      </Flex>
      <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
        Cuánto pesa cada dimensión en la Madurez y el Potencial de cada perfil.
        En cada perfil, los pesos de cada eje suman 100. Información confidencial
        de la metodología: no sale del panel.
      </Typography.Paragraph>

      {actionError && (
        <Alert
          type="error"
          showIcon
          closable={{ onClose: () => setActionError(null) }}
          title={actionError.title}
          description={
            actionError.errors?.length ? (
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {actionError.errors.map((e, i) => (
                  <li key={`${e.field ?? ""}-${i}`}>{issueText(e)}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      )}

      {!selected ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Todavía no hay versiones de pesos."
          />
        </Card>
      ) : (
        <Card
          title={
            <Space wrap size={8}>
              <span>Versión {selected.number}</span>
              <Tag color={STATUS_COLORS[selected.status]}>
                {STATUS_LABELS[selected.status]}
              </Tag>
              {selected.isSample && <Tag>De ejemplo</Tag>}
            </Space>
          }
          extra={
            editable && (
              <Button
                danger
                onClick={() => discard(selected)}
                disabled={pending}
              >
                Descartar borrador
              </Button>
            )
          }
        >
          <Descriptions
            size="small"
            column={{ xs: 1, md: 3 }}
            style={{ marginBottom: 16 }}
            items={[
              {
                key: "created",
                label: "Creada",
                children: (
                  // En un span: el contenido de Descriptions es flex y se
                  // come el espacio entre el nombre y la fecha.
                  <span>
                    {who(selected.createdBy)} · <LocalDate iso={selected.createdAt} />
                  </span>
                ),
              },
              {
                key: "activated",
                label: "Activada",
                children: selected.activatedAt ? (
                  // En un span: el contenido de Descriptions es flex y se
                  // come el espacio entre el nombre y la fecha.
                  <span>
                    {who(selected.activatedBy)} · <LocalDate iso={selected.activatedAt} />
                  </span>
                ) : (
                  "—"
                ),
              },
              {
                key: "retired",
                label: "Retirada",
                children: selected.retiredAt ? (
                  <LocalDate iso={selected.retiredAt} />
                ) : (
                  "—"
                ),
              },
            ]}
          />
          <Typography.Paragraph type="secondary">
            {selected.status === "DRAFT"
              ? canEdit
                ? "Puedes guardar el borrador incompleto. Para activarlo, cada perfil y eje debe sumar 100."
                : "Borrador en preparación. Solo el Aprobador puede editarlo y activarlo."
              : "Solo lectura: una versión activa o retirada no se modifica. Para cambiar los pesos, crea un borrador."}
            {selected.isSample &&
              " Estos pesos son los experimentales de la transferencia técnica, no los aprobados por el cliente."}
          </Typography.Paragraph>

          <WeightsEditor
            // Versión nueva o guardada: el editor arranca de lo del servidor.
            key={`${selected.number}-${selected.updatedAt}`}
            weights={selected.weights}
            editable={editable}
            busy={pending}
            onDirtyChange={setDirty}
            onSave={(values) => save(selected, values)}
            onActivate={() => activate(selected)}
            canActivate={!dirty}
          />
        </Card>
      )}

      <Card title="Historial de versiones">
        <Table<RuleSetVersionSummary>
          rowKey="number"
          size="middle"
          dataSource={history.data}
          columns={columns}
          loading={pending}
          scroll={{ x: 900 }}
          rowClassName={(row) =>
            row.number === selected?.number ? "ant-table-row-selected" : ""
          }
          pagination={{
            current: history.page,
            pageSize: history.pageSize,
            total: history.total,
            showSizeChanger: false,
            hideOnSinglePage: true,
            onChange: (page) => navigate({ page }),
          }}
        />
      </Card>
    </Flex>
  );
}
