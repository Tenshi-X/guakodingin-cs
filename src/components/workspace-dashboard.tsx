"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Activity, ArrowDownLeft, ArrowUpRight, Inbox, Instagram, MessageCircle, RefreshCw, Users } from "lucide-react";
import { DASHBOARD_TIME_ZONE, PRESENCE_MINUTES, TRAFFIC_CHANNELS, TRAFFIC_DAYS, TRAFFIC_PERIODS,
  type DashboardSnapshot, type QueueRow, type TrafficChannel, type TrafficPeriod, type TrafficTotals } from "@/lib/dashboard-types";
import { demoAgents, demoMessages } from "@/lib/demo";
import type { Agent, Conversation } from "@/lib/types";

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: DASHBOARD_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("id-ID", { timeZone: DASHBOARD_TIME_ZONE, day: "numeric", month: "short" });
const number = new Intl.NumberFormat("id-ID");
const channelLabel = { all: "Semua channel", whatsapp: "WhatsApp", instagram: "Instagram" };
const emptyTraffic: TrafficTotals = { incoming: 0, outgoing: 0, failed: 0 };
const queueFields = [
  { key: "open", label: "Aktif" }, { key: "pending", label: "Pending" }, { key: "closed", label: "Selesai" },
  { key: "unassigned", label: "Aktif belum diambil" }, { key: "unread", label: "Belum dibaca" },
] as const;

function demoDashboard(user: Agent, conversations: Conversation[], period: TrafficPeriod, channel: TrafficChannel): DashboardSnapshot {
  const now = Date.now();
  const traffic = Array.from({ length: period }, (_, index) => dayKey.format(now - (period - 1 - index) * 86400000))
    .flatMap((day) => TRAFFIC_CHANNELS.map((platform) => ({ day, platform, ...emptyTraffic })));
  const activeThreads = { whatsapp: new Set<string>(), instagram: new Set<string>() };
  const agents = demoAgents.map((agent) => ({ id: agent.id, name: agent.name, online: agent.id === user.id, replies: 0, assigned: 0 }));
  const queue = TRAFFIC_CHANNELS.map((platform) => ({ platform, open: 0, pending: 0, closed: 0, unread: 0, unassigned: 0 }));
  for (const conversation of conversations) {
    const { id, status, platform, assignedTo, unreadCount } = conversation;
    const current = queue.find((row) => row.platform === platform)!;
    current[status]++;
    if (!assignedTo && status === "open") current.unassigned++;
    if (unreadCount) current.unread++;
    const inScope = channel === "all" || channel === platform;
    const assignedAgent = agents.find((agent) => agent.id === assignedTo);
    if (inScope && assignedAgent && status !== "closed") assignedAgent.assigned++;

    for (const message of demoMessages[id] ?? []) {
      const row = traffic.find((item) => item.day === dayKey.format(new Date(message.createdAt)) && item.platform === platform);
      if (!row) continue;
      if (message.direction === "inbound") { row.incoming++; activeThreads[platform].add(id); }
      else if (["sent", "delivered", "read"].includes(message.status)) {
        row.outgoing++;
        activeThreads[platform].add(id);
        const sender = agents.find((agent) => agent.name === message.sentByName);
        if (inScope && sender) sender.replies++;
      } else if (message.status === "failed") row.failed++;
    }
  }
  const channels = TRAFFIC_CHANNELS.map((platform) => ({ platform, ...totals(traffic.filter((row) => row.platform === platform)), conversations: activeThreads[platform].size }));
  return { traffic, channels, queue, agents };
}

function totals(rows: TrafficTotals[]) {
  return rows.reduce((total, row) => ({ incoming: total.incoming + row.incoming, outgoing: total.outgoing + row.outgoing, failed: total.failed + row.failed }), emptyTraffic);
}

function formatDay(day: string) { return dayLabel.format(new Date(`${day}T00:00:00.000Z`)); }

