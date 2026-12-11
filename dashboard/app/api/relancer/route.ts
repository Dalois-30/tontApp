import { NextRequest, NextResponse } from "next/server";
// UUID validation of the inputs prevents SSRF.
import { proxyToApi, UUID_REGEX } from "@/lib/proxy";

export async function POST(request: NextRequest) {
  if (!request.cookies.get("accessToken")?.value) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);

  // Validate IDs are proper UUIDs to prevent path traversal / SSRF
  if (!body || typeof body.tontineId !== "string" || !UUID_REGEX.test(body.tontineId)
    || typeof body.membreId !== "string" || !UUID_REGEX.test(body.membreId)) {
    return NextResponse.json({ error: "Identifiants invalides" }, { status: 400 });
  }

  const res = await proxyToApi(request, `/api/v1/tontines/${body.tontineId}/members/${body.membreId}/relancer`, { method: "POST" });
  // Success keeps its answer: { success: true }.
  return res.ok ? NextResponse.json({ success: true }) : res;
}
