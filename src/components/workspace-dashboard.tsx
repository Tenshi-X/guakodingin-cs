"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { DASHBOARD_TIME_ZONE, PRESENCE_MINUTES, TRAFFIC_CHANNELS, TRAFFIC_DAYS, type DashboardSnapshot, type TrafficRow } from "@/lib/dashboard-types";
import { demoConversations, demoMessages } from "@/lib/demo";
import type { Agent } from "@/lib/types";

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: DASHBOARD_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("id-ID", { timeZone: DASHBOARD_TIME_ZONE, day: "numeric", month: "short" });
const number = new Intl.NumberFormat("id-ID");
const channelLabel = { whatsapp: "WhatsApp", instagram: "Instagram" };

function demoDashboard(user: Agent): DashboardSnapshot {
  const now = Date.now();
  const traffic = Array.from({ length: TRAFFIC_DAYS }, (_, index) => dayKey.format(now - (TRAFFIC_DAYS - 1 - index) * 86400000))
    .flatMap((day) => TRAFFIC_CHANNELS.map((platform) => ({ day, platform, incoming: 0, outgoing: 0 })));
  for (const conversation of demoConversations) {
    for (const message of demoMessages[conversation.id] ?? []) {
      const date = dayKey.format(new Date(message.createdAt));
      const row = traffic.find(({ day, platform }) => day === date && platform === conversation.platform);
      if (row && message.direction === "inbound") row.incoming++;
      if (row && message.direction === "outbound" && ["sent", "delivered", "read"].includes(message.status)) row.outgoing++;
    }
  }
  return { online: [{ id: user.id, name: user.name }], traffic };
}

function totals(rows: TrafficRow[]) {
  return rows.reduce(({ incoming, outgoing }, row) => ({ incoming: incoming + row.incoming, outgoing: outgoing + row.outgoing }), { incoming: 0, outgoing: 0 });
}

function formatDay(day: string) { return dayLabel.format(new Date(`${day}T00:00:00.000Z`)); }

export default function WorkspaceDashboard({ demo, user, sidebarButton }: { demo: boolean; user: Agent; sidebarButton: ReactNode }) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(() => demo ? demoDashboard(user) : null);
  const [updating, setUpdating] = useState(!demo);
  const [error, setError] = useState("");
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    if (demo) { setSnapshot(demoDashboard(user)); return; }
    const request = ++latest.current;
    setUpdating(true);
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/login"); return; }
      if (!response.ok) throw new Error("Gagal memuat dashboard.");
      const data = await response.json() as DashboardSnapshot;
      if (latest.current === request) { setSnapshot(data); setError(""); }
    } catch {
      if (latest.current === request) setError("Gagal memuat dashboard. Coba muat ulang.");
    } finally {
      if (latest.current === request) setUpdating(false);
    }
  }, [demo, user]);

  useEffect(() => {
    if (demo) return;
    const refreshVisible = () => { if (!document.hidden) void refresh(); };
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [demo, refresh]);

  const traffic = snapshot?.traffic ?? [];
  const all = totals(traffic);
  const days = Array.from(new Set(traffic.map((item) => item.day)), (day) => ({ day, ...totals(traffic.filter((item) => item.day === day)) }));
  const max = Math.max(1, ...days.flatMap(({ incoming, outgoing }) => [incoming, outgoing]));

  return <main className="workspace-dashboard">
    <header className="dashboard-header">
      <div>{sidebarButton}<h1>Dashboard</h1></div>
      {!demo && <button type="button" className="dashboard-refresh" disabled={updating} onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" /> Muat ulang</button>}
    </header>
    <div className="dashboard-content">
      {error && <p className="dashboard-feedback" role="alert">{error}</p>}
      {!snapshot && updating && !error && <p className="dashboard-feedback" role="status">Memuat dashboard…</p>}
      {snapshot && <div className="dashboard-grid">
        <section className="dashboard-panel dashboard-presence" aria-labelledby="presence-title">
          <h2 id="presence-title">CS online <span>{number.format(snapshot.online.length)}</span></h2>
          <p>Aktif dalam {PRESENCE_MINUTES} menit terakhir</p>
          {snapshot.online.length > 0 ? <ul>{snapshot.online.map(({ id, name }) => <li key={id}><span aria-hidden="true" />{name}</li>)}</ul> : <p>Belum ada CS yang aktif.</p>}
        </section>
        <section className="dashboard-panel dashboard-traffic" aria-labelledby="traffic-title">
          <h2 id="traffic-title">Trafik chat</h2>
          <p>{TRAFFIC_DAYS} hari terakhir · WIB</p>
          <div className="dashboard-totals">
            <div><span>Pesan masuk</span><strong>{number.format(all.incoming)}</strong></div>
            <div><span>Balasan terkirim</span><strong>{number.format(all.outgoing)}</strong></div>
          </div>
          {all.incoming + all.outgoing === 0 ? <p className="dashboard-feedback">Belum ada aktivitas chat pada periode ini.</p> : <>
            <div className="dashboard-legend"><span><i aria-hidden="true" /> Masuk</span><span><i aria-hidden="true" /> Terkirim</span></div>
            <ul className="dashboard-days" aria-label="Jumlah pesan per hari">
              {days.map(({ day, incoming, outgoing }) => <li key={day}>
                <time dateTime={day}>{formatDay(day)}</time>
                <div className="dashboard-day-series">
                  <div className="dashboard-series incoming"><span aria-hidden="true"><i style={{ width: `${100 * incoming / max}%` }} /></span><span>{number.format(incoming)}<span className="dashboard-screen-reader"> pesan masuk</span></span></div>
                  <div className="dashboard-series outgoing"><span aria-hidden="true"><i style={{ width: `${100 * outgoing / max}%` }} /></span><span>{number.format(outgoing)}<span className="dashboard-screen-reader"> balasan terkirim</span></span></div>
                </div>
              </li>)}
            </ul>
          </>}
        </section>
        <section className="dashboard-panel dashboard-channels" aria-labelledby="channels-title">
          <h2 id="channels-title">Per channel</h2>
          <table aria-labelledby="channels-title"><thead><tr><th scope="col">Channel</th><th scope="col">Masuk</th><th scope="col">Terkirim</th></tr></thead>
            <tbody>{TRAFFIC_CHANNELS.map((platform) => {
              const channel = totals(traffic.filter((row) => row.platform === platform));
              return <tr key={platform}><th scope="row">{channelLabel[platform]}</th><td>{number.format(channel.incoming)}</td><td>{number.format(channel.outgoing)}</td></tr>;
            })}</tbody>
          </table>
        </section>
      </div>}
    </div>
  </main>;
}
