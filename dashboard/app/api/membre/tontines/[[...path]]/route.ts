import { NextRequest, NextResponse } from "next/server";
import { cheminGroupeValide, postMembreTontineAutorise, proxyToApi, requeteChronologie, requetePage } from "@/lib/proxy";

/**
 * The member's view of their tontines: forwards /api/membre/tontines/... to /api/v1/tontines/... (GET, or POST
 * with its JSON body: votes and séance reports only; every bureau action stays in the bureau's proxies). Each
 * path segment must be a UUID or a known action word; only the history's filters and the paging of the
 * payments pass as query. The API decides who may read or do what.
 */
async function forward(request: NextRequest, params: Promise<{ path?: string[] }>, method: "GET" | "POST") {
  const { path = [] } = await params;
  if (path.length === 0 || !cheminGroupeValide(path) || (method === "POST" && !postMembreTontineAutorise(path))) {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const sp = request.nextUrl.searchParams;
  let query = "";
  if (method === "GET" && path.at(-1) === "chronologie") query = requeteChronologie(sp);
  else if (method === "GET" && path.at(-1) === "versements") query = `?${requetePage(sp)}`;
  const body = method === "GET" ? undefined : await request.json().catch(() => ({}));
  return proxyToApi(request, `/api/v1/tontines/${path.join("/")}${query}`, { method, body });
}

type Ctx = { params: Promise<{ path?: string[] }> };
export const GET = (r: NextRequest, c: Ctx) => forward(r, c.params, "GET");
export const POST = (r: NextRequest, c: Ctx) => forward(r, c.params, "POST");
