"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  App,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Select,
  Skeleton,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "antd";
import type { Lead, PaginatedLeads } from "@/lib/api/leads";
import type { CrmStatus, PaginatedCrmSyncEvents } from "@/lib/api/crm";
import {
  CRM_SYNC_STATUSES,
  CRM_SYNC_STATUS_LABELS,
  type CrmSyncStatus,
} from "@/lib/crm/labels";
import {
  LEAD_STATUS_COLORS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  FAMILY_LABELS,
  FAMILIES,
  type LeadStatus,
  type DiagnosticFamily,
} from "@/lib/leads/labels";
import { ReactiveSearch } from "@/components/reactive-search";
import { LocalDate } from "@/components/local-date";
import { GenerateDiagnosticModal } from "@/components/diagnostics/generate-diagnostic-modal";
import { RegisterPaymentModal } from "@/components/payments/register-payment-modal";
import { CrmSection, CrmSyncStatusTag } from "./crm-section";

interface LeadScreenFilters {
  q: string;
  family?: DiagnosticFamily;
  status?: LeadStatus;
  crm?: CrmSyncStatus;
}

/** El lead abierto (`?lead=` en la URL) y sus envíos al CRM. */
export interface LeadDetail {
  leadId: string;
  /** `null` si no se pudo cargar (`error` dice por qué). */
  lead: Lead | null;
  error?: string;
  events: PaginatedCrmSyncEvents | null;
  eventsError?: string;
}

interface LeadsScreenProps {
  page: PaginatedLeads;
  filters: LeadScreenFilters;
  detail: LeadDetail | null;
  /** `null` si no se pudo saber qué CRM está configurado. */
  crm: CrmStatus | null;
  /** Generar sin pago es solo del Aprobador; la API lo valida igual. */
  canGenerateDiagnostic: boolean;
  /** Pagos es solo del Aprobador (CLAUDE.md 5.3); la API lo valida igual. */
  canManagePayments: boolean;
}

function paymentsHref(leadId: string) {
  return `/payments?leadId=${encodeURIComponent(leadId)}`;
}

const pluralLeads = new Intl.PluralRules("es");

function totalText(total: number): string {
  const count = new Intl.NumberFormat("es").format(total);
  return `${count} ${pluralLeads.select(total) === "one" ? "lead" : "leads"}`;
}

const FAMILY_OPTIONS = FAMILIES.map((f) => ({
  value: f,
  label: FAMILY_LABELS[f],
}));

const STATUS_OPTIONS = LEAD_STATUSES.map((e) => ({
  value: e,
  label: LEAD_STATUS_LABELS[e],
}));

const CRM_OPTIONS = CRM_SYNC_STATUSES.map((s) => ({
  value: s,
  label: `CRM: ${CRM_SYNC_STATUS_LABELS[s].toLowerCase()}`,
}));

