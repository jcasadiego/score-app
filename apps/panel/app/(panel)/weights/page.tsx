import type { Metadata } from "next";
import { verifySession } from "@/lib/auth/dal";
import { getToken } from "@/lib/auth/session";
import { ApiError } from "@/lib/api/errors";
import {
  getVersion,
  listVersions,
  type RuleSetVersionDetail,
  type RuleSetVersionsPage,
} from "@/lib/api/rule-sets";
import { PageError } from "@/components/page-error";
import { WeightsScreen } from "@/components/rules/weights-screen";

export const metadata: Metadata = {
  title: "Pesos del motor · Panel SCORE",
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveInt(value: string | undefined): number | undefined {
  if (!value || !/^[1-9][0-9]{0,8}$/.test(value)) return undefined;
  return Number(value);
}

export default async function WeightsPage({
  searchParams,
}: PageProps<"/weights">) {
  const session = await verifySession();
  const params = await searchParams;
  const page = positiveInt(firstValue(params.page)) ?? 1;
  const requested = positiveInt(firstValue(params.version));

  let history: RuleSetVersionsPage;
  let draftNumber: number | null;
  let activeNumber: number | null;
  let selected: RuleSetVersionDetail | null;
  try {
    const token = await getToken();
    if (!token) {
      throw new ApiError(401, "Tu sesión expiró. Vuelve a iniciar sesión.");
    }
    // Las versiones más nuevas (primera página) dicen si hay borrador y cuál
    // es la activa: el borrador siempre es la última, y la activa, la última
    // activada.
    const [latest, requestedPage] = await Promise.all([
      listVersions(token, 1),
      page > 1 ? listVersions(token, page) : null,
    ]);
    history = requestedPage ?? latest;
    draftNumber = latest.data.find((v) => v.status === "DRAFT")?.number ?? null;
    activeNumber =
      latest.data.find((v) => v.status === "ACTIVE")?.number ?? null;
    // Por defecto: el borrador, que es lo que se está trabajando; si no, la activa.
    const number = requested ?? draftNumber ?? activeNumber;
    selected = number ? await getVersion(token, number) : null;
  } catch (error) {
    return (
      <PageError
        error={error}
        fallback="No pudimos cargar los pesos del motor. Intenta de nuevo."
      />
    );
  }

  return (
    <WeightsScreen
      history={history}
      selected={selected}
      draftNumber={draftNumber}
      activeNumber={activeNumber}
      canEdit={session.role === "ADMIN"}
    />
  );
}
