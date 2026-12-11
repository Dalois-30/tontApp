import { NextRequest, NextResponse } from "next/server";
import { proxyToApi } from "@/lib/proxy";
import { requeteListe } from "@/lib/comptes";

/** The accounts of the platform (search, page): GET /api/v1/admin/utilisateurs. */
export async function GET(request: NextRequest) {
  return proxyToApi(request, `/api/v1/admin/utilisateurs?${requeteListe(request.nextUrl.searchParams)}`);
}

/**
 * Creates an account (no OTP, provisional password): only the expected fields reach the API. Without a password
 * the API generates one and returns it ({ id, motDePasse }).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.telephone !== "string" || typeof body.nom !== "string"
    || (body.motDePasse !== undefined && typeof body.motDePasse !== "string")
    || (body.role !== undefined && typeof body.role !== "string")) {
    return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  }
  return proxyToApi(request, "/api/v1/admin/utilisateurs", {
    method: "POST",
    body: { telephone: body.telephone, nom: body.nom, role: body.role, ...(body.motDePasse ? { motDePasse: body.motDePasse } : {}) },
  });
}