/** "instagram · lanzamiento-2026", o null si el lead no trae UTM. */
function leadSource(lead: Lead): string | null {
  const parts = [lead.utmSource, lead.utmCampaign].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function NoData() {
  return <Typography.Text type="secondary">—</Typography.Text>;
}

function StatusTag({ status }: { status: LeadStatus }) {
  return (
    <Tag color={LEAD_STATUS_COLORS[status]} style={{ marginInlineEnd: 0 }}>
      {LEAD_STATUS_LABELS[status]}
    </Tag>
  );
}

/**
 * Los datos llegan del Server Component; filtros, página y lead abierto viven
 * en la URL. Reintentar un envío al CRM es una Server Action con
 * `revalidatePath`, que trae los datos actualizados — no hay copia local.
 */
export function LeadsScreen({
  page,
  filters,
  detail,
  crm,
  canGenerateDiagnostic,
  canManagePayments,
}: LeadsScreenProps) {
  const { message } = App.useApp();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navigating, startNavigation] = useTransition();
  const [loadingDetail, startDetail] = useTransition();
  // El drawer se abre al instante; la URL (y los envíos al CRM) llegan después.
  const [openLeadId, setOpenLeadId] = useOptimistic(detail?.leadId ?? null);
  // Vacía el buscador al limpiar los filtros.
  const [searchReset, setSearchReset] = useState(0);
  // Lead para el que se genera el diagnóstico; `generateKey` monta un
  // formulario nuevo en cada apertura.
  const [generateFor, setGenerateFor] = useState<Lead | null>(null);
  const [generateKey, setGenerateKey] = useState(0);
  // Lead al que se le registra un pago; mismo patrón de `key` por apertura.
  const [paymentFor, setPaymentFor] = useState<Lead | null>(null);
  const [paymentKey, setPaymentKey] = useState(0);

  function registerPayment(lead: Lead) {
    setPaymentKey((k) => k + 1);
    setPaymentFor(lead);
  }
  // Lo que mandó el servidor si ya llegó; mientras, la fila de la tabla.
  const detailReady = detail !== null && detail.leadId === openLeadId;
  const openLead = openLeadId
    ? ((detailReady ? detail.lead : null) ??
      page.data.find((l) => l.id === openLeadId) ??
      null)
    : null;

  /** Abre o cierra el detalle; el historial no guarda cada apertura. */
  function showLead(leadId: string | null, crmPage = 1) {
    const params = new URLSearchParams(searchParams);
    if (leadId) params.set("lead", leadId);
    else params.delete("lead");
    if (leadId && crmPage > 1) params.set("crmPage", String(crmPage));
    else params.delete("crmPage");
    const query = params.toString();
    startDetail(() => {
      setOpenLeadId(leadId);
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    });
  }

  const hasFilters = Boolean(
    filters.q || filters.family || filters.status || filters.crm,
  );

  /**
   * Cambia filtros/página en la URL; cualquier filtro nuevo vuelve a la
   * página 1. `replace` no agrega una entrada al historial: es para la
   * búsqueda mientras se escribe.
   */
  function navigate(
    changes: Partial<LeadScreenFilters> & { page?: number },
    { replace = false } = {},
  ) {
    const params = new URLSearchParams(searchParams);
    for (const key of ["q", "family", "status", "crm"] as const) {
      if (!(key in changes)) continue;
      const value = changes[key];
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const newPage = changes.page ?? 1;
    if (newPage > 1) params.set("page", String(newPage));
    else params.delete("page");

    const query = params.toString();
    const target = query ? `${pathname}?${query}` : pathname;
    startNavigation(() => {
      if (replace) router.replace(target);
      else router.push(target);
    });
  }

  function clearFilters() {
    setSearchReset((n) => n + 1);
    navigate({ q: "", family: undefined, status: undefined, crm: undefined });
  }

  const columns: TableColumnsType<Lead> = [
    {
      title: "Nombre",
      dataIndex: "name",
      key: "name",
      render: (name: string, lead) => (
        <Typography.Link
          onClick={(e) => {
            e.stopPropagation();
            showLead(lead.id);
          }}
          style={{ overflowWrap: "anywhere" }}
        >
          {name}
        </Typography.Link>
      ),
    },
    {
      title: "Correo",
      dataIndex: "email",
      key: "email",
      render: (email: string) => (
        <span style={{ overflowWrap: "anywhere" }}>{email}</span>
      ),
    },
    {
      title: "Teléfono",
      dataIndex: "phone",
      key: "phone",
      render: (phone: string | null) =>
        phone ? (
          <span style={{ whiteSpace: "nowrap" }}>{phone}</span>
        ) : (
          <NoData />
        ),
    },
    {
      title: "Familia",
      dataIndex: "family",
      key: "family",
      render: (family: DiagnosticFamily) => FAMILY_LABELS[family],
    },
    {
      title: "Origen",
      key: "source",
      render: (_, lead) => {
        const text = leadSource(lead);
        return text ? (
          <span style={{ overflowWrap: "anywhere" }}>{text}</span>
        ) : (
          <NoData />
        );
      },
    },
    {
      title: "Estado",
      dataIndex: "status",
      key: "status",
      width: 120,
      render: (status: LeadStatus) => <StatusTag status={status} />,
    },
    {
      // El estado general de los envíos al CRM; "—" si el lead nunca tuvo
      // envíos (leads anteriores a PF-80).
      title: "CRM",
      dataIndex: "crmSyncStatus",
      key: "crmSyncStatus",
      width: 130,
      render: (status: CrmSyncStatus | null) =>
        status ? (
          <CrmSyncStatusTag status={status} />
        ) : (
          <Typography.Text type="secondary" aria-label="Sin envíos al CRM">
            —
          </Typography.Text>
        ),
    },
    {
      title: "Fecha",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 170,
      render: (createdAt: string) => <LocalDate iso={createdAt} />,
    },
    ...(canManagePayments
      ? [
          {
            title: "Pagos",
            key: "payments",
            width: 190,
            render: (_: unknown, lead: Lead) => (
              <Flex gap={8} onClick={(e) => e.stopPropagation()}>
                <Button size="small" onClick={() => registerPayment(lead)}>
                  Registrar pago
                </Button>
                <Link href={paymentsHref(lead.id)}>
                  <Button size="small" type="link">
                    Ver
                  </Button>
                </Link>
              </Flex>
            ),
          },
        ]
      : []),
  ];

  const emptyState = hasFilters ? (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description="Ningún lead coincide con los filtros."
    >
      <Button onClick={clearFilters}>Limpiar filtros</Button>
    </Empty>
  ) : (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description="Aún no llegan leads del formulario de precalificación."
    />
  );

  return (
    <div>
      <Typography.Title
        level={3}
        style={{ margin: 0, marginBottom: 16, letterSpacing: "-0.01em" }}
      >
        Leads
      </Typography.Title>

      {crm?.simulated && (
        <Alert
          type="info"
          showIcon
          title="CRM en modo simulado: los datos no salen de SCORE."
          style={{ marginBottom: 16 }}
        />
      )}

      <Flex gap={12} wrap style={{ marginBottom: 16 }}>
        <ReactiveSearch
          resetKey={searchReset}
          initialValue={filters.q}
          onSearch={(q) => navigate({ q }, { replace: true })}
          placeholder="Buscar por nombre o correo"
          ariaLabel="Buscar leads"
          loading={navigating}
          style={{ width: 320, maxWidth: "100%" }}
        />
        <Select<DiagnosticFamily>
          value={filters.family}
          placeholder="Todas las familias"
          aria-label="Filtrar por familia"
          allowClear
          options={FAMILY_OPTIONS}
          onChange={(family) => navigate({ family })}
          style={{ width: 200 }}
        />
        <Select<LeadStatus>
          value={filters.status}
          placeholder="Todos los estados"
          aria-label="Filtrar por estado"
          allowClear
          options={STATUS_OPTIONS}
          onChange={(status) => navigate({ status })}
          style={{ width: 200 }}
        />
        <Select<CrmSyncStatus>
          value={filters.crm}
          placeholder="Todos los envíos al CRM"
          aria-label="Filtrar por envío al CRM"
          allowClear
          options={CRM_OPTIONS}
          onChange={(crm) => navigate({ crm })}
          style={{ width: 220 }}
        />
      </Flex>

      <Table<Lead>
        rowKey="id"
        size="middle"
        dataSource={page.data}
        columns={columns}
        loading={navigating}
        scroll={{ x: 960 }}
        locale={{ emptyText: emptyState }}
        onRow={(lead) => ({
          onClick: () => showLead(lead.id),
          style: { cursor: "pointer" },
        })}
        pagination={{
          current: page.page,
          pageSize: page.pageSize,
          total: page.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          showTotal: totalText,
          onChange: (nextPage) => navigate({ page: nextPage }),
        }}
      />

      <Drawer
        title={openLead?.name}
        open={openLeadId !== null}
        onClose={() => showLead(null)}
        size="large"
        destroyOnHidden
      >
        {openLeadId &&
          !openLead &&
          (detailReady && detail.error ? (
            <Alert type="error" showIcon title={detail.error} />
          ) : (
            <Skeleton active />
          ))}
        {openLead && (
          <Flex vertical gap={24}>
            <div>
              <Typography.Text
                type="secondary"
                style={{ display: "block", marginBottom: 8 }}
              >
                Estado
              </Typography.Text>
              {/* Lo cambia SCORE al activar el diagnóstico; el seguimiento
                  comercial vive en el CRM (PF-80). */}
              <StatusTag status={openLead.status} />
            </div>

            <div>
              <Typography.Text
                type="secondary"
                style={{ display: "block", marginBottom: 8 }}
              >
                Diagnóstico
              </Typography.Text>
              {openLead.diagnostic ? (
                <Link
                  href={`/diagnostics/${encodeURIComponent(openLead.diagnostic.id)}`}
                >
                  <Button>Ver diagnóstico</Button>
                </Link>
              ) : canGenerateDiagnostic ? (
                <Button
                  type="primary"
                  onClick={() => {
                    setGenerateKey((k) => k + 1);
                    setGenerateFor(openLead);
                  }}
                >
                  Generar diagnóstico
                </Button>
              ) : (
                <Typography.Text type="secondary">
                  Todavía no tiene. Lo genera un Aprobador.
                </Typography.Text>
              )}
            </div>

            {canManagePayments && (
              <div>
                <Typography.Text
                  type="secondary"
                  style={{ display: "block", marginBottom: 8 }}
                >
                  Pagos
                </Typography.Text>
                <Flex gap={8} wrap>
                  <Button onClick={() => registerPayment(openLead)}>
                    Registrar pago
                  </Button>
                  <Link href={paymentsHref(openLead.id)}>
                    <Button>Ver pagos del lead</Button>
                  </Link>
                </Flex>
              </div>
            )}

            <CrmSection
              key={openLead.id}
              leadId={openLead.id}
              syncStatus={openLead.crmSyncStatus}
              events={detailReady ? detail.events : null}
              eventsError={detailReady ? detail.eventsError : undefined}
              simulated={crm?.simulated ?? null}
              loading={loadingDetail}
              onPageChange={(p) => showLead(openLead.id, p)}
            />

            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label="Correo">
                <Typography.Text
                  copyable
                  style={{ overflowWrap: "anywhere" }}
                >
                  {openLead.email}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="Teléfono">
                {openLead.phone ? (
                  <Typography.Text copyable>
                    {openLead.phone}
                  </Typography.Text>
                ) : (
                  <NoData />
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Familia">
                {FAMILY_LABELS[openLead.family]}
              </Descriptions.Item>
              <Descriptions.Item label="Proyecto, empresa o evento">
                {openLead.projectName ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="País">
                {openLead.country ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="Rol">
                {openLead.projectRole ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="Enlaces">
                {openLead.links ? (
                  <Typography.Text style={{ overflowWrap: "anywhere" }}>
                    {openLead.links}
                  </Typography.Text>
                ) : (
                  <NoData />
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Acepta recibir novedades">
                {openLead.marketingConsent ? "Sí" : "No"}
              </Descriptions.Item>
              <Descriptions.Item label="Fuente (utm_source)">
                {openLead.utmSource ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="Medio (utm_medium)">
                {openLead.utmMedium ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="Campaña (utm_campaign)">
                {openLead.utmCampaign ?? <NoData />}
              </Descriptions.Item>
              <Descriptions.Item label="Recibido">
                <LocalDate iso={openLead.createdAt} />
              </Descriptions.Item>
              <Descriptions.Item label="Última actualización">
                <LocalDate iso={openLead.updatedAt} />
              </Descriptions.Item>
            </Descriptions>
          </Flex>
        )}
      </Drawer>

      {canGenerateDiagnostic && generateFor && (
        <GenerateDiagnosticModal
          key={generateKey}
          open
          lead={{
            id: generateFor.id,
            name: generateFor.name,
            email: generateFor.email,
          }}
          onClose={() => setGenerateFor(null)}
        />
      )}

      {canManagePayments && paymentFor && (
        <RegisterPaymentModal
          key={paymentKey}
          lead={{
            id: paymentFor.id,
            name: paymentFor.name,
            email: paymentFor.email,
          }}
          onClose={() => setPaymentFor(null)}
          onRegistered={() => {
            setPaymentFor(null);
            message.success(
              `Pago de ${paymentFor.name} registrado como pendiente.`,
            );
          }}
        />
      )}
    </div>
  );
}
