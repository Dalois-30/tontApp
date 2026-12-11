import { redirect } from "next/navigation";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

/** Non-2xx answer of the API, with its HTTP status (0 when the API could not be reached). */
export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

interface FetchOptions extends RequestInit {
  token?: string;
}

/**
 * Server-side fetch helper that forwards JWT token to the ASP.NET API.
 * Always uses absolute URLs for SSR compatibility.
 */
export async function apiFetch<T>(
  path: string,
  options: FetchOptions = {}
): Promise<T> {
  const { token, ...fetchOptions } = options;
  const url = `${API_BASE_URL}${path}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers as Record<string, string>),
  };

  let response: Response;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers,
      cache: "no-store", // SSR — always fresh data
    });
  } catch (e) {
    throw new ApiError(0, `API unreachable: ${(e as Error).message}`);
  }

  if (!response.ok) {
    const error = await response.text().catch(() => "Unknown error");
    throw new ApiError(response.status, `API ${response.status}: ${error}`);
  }

  // 204 No Content (or any empty body): nothing to parse.
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Get the JWT token from cookies in server components.
 */
export function getTokenFromCookies(
  cookieHeader: string | null
): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(/accessToken=([^;]+)/);
  return match ? match[1] : null;
}

/**
 * For the server pages: when the API answered 401 (session ended: password changed or reset elsewhere, account
 * deactivated, token expired), sends the user to the login page, back to <c>retour</c> afterwards. Call it
 * first in the catch of an apiFetch; other errors return so the page shows its own notice.
 */
export function reconnexionSi401(e: unknown, retour: string): void {
  if (e instanceof ApiError && e.status === 401) redirect(`/login?callbackUrl=${encodeURIComponent(retour)}`);
}
