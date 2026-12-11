import { NextRequest, NextResponse } from "next/server";
import { proxyToApi, UUID_REGEX } from "@/lib/proxy";

/** Optional short text field of the declaration (trimmed, at most 120 characters), undefined when empty. */
function texte(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim().slice(0, 120);
  return t || undefined;
}

/**
 * Declares a payment made outside the app; it waits for the trésorier's validation. Without membreId the
 * caller declares their own (member's space); the bureau declares for a member. The proof is the method,
 * the reference and/or a description (the API requires at least one).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (
    !body ||
    !UUID_REGEX.test(body.tontineId ?? "") ||
    !UUID_REGEX.test(body.tourId ?? "") ||
    (body.membreId !== undefined && body.membreId !== null && !UUID_REGEX.test(String(body.membreId))) ||
    typeof body.montant !== "number" ||
    !Number.isFinite(body.montant) || body.montant <= 0 || body.montant > Number.MAX_SAFE_INTEGER
  ) {
    return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  }
  return proxyToApi(request, "/api/v1/versements/manuel", {
    method: "POST",
    body: {
      tontineId: body.tontineId,
      tourId: body.tourId,
      membreId: body.membreId ?? undefined,
      montant: body.montant,
      descriptionPreuve: String(body.descriptionPreuve ?? ""),
      moyen: texte(body.moyen),
      reference: texte(body.reference),
    },
  });
}
