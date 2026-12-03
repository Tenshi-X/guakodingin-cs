import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";

export async function GET() {
  if (!await getSession({ trackPresence: true })) return NextResponse.json({ error: "Masuk terlebih dahulu" }, { status: 401 });
  return NextResponse.json(await getDashboard(), { headers: { "Cache-Control": "private, no-store" } });
}
