export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

const configuredApiBase = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

// In production, browser requests must stay on the Vercel origin. The Next.js
// /api proxy forwards them to FastAPI and keeps Safari session cookies first-party.
export const API_BASE_URL = process.env.NODE_ENV === "production"
  ? ""
  : configuredApiBase.replace(/\/$/, "");

export function apiErrorMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return "";
      const error = item as { loc?: unknown[]; msg?: unknown; message?: unknown };
      const location = Array.isArray(error.loc) ? error.loc.slice(1).filter((part) => typeof part === "string").join(".") : "";
      const message = typeof error.msg === "string" ? error.msg : typeof error.message === "string" ? error.message : "Data tidak valid.";
      return location ? `${location}: ${message}` : message;
    }).filter(Boolean);
    return messages.join(" ") || fallback;
  }
  if (detail && typeof detail === "object") {
    const error = detail as { detail?: unknown; message?: unknown; msg?: unknown; error?: unknown };
    for (const candidate of [error.detail, error.message, error.msg, error.error]) {
      if (typeof candidate === "string" && candidate.trim()) return candidate;
    }
    try { return JSON.stringify(detail); } catch { return fallback; }
  }
  return fallback;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: { ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError("Backend AZIZ AI tidak dapat dijangkau. Pastikan FastAPI aktif dan NEXT_PUBLIC_API_URL sudah benar.", 0);
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(apiErrorMessage(data?.detail, `Permintaan gagal (${response.status}).`), response.status);
  return data as T;
}

export const apiUrl = (path: string) => `${API_BASE_URL}${path}`;

export async function downloadApiFile(path: string, payload: unknown): Promise<void> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiError("Backend AZIZ AI tidak dapat dijangkau. Pastikan FastAPI aktif dan NEXT_PUBLIC_API_URL sudah benar.", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(apiErrorMessage(data?.detail, `File gagal dibuat (${response.status}).`), response.status);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") || "";
  const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "aziz-ai-export";
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename;
  document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
}
