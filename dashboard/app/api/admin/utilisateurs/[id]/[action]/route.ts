import { NextRequest, NextResponse } from "next/server";
import { proxyToApi, UUID_REGEX } from "@/lib/proxy";
import { actionAutorisee } from "@/lib/comptes";

type Ctx = { params: Promise<{ id: string; action: string }> };

/**
 * One action on an account: POST reinitialiser-mot-de-passe {motDePasse?}, PUT actif {actif}, PUT role
 * {nouveauRole}. The id must be a UUID and the action known for the method; only its fields reach the API.
 */
async function forward(request: NextRequest, { params }: Ctx, method: "POST" | "PUT") {
  const { id, action } = await params;
  if (!UUID_REGEX.test(id) || !actionAutorisee(action, method)) {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const body = (await request.json().catch(() => ({}))) ?? {};
  let corps: Record<string, unknown>;
  if (action === "reinitialiser-mot-de-passe") {
    if (body.motDePasse !== undefined && typeof body.motDePasse !== "string") {
      return NextResponse.json({ error: "Données invalides" }, { status: 400 });
    }
    corps = body.motDePasse ? { motDePasse: body.motDePasse } : {};
  } else if (action === "actif") {
    if (typeof body.actif !== "boolean") return NextResponse.json({ error: "Données invalides" }, { status: 400 });
    corps = { actif: body.actif };
  } else {
    if (typeof body.nouveauRole !== "string") return NextResponse.json({ error: "Données invalides" }, { status: 400 });
    corps = { nouveauRole: body.nouveauRole };
  }
  return proxyToApi(request, `/api/v1/admin/utilisateurs/${id}/${action}`, { method, body: corps });
}

export const POST = (r: NextRequest, c: Ctx) => forward(r, c, "POST");
export const PUT = (r: NextRequest, c: Ctx) => forward(r, c, "PUT");