function TrafficChart({ traffic, period }: { traffic: DashboardSnapshot["traffic"]; period: TrafficPeriod }) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const days = Array.from(new Set(traffic.map((row) => row.day)), (day) => ({ day, ...totals(traffic.filter((item) => item.day === day)) }));
  const selected = days.find(({ day }) => day === selectedDay);
  const max = Math.max(1, ...days.flatMap(({ incoming, outgoing }) => [incoming, outgoing]));
  return <section className="dashboard-panel dashboard-trend" aria-labelledby="traffic-title">
    <div className="dashboard-section-heading"><div><h2 id="traffic-title">Tren pesan harian</h2><p>{period} hari terakhir dalam WIB</p></div>
      <div className="dashboard-legend"><span><i />Masuk</span><span><i />Terkirim</span></div></div>
    {max === 1 && days.every(({ incoming, outgoing }) => incoming + outgoing === 0)
      ? <div className="dashboard-chart-empty"><Activity size={24} aria-hidden="true" /><p>Belum ada pesan masuk atau balasan terkirim.</p></div>
      : <>
        <p>{selected ? "Pilih lagi tanggal yang sama untuk menutup rincian." : "Pilih tanggal untuk melihat rincian."}</p>
        <div className="dashboard-chart-scroll"><div className="dashboard-chart" style={{ "--chart-days": days.length } as CSSProperties}>
          {days.map(({ day, incoming, outgoing, failed }) => {
            const isSelected = selected?.day === day;
            return <button key={day} type="button" aria-pressed={isSelected}
              aria-label={`${formatDay(day)}, ${incoming} masuk, ${outgoing} terkirim, ${failed} gagal`}
              onClick={() => setSelectedDay((current) => current === day ? null : day)}>
              <span aria-hidden="true" className="dashboard-bars"><i style={{ height: `${incoming / max * 100}%` }} /><i style={{ height: `${outgoing / max * 100}%` }} /></span>
              <time dateTime={day}>{formatDay(day)}</time>
            </button>;
          })}
        </div></div>
        <div aria-live="polite">
          {selected && <div className="dashboard-day-detail"><strong>{formatDay(selected.day)}</strong>
            <span>{number.format(selected.incoming)} masuk</span><span>{number.format(selected.outgoing)} terkirim</span><span>{number.format(selected.failed)} gagal</span>
          </div>}
        </div>
      </>}
  </section>;
}

type QuerySnapshot = { period: TrafficPeriod; channel: TrafficChannel; data: DashboardSnapshot };

