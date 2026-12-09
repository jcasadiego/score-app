"use client";

import { useTransition } from "react";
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
  Tooltip,
  Typography,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import type {
  MarketData,
  MarketDataSnapshot,
  MarketMetric,
  MarketRankingEntry,
} from "@/lib/api/market-data";
import {
  MARKET_DATA_WARNING,
  MARKET_ENTITY_LABELS,
  MARKET_ERROR_LABELS,
  MARKET_METRIC_LABELS,
  MARKET_PROVIDER_LABELS,
  MARKET_RANKING_LABELS,
} from "@/lib/diagnostics/market-data-labels";
import { LocalDate } from "@/components/local-date";
import { refreshMarketDataAction } from "@/app/(panel)/diagnostics/actions";

/** `data` nulo con `error`: no se pudo cargar. */
export interface MarketDataState {
  data: MarketData | null;
  error?: string;
}

const numberFormat = new Intl.NumberFormat("es");
const monthFormat = new Intl.DateTimeFormat("es", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});

function FictitiousTag() {
  return (
    <Tag color="volcano" style={{ fontWeight: 600 }}>
      FICTICIO
    </Tag>
  );
}

function MetricValue({ metric }: { metric: MarketMetric }) {
  return (
    <Flex vertical gap={4}>
      <Typography.Text strong>{numberFormat.format(metric.value)}</Typography.Text>
      {metric.points.length > 1 && (
        <Space wrap size={[4, 4]}>
          {metric.points.map((point) => (
            <Tag key={point.observedAt}>
              {monthFormat.format(new Date(point.observedAt))}:{" "}
              {numberFormat.format(point.value)}
            </Tag>
          ))}
        </Space>
      )}
    </Flex>
  );
}

function RankingTable({
  kind,
  entries,
}: {
  kind: string;
  entries: MarketRankingEntry[];
}) {
  const labels = MARKET_RANKING_LABELS[kind] ?? { title: kind };
  const showsCountry =
    kind === "CITY" || entries.some((entry) => entry.countryCode && kind !== "COUNTRY");
  return (
    <div>
      <Typography.Text strong>{labels.title}</Typography.Text>
      <Table<MarketRankingEntry>
        rowKey="position"
        size="small"
        pagination={false}
        dataSource={entries}
        columns={[
          { title: "#", dataIndex: "position", key: "position", width: 48 },
          { title: "Nombre", dataIndex: "name", key: "name" },
          ...(showsCountry
            ? [{ title: "País", dataIndex: "countryCode", key: "countryCode" }]
            : []),
          ...(labels.value
            ? [
                {
                  title: labels.value,
                  dataIndex: "value",
                  key: "value",
                  align: "right" as const,
                  render: (value: number | null) =>
                    value === null ? "—" : numberFormat.format(value),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

function Snapshot({ snapshot }: { snapshot: MarketDataSnapshot }) {
  const order = Object.keys(MARKET_RANKING_LABELS);
  const kinds = [...new Set(snapshot.rankings.map((entry) => entry.kind))].sort(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
  return (
    <Flex vertical gap={16}>
      <Descriptions
        size="small"
        column={1}
        items={[
          {
            key: "provider",
            label: "Fuente",
            children: MARKET_PROVIDER_LABELS[snapshot.provider] ?? snapshot.provider,
          },
          {
            key: "fetchedAt",
            label: "Consultado el",
            children: <LocalDate iso={snapshot.fetchedAt} />,
          },
          {
            key: "identifiers",
            label: "Consultado con",
            children: (
              <Space wrap size={[6, 6]}>
                {snapshot.identifiers.map((identifier) => (
                  <Tag key={`${identifier.kind}:${identifier.externalId}`}>
                    {MARKET_ENTITY_LABELS[identifier.kind] ?? identifier.kind}:{" "}
                    {identifier.externalId}
                  </Tag>
                ))}
              </Space>
            ),
          },
          ...snapshot.metrics.map((metric) => ({
            key: metric.code,
            label: MARKET_METRIC_LABELS[metric.code] ?? metric.code,
            children: <MetricValue metric={metric} />,
          })),
        ]}
      />
      {kinds.map((kind) => (
        <RankingTable
          key={kind}
          kind={kind}
          entries={snapshot.rankings.filter((entry) => entry.kind === kind)}
        />
      ))}
    </Flex>
  );
}

/**
 * Datos de mercado de contraste (PF-114). Nada se consulta al abrir el caso:
 * la primera consulta y cada refresco los pide una persona. Con la revisión
 * aprobada quedan fijos. Con `MARKET_DATA_DRIVER=disabled` la sección no se
 * muestra.
 */
export function MarketDataSection({
  diagnosticId,
  state,
}: {
  diagnosticId: string;
  state: MarketDataState | null;
}) {
  const { message } = App.useApp();
  const [refreshing, startRefresh] = useTransition();

  if (!state) return null;
  if (!state.data) {
    return (
      <Card title="Datos de mercado (contraste)" size="small">
        <Alert type="error" showIcon title={state.error} />
      </Card>
    );
  }
  const data = state.data;
  if (!data.enabled) return null;

  const blockedReason = data.frozen
    ? "La revisión está aprobada: los datos quedaron fijos a la fecha de la consulta."
    : !data.hasIdentifiers
      ? "El cliente no dejó un enlace de Spotify o YouTube que se pueda consultar."
      : null;

  function refresh() {
    startRefresh(async () => {
      const result = await refreshMarketDataAction(diagnosticId);
      if (result.ok) message.success("Datos de mercado actualizados.");
      else message.error(result.error ?? "No pudimos consultar los datos de mercado.");
    });
  }

  const button = (
    <Button
      icon={<ReloadOutlined />}
      loading={refreshing}
      disabled={Boolean(blockedReason) || Boolean(data.refreshAvailableAt)}
      onClick={refresh}
    >
      {data.snapshot ? "Actualizar" : "Consultar"}
    </Button>
  );

  return (
    <Card
      size="small"
      title={
        <Space size={8}>
          Datos de mercado (contraste)
          {data.simulated && <FictitiousTag />}
        </Space>
      }
      extra={
        data.frozen ? null : data.refreshAvailableAt ? (
          <Tooltip
            title={
              <>
                Se consultaron hace poco. Se puede volver a consultar desde el{" "}
                <LocalDate iso={data.refreshAvailableAt} />.
              </>
            }
          >
            <span>{button}</span>
          </Tooltip>
        ) : (
          button
        )
      }
    >
      <Flex vertical gap={12}>
        <Alert type="info" showIcon title={MARKET_DATA_WARNING} />
        {data.simulated && (
          <Alert
            type="warning"
            showIcon
            title="Los datos son ficticios: todavía no hay un proveedor conectado."
          />
        )}
        {blockedReason && (
          <Typography.Text type="secondary">{blockedReason}</Typography.Text>
        )}
        {data.lastRequest?.status === "FAILED" && (
          <Alert
            type="warning"
            showIcon
            title={`La última consulta falló: ${
              MARKET_ERROR_LABELS[data.lastRequest.errorCode ?? ""] ??
              "error desconocido"
            }.${data.snapshot ? " Se muestran los datos anteriores." : ""}`}
          />
        )}
        {data.snapshot ? (
          <Snapshot snapshot={data.snapshot} />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Todavía no se consultaron los datos de mercado de este caso."
          />
        )}
      </Flex>
    </Card>
  );
}
