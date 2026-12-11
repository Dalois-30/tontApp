import { NextRequest } from "next/server";
import { pagingQuery, proxyToApi } from "@/lib/proxy";

export async function GET(request: NextRequest) {
  return proxyToApi(request, `/api/v1/dashboard/admin/tontines?${pagingQuery(request)}`);
}
