import "server-only";
import { callApi, type ResourceMessages } from "./client";
import type {
  RuleSetVersionStatus,
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from "@/lib/rules/labels";

export interface RuleSetWeight {
  profile: ScoringProfile;
  dimension: ScoringDimension;
  axis: ScoringAxis;
  value: number;
}

interface UserRef {
  id: string;
  name: string;
}

export interface RuleSetVersionSummary {
  id: string;
  number: number;
  status: RuleSetVersionStatus;
  isSample: boolean;
  /** Nulo si la creó o activó el sistema. */
  createdBy: UserRef | null;
  createdAt: string;
  activatedBy: UserRef | null;
  activatedAt: string | null;
  retiredAt: string | null;
  updatedAt: string;
  weightCount: number;
}

export interface RuleSetVersionDetail
  extends Omit<RuleSetVersionSummary, "weightCount"> {
  weights: RuleSetWeight[];
}

export interface RuleSetVersionsPage {
  data: RuleSetVersionSummary[];
  total: number;
  page: number;
  pageSize: number;
}

const MESSAGES: ResourceMessages = {
  notFound: "No encontramos esa versión de pesos. Recarga la página.",
};

const base = (number: number) =>
  `/rule-set-versions/${encodeURIComponent(String(number))}`;

export function listVersions(
  token: string,
  page: number,
  pageSize = 10,
): Promise<RuleSetVersionsPage> {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  return callApi(token, `/rule-set-versions?${params}`, MESSAGES);
}

export function getVersion(
  token: string,
  number: number,
): Promise<RuleSetVersionDetail> {
  return callApi(token, base(number), MESSAGES);
}

export function createDraft(token: string): Promise<RuleSetVersionDetail> {
  return callApi(token, "/rule-set-versions", MESSAGES, { method: "POST" });
}

export function replaceWeights(
  token: string,
  number: number,
  weights: RuleSetWeight[],
): Promise<RuleSetVersionDetail> {
  return callApi(token, `${base(number)}/weights`, MESSAGES, {
    method: "PUT",
    body: JSON.stringify({ weights }),
  });
}

export function discardDraft(token: string, number: number): Promise<void> {
  return callApi(token, base(number), MESSAGES, { method: "DELETE" });
}

export function activateVersion(
  token: string,
  number: number,
): Promise<RuleSetVersionDetail> {
  return callApi(token, `${base(number)}/activate`, MESSAGES, {
    method: "POST",
  });
}
