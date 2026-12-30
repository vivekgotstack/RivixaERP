// Keep tour plan types, status labels and authenticated API calls together.
import { request } from "../field/api";

export const workTypes = { FIELD: "Field work", OFFICE: "Office", HOLIDAY: "Holiday" };
export const states = { DRAFT: "Draft", SUBMITTED: "Awaiting approval", APPROVED: "Approved", RETURNED: "Changes requested" };

export type TourDay = { date: string; workType: keyof typeof workTypes; town: string; jointWith: string; customerIds: number[] };
export type Plan = {
  month: string;
  owner: string;
  repName: string;
  version: number;
  status: keyof typeof states;
  feedback: string;
  days: TourDay[];
};

// Each plan edit and review requires the CSRF token issued with this login.
const headers = (csrf: string) => ({ "Content-Type": "application/json", "X-CSRF-TOKEN": csrf });

export const tours = {
  get: (month: string, signal: AbortSignal) => request<Plan>(`tours/${month}`, { signal }),
  pending: (signal: AbortSignal) => request<Plan[]>("tours/pending", { signal }),
  save: (csrf: string, plan: Plan, days: TourDay[], submit: boolean) =>
    request<Plan>(`tours/${plan.month}`, {
      method: "PUT", headers: headers(csrf),
      body: JSON.stringify({ version: plan.version, submit, days }),
    }),
  review: (csrf: string, plan: Plan, approve: boolean, feedback: string) =>
    request<void>(`tours/${plan.month}/review`, {
      method: "POST", headers: headers(csrf),
      body: JSON.stringify({ owner: plan.owner, version: plan.version, approve, feedback }),
    }),
};
