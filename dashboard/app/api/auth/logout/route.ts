import { NextResponse } from "next/server";
import { effacerSession } from "@/lib/sessionCookies";

export async function POST() {
  return effacerSession(NextResponse.json({ success: true }));
}
