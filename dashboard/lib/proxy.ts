import { NextRequest, NextResponse } from "next/server";
import { UUID_REGEX } from "./tontine";
import { effacerSession } from "./sessionCookies";

export { UUID_REGEX } from "./tontine";

/** API error code (401) of a session ended by a password change or reset, or a deactivation. */
export const CODE_SESSION_EXPIREE = "SESSION_EXPIREE";

const API_BASE_URL = process.env.API_URL ?? "http://localhost:8080";

/**
 * Forwards a request to the ASP.NET API with the JWT from the httpOnly cookie,
 * and relays status + JSON body back to the browser.
 */
export async function proxyToApi(
  request: NextRequest,
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<NextResponse> {
  const token = request.cookies.get("accessToken")?.value;
  if (!token) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  try {
    const apiRes = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
    // 204 and the like carry no body (a Response with one cannot be built).
    if (apiRes.status === 204 || apiRes.status === 205 || apiRes.status === 304) {
      return new NextResponse(null, { status: apiRes.status });
    }
    const text = await apiRes.text();
    const data = text ? JSON.parse(text) : {};
    const reponse = NextResponse.json(data, { status: apiRes.status });
    // The API ended this session (password changed or reset elsewhere, account deactivated): the cookies go,
    // so that the next page asks to log in again.
    return apiRes.status === 401 && data?.code === CODE_SESSION_EXPIREE ? effacerSession(reponse) : reponse;
  } catch {
    return NextResponse.json({ error: "Erreur de connexion au serveur" }, { status: 502 });
  }
}

/** Whole number ≥ 1 read from a query value (decimals floored); the default when absent, not finite or < 1. */
function entierPositif(valeur: string | null, defaut: number): number {
  const n = Math.floor(Number(valeur));
  return valeur !== null && Number.isFinite(n) && n >= 1 ? n : defaut;
}

/** Builds a query string with only page/pageSize/tontineId, validated. */
export function pagingQuery(request: NextRequest): string {
  const sp = request.nextUrl.searchParams;
  const page = entierPositif(sp.get("page"), 1);
  const pageSize = Math.min(100, entierPositif(sp.get("pageSize"), 20));
  const tontineId = sp.get("tontineId");
  const t = tontineId && UUID_REGEX.test(tontineId) ? `&tontineId=${tontineId}` : "";
  return `page=${page}&pageSize=${pageSize}${t}`;
}

/** Path segment of a group proxy: a UUID or a known action word, nothing else reaches the API. */
export const SEGMENT_GROUPE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z-]{3,20})$/i;

/** Whether the segments of a group proxy path are acceptable (at most 5, each a UUID or an action word). */
export function cheminGroupeValide(path: string[]): boolean {
  return path.length <= 5 && path.every((s) => SEGMENT_GROUPE.test(s));
}

/**
 * POSTs a member may send through /api/membre/tontines: [id, "votes", "responsable"], [id, "votes", voteId]
 * and [id, "seances"]. Anything else (activate, close, remind…) belongs to the bureau's space.
 */
export function postMembreTontineAutorise(path: string[]): boolean {
  const [id, action, cible, ...reste] = path;
  if (!id || !UUID_REGEX.test(id) || reste.length > 0) return false;
  if (action === "seances") return cible === undefined;
  if (action === "votes") return cible === "responsable" || (!!cible && UUID_REGEX.test(cible));
  return false;
}

/** Highest page number forwarded (a larger one is clamped): keeps the API's offset arithmetic sane. */
export const PAGE_MAX = 10000;

/** page (whole number 1..PAGE_MAX, clamped) and pageSize (1..100, default 20) of a paged list. */
export function requetePage(sp: URLSearchParams, tailleParDefaut = 20): string {
  const page = Math.min(PAGE_MAX, entierPositif(sp.get("page"), 1));
  const taille = Math.min(100, entierPositif(sp.get("pageSize"), tailleParDefaut));
  return `page=${page}&pageSize=${taille}`;
}

/**
 * Query of a group's history (GET …/chronologie): categorie (a word), participantId (UUID) and q (free text,
 * trimmed, at most 100 characters, encoded). Anything else is dropped. Empty string when no filter.
 */
export function requeteChronologie(sp: URLSearchParams): string {
  const parts: string[] = [];
  const categorie = sp.get("categorie");
  if (categorie && /^[a-z]{3,20}$/.test(categorie)) parts.push(`categorie=${categorie}`);
  const participantId = sp.get("participantId");
  if (participantId && UUID_REGEX.test(participantId)) parts.push(`participantId=${participantId}`);
  const q = (sp.get("q") ?? "").trim().slice(0, 100);
  if (q) parts.push(`q=${encodeURIComponent(q)}`);
  return parts.length ? `?${parts.join("&")}` : "";
}