export default function WorkspaceDashboard({ demo, user, conversations, sidebarButton }: {
  demo: boolean; user: Agent; conversations: Conversation[]; sidebarButton: ReactNode;
}) {
  const [period, setPeriod] = useState<TrafficPeriod>(TRAFFIC_DAYS);
  const [channel, setChannel] = useState<TrafficChannel>("all");
  const [snapshot, setSnapshot] = useState<QuerySnapshot | null>(null);
  const [updating, setUpdating] = useState(!demo);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const demoData = useMemo(() => demo ? demoDashboard(user, conversations, period, channel) : null, [demo, user, conversations, period, channel]);
  const data = demoData ?? (snapshot?.period === period && snapshot.channel === channel ? snapshot.data : null);

  const refresh = useCallback(async () => {
    if (demo) return;
    const request = ++latest.current;
    setUpdating(true);
    try {
      const response = await fetch(`/api/dashboard?days=${period}&channel=${channel}`, { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/login"); return; }
      if (!response.ok) throw new Error();
      const data = await response.json() as DashboardSnapshot;
      if (latest.current === request) { setSnapshot({ period, channel, data }); setError(""); }
    } catch {
      if (latest.current === request) setError("Gagal memuat dashboard. Coba muat ulang.");
    } finally {
      if (latest.current === request) setUpdating(false);
    }
  }, [demo, period, channel]);

  useEffect(() => {
    if (demo) return;
    const refreshVisible = () => { if (!document.hidden) void refresh(); };
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshVisible); };
  }, [demo, refresh]);

  const matchesChannel = (row: { platform: string }) => channel === "all" || row.platform === channel;
  const channels = data?.channels.filter(matchesChannel) ?? [];
  const all = totals(channels);
  const queue = data?.queue.filter(matchesChannel) ?? [];
  const online = data?.agents.filter((agent) => agent.online) ?? [];
  const chatCount = channels.reduce((sum, row) => sum + row.conversations, 0);
  const metrics = [
    { label: "Pesan masuk", value: all.incoming, icon: ArrowDownLeft }, { label: "Balasan terkirim", value: all.outgoing, icon: ArrowUpRight },
    { label: "Percakapan unik", value: chatCount, icon: MessageCircle }, { label: "CS online", value: online.length, icon: Users },
  ];

  return <main className="workspace-dashboard">
    <header className="dashboard-header"><div>{sidebarButton}<h1>Dashboard</h1></div>
      {!demo && <button type="button" className="dashboard-refresh" disabled={updating} onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" /> Muat ulang</button>}
    </header>
    <div className="dashboard-content">
      <div className="dashboard-filters">
        <div><label htmlFor="dashboard-period">Periode</label><select id="dashboard-period" value={period} onChange={(event) => { latest.current++; setError(""); setPeriod(Number(event.target.value) as TrafficPeriod); }}>
          {TRAFFIC_PERIODS.map((days) => <option value={days} key={days}>{days} hari terakhir</option>)}
        </select></div>
        <div><label htmlFor="dashboard-channel">Channel</label><select id="dashboard-channel" value={channel} onChange={(event) => { latest.current++; setError(""); setChannel(event.target.value as TrafficChannel); }}>
          {(["all", ...TRAFFIC_CHANNELS] as const).map((value) => <option value={value} key={value}>{channelLabel[value]}</option>)}
        </select></div>
      </div>
      {error && <p className="dashboard-feedback" role="alert">{error}</p>}
      {!data && !error && <p className="dashboard-feedback" role="status">Memuat dashboard…</p>}
      {data && <>
        <div className="dashboard-metrics" aria-label="Ringkasan dashboard">
          {metrics.map(({ label, value, icon: Icon }) => <div className="dashboard-metric" key={label}>
            <div><span>{label}</span><strong>{number.format(value)}</strong></div><Icon size={19} aria-hidden="true" />
          </div>)}
        </div>
        <div className="dashboard-grid">
          <TrafficChart traffic={data.traffic.filter(matchesChannel)} period={period} />
          <section className="dashboard-panel dashboard-queue" aria-labelledby="queue-title">
            <div className="dashboard-section-heading"><div><h2 id="queue-title">Kondisi inbox</h2><p>Status percakapan saat ini</p></div><Inbox size={19} aria-hidden="true" /></div>
            <dl>{queueFields.map(({ key, label }) => <div key={key} className={`queue-${key}`}><dt>{label}</dt><dd>{number.format(queue.reduce((sum, row: QueueRow) => sum + row[key], 0))}</dd></div>)}</dl>
          </section>
          <section className="dashboard-panel dashboard-team" aria-labelledby="agents-title">
            <h2 id="agents-title">Aktivitas tim CS</h2><p>Online jika aktif dalam {PRESENCE_MINUTES} menit terakhir. Balasan dihitung sesuai periode.</p>
            <table aria-labelledby="agents-title"><thead><tr><th scope="col">Nama</th><th scope="col">Ditangani kini</th><th scope="col">Balasan terkirim</th></tr></thead>
              <tbody>{data.agents.map((agent) => <tr key={agent.id}><th scope="row"><span>{agent.name}</span>
                <span className={`dashboard-agent-status ${agent.online ? "online" : ""}`}>{agent.online ? "Online" : "Offline"}</span></th>
                <td>{number.format(agent.assigned)}</td><td>{number.format(agent.replies)}</td></tr>)}</tbody>
            </table>
          </section>
          <section className="dashboard-panel dashboard-channels" aria-labelledby="channels-title">
            <h2 id="channels-title">Rincian channel</h2><p>Termasuk balasan gagal pada periode ini</p>
            {channels.map((row) => {
              const Icon = row.platform === "whatsapp" ? MessageCircle : Instagram;
              return <div className="dashboard-channel" key={row.platform}><h3><Icon size={16} aria-hidden="true" />{channelLabel[row.platform]}</h3>
                <dl><div><dt>Masuk</dt><dd>{number.format(row.incoming)}</dd></div><div><dt>Terkirim</dt><dd>{number.format(row.outgoing)}</dd></div><div><dt>Gagal</dt><dd>{number.format(row.failed)}</dd></div></dl>
              </div>;
            })}
          </section>
        </div>
      </>}
    </div>
  </main>;
}
