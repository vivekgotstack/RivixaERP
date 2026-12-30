// Describe the shared API data and send all browser requests through the Next.js proxy.
export type Profile = { administrator: boolean; mustChangePassword: boolean; username: string; division: string; designation: string; managerName: string | null; displayName: string; territory: string; hasManager: boolean; managesTeam: boolean };
export type Session = { csrf: string; today: string; user: Profile | null; demo: boolean };
export type Customer = { listed: boolean; segment: string; id: number; name: string; kind: "DOCTOR" | "CHEMIST"; locality: string };
export type Visit = { customerId: number; visitTime: string; notes: string; followUpOn?: string | null };
export type Report = { workType: "FIELD" | "OFFICE"; day: string; version: number; submittedAt: string | null; visits: Visit[] };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  // Respect both the network timeout and the component cancelling a stale request.
  const timeout = AbortSignal.timeout(15000);
  const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetch(`/api/${path}`, { cache: "no-store", ...options, signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    let message = "Unable to reach the field service. Try again.";
    if (response.status === 400 || response.status === 409 || response.status === 503) {
      message = body?.detail || "Check the details and try again.";
    }
    if (response.status === 413) message = "Choose a file up to 1 MB.";
    if (response.status === 403) message = "Access denied. Reload to check your account permissions.";
    if (response.status === 401) {
      message = path === "login" && response.status === 401
        ? "Check your employee ID and password."
        : "Session expired. Reload to sign in.";
    }
    throw new ApiError(response.status, message);
  }
  return response.status === 204 ? undefined as T : response.json();
}

// Spring form login accepts URL-encoded fields. Other forms send JSON through send().
const post = (path: string, csrf: string, body?: URLSearchParams) =>
  request<void>(path, { method: "POST", headers: { "X-CSRF-TOKEN": csrf }, body });

export const api = {
  session: (signal?: AbortSignal) => request<Session>("session", { signal }),
  login: (csrf: string, username: string, password: string) =>
    post("login", csrf, new URLSearchParams({ username, password })),
  logout: (csrf: string) => post("logout", csrf),
  customers: (signal: AbortSignal) => request<Customer[]>("customers", { signal }),
  reports: (date: string, signal: AbortSignal) =>
    request<Report[]>(`reports?ending=${date}`, { signal }),
  save: (csrf: string, report: Report, submit: boolean) =>
    request<Report>(`reports/${report.day}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": csrf },
      body: JSON.stringify({ version: report.version, workType: report.workType, submit, visits: report.visits }),
    }),
};

export function failureMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Connection lost. Check your network and try again.";
}

export function send<T = void>(path: string, csrf: string, body?: unknown, method = "POST") {
  const headers = new Headers({ "X-CSRF-TOKEN": csrf });
  // Let the browser supply the multipart boundary for image uploads.
  const upload = body instanceof FormData;
  if (!upload && body !== undefined) headers.set("Content-Type", "application/json");
  return request<T>(path, { method, headers, body: upload ? body : JSON.stringify(body) });
}
