import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";
import { TRAFFIC_CHANNELS, TRAFFIC_DAYS, TRAFFIC_PERIODS } from "@/lib/dashboard-types";

export async function GET(request: Request) {
  if (!await getSession({ trackPresence: true })) return NextResponse.json({ error: "Masuk terlebih dahulu" }, { status: 401 });
  const query = new URL(request.url).searchParams;
  const period = TRAFFIC_PERIODS.find((days) => String(days) === query.get("days")) ?? TRAFFIC_DAYS;
  const channel = TRAFFIC_CHANNELS.find((platform) => platform === query.get("channel")) ?? "all";
  return NextResponse.json(await getDashboard(period, channel), { headers: { "Cache-Control": "private, no-store" } });
}
