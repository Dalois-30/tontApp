import { NextRequest, NextResponse } from "next/server";
import { cheminGroupeValide, proxyToApi, requeteChronologie } from "@/lib/proxy";

// Forwards /api/projets/... to /api/v1/projets/... (same method and JSON body).
// Each path segment must be a UUID or a known action word: nothing else reaches the API.
async function forward(request: NextRequest, params: Promise<{ path?: string[] }>, method: string) {
  const { path = [] } = await params;
  if (!cheminGroupeValide(path)) {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const sp = request.nextUrl.searchParams;
  let query = "";
  if (method === "GET" && path.at(-1) === "chronologie") {
    query = requeteChronologie(sp);
  } else {
    const qs = sp.get("expirationJours");
    query = qs && /^\d{1,2}$/.test(qs) ? `?expirationJours=${qs}` : "";
  }
  const body = method === "GET" ? undefined : await request.json().catch(() => ({}));
  return proxyToApi(request, `/api/v1/projets${path.length ? "/" + path.join("/") : ""}${query}`, { method, body });
}

type Ctx = { params: Promise<{ path?: string[] }> };
export const GET = (r: NextRequest, c: Ctx) => forward(r, c.params, "GET");
export const POST = (r: NextRequest, c: Ctx) => forward(r, c.params, "POST");
export const PUT = (r: NextRequest, c: Ctx) => forward(r, c.params, "PUT");
