"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowLeft, ArrowRight, Check, CheckCheck,
  Clock3, Instagram, LayoutDashboard, LogOut, Menu, MessageCircle, MessageCircleMore,
  Download, PanelRightClose, PanelRightOpen, Paperclip, Search, Send, ShieldCheck,
  Sparkles, StickyNote, UserRound, X,
} from "lucide-react";
import { REPLY_RELEASE_SECONDS, type Agent, type Conversation, type ConversationStatus, type InboxMessage } from "@/lib/types";
import { chatAttachmentNotice, chatUploadAccept, chatUploadFormat, isPreviewImage, MAX_CHAT_FILE_BYTES } from "@/lib/chat-attachment-types";
import { demoAgents, demoConversations, demoMessages } from "@/lib/demo";
import TeamNotes from "./team-notes";
import WorkspaceDashboard from "./workspace-dashboard";

type Filter = "all" | "mine" | ConversationStatus;
type View = "inbox" | "notes" | "dashboard";
type Props = { currentUser: Agent; demo: boolean; loginAvailable?: boolean };
const inboxFilters = [
  { key: "all", label: "Semua percakapan", icon: MessageCircle },
  { key: "open", label: "Aktif", icon: MessageCircleMore },
  { key: "pending", label: "Pending", icon: Clock3 },
  { key: "closed", label: "Selesai", icon: Archive },
  { key: "mine", label: "Ditugaskan ke saya", icon: UserRound },
] as const;
const quickReplies = [
  { label: "Salam", body: "Halo Kak! Terima kasih sudah menghubungi kami. Ada yang bisa kami bantu?" },
  { label: "Portofolio", body: "Tentu, Kak. Kami bisa kirimkan contoh proyek yang relevan dengan kebutuhan Kakak. Boleh cerita bisnisnya bergerak di bidang apa?" },
  { label: "Penawaran", body: "Siap, Kak. Agar penawarannya sesuai kebutuhan, boleh jelaskan fitur utama dan target waktu yang diinginkan?" },
];

function initials(name: string) { return name.replace(/^@/, "").split(/[\s._-]+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?"; }
function contactLabel(contact: Conversation) { return contact.platform === "instagram" && contact.username ? `@${contact.username}` : contact.contactName; }
function timeLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}
function dateLabel(value: string) { return new Date(value).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }
function statusLabel(status: ConversationStatus) { return status === "open" ? "Aktif" : status === "pending" ? "Pending" : "Selesai"; }
function matchesFilter(item: Conversation, filter: Filter, userId: string) {
  if (filter === "all") return true;
  if (filter === "mine") return item.assignedTo === userId;
  return filter === item.status;
}

function MessageAttachments({ message, platform }: { message: InboxMessage; platform: Conversation["platform"] }) {
  if (!message.attachments?.length) return null;
  const available = message.attachments.filter((file) => file.state === "available");
  return <div className="chat-files">
    {available.map((file) => {
      const url = `/api/chat-attachments/${file.id}`;
      return <a key={file.id} className="chat-file" href={url} download>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {isPreviewImage(file.type) && <img src={`${url}?preview=1`} alt="" loading="lazy" width={240} height={180} />}
        <span><Download size={14} aria-hidden="true" />{file.name}</span>
      </a>;
    })}
    {available.length !== message.attachments.length && <p className="chat-file-unavailable">{chatAttachmentNotice(platform)}</p>}
  </div>;
}

export default function InboxApp({ currentUser, demo, loginAvailable = true }: Props) {
  const [conversations, setConversations] = useState<Conversation[]>(demo ? demoConversations : []);
  const [agents, setAgents] = useState<Agent[]>(demo ? demoAgents : []);
  const [selectedId, setSelectedId] = useState<string | null>(demo ? "demo-1" : null);
  const [messages, setMessages] = useState<InboxMessage[]>(demo ? demoMessages["demo-1"] : []);
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>("inbox");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [notesEditing, setNotesEditing] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileThread, setMobileThread] = useState(false);
  const [pendingAction, setPendingAction] = useState<"update" | "send" | null>(null);
  const [loading, setLoading] = useState(!demo);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const messageScrollRef = useRef<HTMLDivElement>(null);
  const inboxRequest = useRef(0);
  const sidebarClose = useRef<HTMLButtonElement>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const quickTrigger = useRef<HTMLButtonElement>(null);
  const quickMenu = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const activeThreadRequest = useRef(0);
  const activeThreadId = useRef<string | null>(null);

  const selected = conversations.find((item) => item.id === selectedId) || null;
  const busy = pendingAction !== null;
  const ownedByOther = !!selected?.assignedTo && selected.assignedTo !== currentUser.id;
  const waExpired = selected?.platform === "whatsapp" && (!selected.lastInboundAt || Date.now() - new Date(selected.lastInboundAt).getTime() >= 24 * 60 * 60 * 1000);
  const canReply = selected?.assignedTo === currentUser.id && !waExpired && !busy;
  const separateCaption = draftFile && selected && (selected.platform === "instagram" || chatUploadFormat(selected.platform, draftFile)?.kind === "audio");
  const filterTitle = inboxFilters.find((item) => item.key === filter)?.label ?? "Inbox";
  const count = (key: Filter) => conversations.filter((item) => matchesFilter(item, key, currentUser.id)).length;

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 3600); };

  const refreshInbox = useCallback(async () => {
    if (demo) return;
    const requestId = ++inboxRequest.current;
    try {
      const response = await fetch("/api/inbox", { cache: "no-store" });
      if (response.status === 401) { window.location.href = "/login"; return; }
      if (!response.ok) throw new Error("Gagal memuat inbox");
      const data = await response.json() as { conversations: Conversation[]; agents: Agent[] };
      if (requestId !== inboxRequest.current) return;
      setConversations(data.conversations); setAgents(data.agents); setError("");
    } catch (err) { if (requestId === inboxRequest.current) setError(err instanceof Error ? err.message : "Gagal memuat inbox"); }
    finally { if (requestId === inboxRequest.current) setLoading(false); }
  }, [demo]);

  const refreshThread = useCallback(async (id: string) => {
    if (demo || activeThreadId.current !== id) return;
    const requestId = ++activeThreadRequest.current;
    try {
      const response = await fetch(`/api/conversations/${id}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json() as { messages: InboxMessage[] };
      if (requestId === activeThreadRequest.current) setMessages(data.messages);
    } catch { /* The next poll will retry. */ }
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    const refreshVisible = () => { if (!document.hidden) void refreshInbox(); };
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 5000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshVisible); };
  }, [demo, refreshInbox]);

  useEffect(() => {
    const deadlines = conversations.flatMap((item) => item.replyReleaseAt ? [Date.parse(item.replyReleaseAt)] : []);
    const now = Date.now();
    const next = Math.min(...(demo ? deadlines : deadlines.filter((deadline) => deadline > now)));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => {
      if (!demo) { void refreshInbox(); return; }
      setConversations((current) => current.map((item) => item.replyReleaseAt && Date.parse(item.replyReleaseAt) <= Date.now()
        ? { ...item, status: "pending", assignedTo: null, assignedName: null, replyReleaseAt: null }
        : item));
    }, Math.max(0, next - now));
    return () => window.clearTimeout(timer);
  }, [conversations, demo, refreshInbox]);

  useEffect(() => {
    if (!selectedId || demo || view !== "inbox") return;
    void refreshThread(selectedId);
    const timer = window.setInterval(() => void refreshThread(selectedId), 5000);
    return () => window.clearInterval(timer);
  }, [selectedId, demo, refreshThread, view]);

  useEffect(() => {
    if (!sidebarOpen) return;
    sidebarClose.current?.focus();
    const narrow = window.matchMedia("(max-width: 960px)");
    const reset = () => { if (!narrow.matches) setSidebarOpen(false); };
    narrow.addEventListener("change", reset);
    return () => narrow.removeEventListener("change", reset);
  }, [sidebarOpen]);

  useEffect(() => {
    if (!quickOpen && !mobileDetailsOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (quickOpen && event.target instanceof Node && !quickMenu.current?.contains(event.target) && !quickTrigger.current?.contains(event.target)) setQuickOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (mobileDetailsOpen) { setMobileDetailsOpen(false); detailsTrigger.current?.focus(); }
      else if (quickOpen) { setQuickOpen(false); quickTrigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [quickOpen, mobileDetailsOpen]);

  useEffect(() => { setNotesDraft(selected?.notes || ""); setNotesEditing(false); }, [selectedId, selected?.notes]);
  useEffect(() => { messageScrollRef.current?.scrollTo({ top: messageScrollRef.current.scrollHeight }); }, [selectedId, messages]);

  async function selectThread(id: string) {
    activeThreadId.current = id;
    if (id !== selectedId) { activeThreadRequest.current++; setMessages([]); }
    setSelectedId(id); setMobileThread(true); setMobileDetailsOpen(false); setQuickOpen(false); setDraft("");
    setDraftFile(null);
    if (demo) {
      setMessages(demoMessages[id] || []);
      setConversations((previous) => previous.map((item) => item.id === id ? { ...item, unreadCount: 0 } : item));
    } else {
      const item = conversations.find((entry) => entry.id === id);
      if (item?.unreadCount) {
        await fetch(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read" }) });
        void refreshInbox();
      }
    }
  }

  async function changeConversation(action: "claim" | "assign" | "status" | "notes", value?: string | null) {
    if (!selected) return;
    setPendingAction("update");
    try {
      if (demo) {
        const updated = { ...selected };
        if (action === "claim" && !updated.assignedTo) {
          updated.assignedTo = currentUser.id; updated.assignedName = currentUser.name;
          if (updated.status === "pending") updated.status = "open";
        }
        if (action === "assign") { updated.assignedTo = value || null; updated.assignedName = agents.find((agent) => agent.id === value)?.name || null; updated.replyReleaseAt = null; }
        if (action === "status" && value !== updated.status) { updated.status = value as ConversationStatus; updated.replyReleaseAt = null; }
        if (action === "notes") updated.notes = value || "";
        setConversations((previous) => previous.map((item) => item.id === selected.id ? updated : item));
      } else {
        const payload = action === "assign" ? { action, agentId: value } : action === "status" ? { action, status: value } : action === "notes" ? { action, notes: value } : { action };
        const response = await fetch(`/api/conversations/${selected.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Gagal memperbarui percakapan");
        await refreshInbox();
      }
      if (action === "notes") setNotesEditing(false);
      notify(action === "claim" ? "Percakapan berhasil diambil" : action === "notes" ? "Catatan tersimpan" : "Percakapan diperbarui");
    } catch (err) { notify(err instanceof Error ? err.message : "Terjadi kesalahan"); void refreshInbox(); }
    finally { setPendingAction(null); }
  }

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || (!draft.trim() && !draftFile) || !canReply) return;
    const body = separateCaption ? "" : draft.trim();
    setPendingAction("send");
    try {
      if (demo) {
        const message: InboxMessage = { id: `demo-${Date.now()}`, conversationId: selected.id, direction: "outbound", kind: "text", body, status: "sent", sentByName: currentUser.name, createdAt: new Date().toISOString() };
        setMessages((previous) => [...previous, message]);
        demoMessages[selected.id] = [...(demoMessages[selected.id] || []), message];
        const replyReleaseAt = new Date(Date.now() + REPLY_RELEASE_SECONDS * 1000).toISOString();
        setConversations((previous) => previous.map((item) => item.id === selected.id ? { ...item, status: "open", replyReleaseAt, lastMessageAt: message.createdAt, lastMessagePreview: body } : item));
      } else {
        const form = draftFile ? new FormData() : null;
        if (form && draftFile) { form.set("body", body); form.set("file", draftFile); }
        const response = await fetch(`/api/conversations/${selected.id}/send`, form
          ? { method: "POST", body: form }
          : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || "Gagal mengirim pesan");
        await Promise.all([refreshThread(selected.id), refreshInbox()]);
      }
      if (demo || activeThreadId.current === selected.id) {
        if (!separateCaption) setDraft("");
        setDraftFile(null);
        setQuickOpen(false);
      }
      notify(demo ? "Pesan terkirim dalam mode demo" : "Pesan terkirim");
    } catch (err) { notify(err instanceof Error ? err.message : "Gagal mengirim pesan"); void refreshInbox(); }
    finally { setPendingAction(null); }
  }

  function chooseChatFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !selected || !canReply) return;
    if (!file.size || file.size > MAX_CHAT_FILE_BYTES) { notify("Pilih file berisi data, maksimal 4 MB"); return; }
    if (!chatUploadFormat(selected.platform, file)) { notify("Format lampiran tidak didukung di kanal ini"); return; }
    setDraftFile(file);
    setQuickOpen(false);
  }

  async function logout() {
    if (demo) { window.location.href = "/"; return; }
    await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login";
  }

  const filtered = useMemo(() => conversations.filter((item) => {
    if (!matchesFilter(item, filter, currentUser.id)) return false;
    const haystack = `${item.contactName} ${item.phone || ""} ${item.username || ""} ${item.lastMessagePreview}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  }), [conversations, filter, search, currentUser.id]);

  function closeSidebar(nextView = view) {
    if (!sidebarOpen) return;
    setSidebarOpen(false);
    requestAnimationFrame(() => document.getElementById(`${nextView}-sidebar-toggle`)?.focus());
  }

  function navigateInbox(next: Filter) {
    if (selected && !matchesFilter(selected, next, currentUser.id)) {
      activeThreadId.current = null;
      activeThreadRequest.current++;
      setSelectedId(null);
      setMessages([]);
      setDraft("");
      setDraftFile(null);
    }
    setView("inbox"); setFilter(next); setSearch(""); setMobileThread(false); setMobileDetailsOpen(false); setQuickOpen(false);
    closeSidebar("inbox");
  }

  function navigateWorkspace(next: "notes" | "dashboard") {
    setView(next); setMobileThread(false); setMobileDetailsOpen(false); setQuickOpen(false); closeSidebar(next);
  }

  function sidebarButton(target: View) {
    return <button type="button" id={`${target}-sidebar-toggle`} className="sidebar-toggle icon-button" aria-label="Buka sidebar"
      aria-controls="workspace-sidebar" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={22} aria-hidden="true" /></button>;
  }

  return <div className={`app-shell ${mobileThread ? "mobile-thread" : ""} ${sidebarOpen ? "sidebar-open" : ""}`}>
    {sidebarOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={() => closeSidebar()} />}
    <aside className="navigation" id="workspace-sidebar" onKeyDown={(event) => { if (event.key === "Escape") closeSidebar(); }}>
      <div className="nav-brand"><div className="brand-logo"><MessageCircleMore size={20} /></div><div><strong>Guakodingin</strong><span>TEAM INBOX</span></div><button type="button" className="sidebar-toggle sidebar-close icon-button" aria-label="Tutup sidebar" ref={sidebarClose} onClick={() => closeSidebar()}><X size={22} aria-hidden="true" /></button></div>
      <nav className="nav-filters" aria-label="Ringkasan workspace"><button type="button" aria-current={view === "dashboard" || undefined} className={view === "dashboard" ? "selected" : ""} onClick={() => navigateWorkspace("dashboard")}><LayoutDashboard size={17} aria-hidden="true" />Dashboard</button></nav>
      <div className="nav-section-title channel-title">INBOX</div>
      <nav className="nav-filters" aria-label="Filter inbox">
        {inboxFilters.map(({ key, label, icon: Icon }) => <button type="button" key={key} aria-current={view === "inbox" && filter === key || undefined} className={view === "inbox" && filter === key ? "selected" : ""} onClick={() => navigateInbox(key)}>
          <Icon size={17} aria-hidden="true" />{label}<span aria-hidden="true">{count(key)}</span>
        </button>)}
      </nav>
      <div className="nav-section-title channel-title">TIM</div>
      <nav className="nav-filters" aria-label="Ruang tim"><button type="button" aria-current={view === "notes" || undefined} className="nav-team-notes" onClick={() => navigateWorkspace("notes")}><StickyNote size={19} aria-hidden="true" />Catatan Tim</button></nav>
      <div className="nav-spacer" />
      {demo && <div className="demo-side"><Sparkles size={16} /><div><strong>Mode demo</strong><p>Coba alur inbox tanpa mengirim pesan asli.</p></div></div>}
      <div className="nav-user"><div className="user-avatar">{initials(currentUser.name)}</div><div><strong>{currentUser.name}</strong><span>{currentUser.role === "owner" ? "Pemilik workspace" : "Anggota tim"}</span></div><button aria-label="Keluar" title="Keluar" onClick={logout}><LogOut size={18} /></button></div>
    </aside>

    <div className="workspace-content" inert={sidebarOpen}>
    <TeamNotes active={view === "notes"} demo={demo} userName={currentUser.name} sidebarButton={sidebarButton("notes")} />
    {view === "dashboard" && <WorkspaceDashboard demo={demo} user={currentUser} conversations={conversations} sidebarButton={sidebarButton("dashboard")} />}
    {view === "inbox" && <>
    <section className="list-panel">
      <header className="list-header">{sidebarButton("inbox")}<h1>{filterTitle} <span>{filtered.length}</span></h1></header>
      <div className="search-box"><Search size={18} /><input aria-label="Cari percakapan" placeholder="Cari nama atau pesan..." value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button aria-label="Hapus pencarian" onClick={() => setSearch("")}><X size={15} /></button>}</div>
      <div className="conversation-list">
        {loading && <div className="empty-list">Memuat percakapan...</div>}
        {!loading && error && <div className="empty-list error-list">{error}<button onClick={() => void refreshInbox()}>Coba lagi</button></div>}
        {!loading && !error && filtered.length === 0 && <div className="empty-list"><MessageCircleMore size={30} /><strong>Belum ada percakapan</strong>{search && <span>Coba kata kunci lain.</span>}</div>}
        {filtered.map((item) => <button key={item.id} className={`conversation-row ${selectedId === item.id ? "active" : ""}`} onClick={() => void selectThread(item.id)}>
          <div className={`contact-avatar avatar-${item.platform}`}>{initials(item.contactName)}<span className={`avatar-channel ${item.platform}`}>{item.platform === "whatsapp" ? <MessageCircle size={10} fill="currentColor" /> : <Instagram size={10} />}</span></div>
          <div className="conversation-main"><div className="conversation-top"><strong>{contactLabel(item)}</strong><time>{timeLabel(item.lastMessageAt)}</time></div><p>{item.lastMessagePreview}</p><div className="conversation-tags"><span className={`tiny-channel ${item.platform}`}>{item.platform === "whatsapp" ? "WhatsApp" : "Instagram"}</span><span className={`conversation-status ${item.status}`}>{statusLabel(item.status)}</span>{item.assignedName && <span className="assigned-tag">· {item.assignedName}</span>}</div></div>
          {item.unreadCount > 0 && <span className="unread-badge">{item.unreadCount}</span>}
        </button>)}
      </div>
      <div className="list-footer"><span className="online-pulse" /> Sinkronisasi setiap 5 detik</div>
    </section>

    <main className="chat-panel">
      {!selected ? <div className="empty-chat"><div className="empty-chat-icon"><MessageCircleMore size={32} /></div><h2>Pilih percakapan</h2><p>Semua pesan WhatsApp dan Instagram akan tampil dalam satu tempat.</p></div> : <>
        <header className="chat-header"><button className="icon-button mobile-back" aria-label="Kembali ke daftar" onClick={() => { setMobileThread(false); setMobileDetailsOpen(false); }}><ArrowLeft size={20} /></button><div className={`contact-avatar header-avatar avatar-${selected.platform}`}>{initials(selected.contactName)}</div><div className="chat-heading"><strong>{contactLabel(selected)}</strong><span><span className={`mini-platform ${selected.platform}`}>{selected.platform === "whatsapp" ? <MessageCircle size={13} /> : <Instagram size={13} />}{selected.platform === "whatsapp" ? "WhatsApp" : "Instagram"}</span><span className="header-separator">·</span>{statusLabel(selected.status)}</span></div><div className="header-actions"><button className="icon-button" aria-label="Detail percakapan" ref={detailsTrigger} onClick={() => { if (window.innerWidth <= 1030) setMobileDetailsOpen(!mobileDetailsOpen); else setShowDetails(!showDetails); }}>{showDetails ? <PanelRightClose size={20} /> : <PanelRightOpen size={20} />}</button></div></header>
        <div className="chat-banner"><ShieldCheck size={16} /><span>Balas sebagai akun bisnis. Anggota tim lain dapat melihat percakapan ini.</span></div>
        <div className="message-scroll" key={selected.id} ref={messageScrollRef}><div className="date-divider"><span>{messages.length ? dateLabel(messages[0].createdAt) : "Hari ini"}</span></div>
          {messages.map((message) => <div key={message.id} className={`message-line ${message.direction}`}><div className={`message-bubble ${message.direction}`}><MessageAttachments message={message} platform={selected.platform} />{message.body && <p>{message.body}</p>}<div className="message-meta">{message.direction === "outbound" && message.sentByName && <span>{message.sentByName} · </span>}{timeLabel(message.createdAt)}{message.direction === "outbound" && (message.status === "read" ? <CheckCheck size={13} /> : <Check size={13} />)}{message.status === "failed" && <span className="failed-message">Gagal</span>}</div></div></div>)}
        </div>
        <div className="composer-area">
          {ownedByOther && <div className="composer-notice"><UserRound size={15} /> Sedang ditangani {selected.assignedName}. Minta pengalihan untuk membalas.</div>}
          {waExpired && <div className="composer-notice"><Clock3 size={15} /> Jendela balasan WhatsApp 24 jam berakhir. Balasan bebas tidak tersedia.</div>}
          {!selected.assignedTo && <div className="unassigned-notice"><span>Ambil percakapan ini untuk membalas.</span><button onClick={() => void changeConversation("claim")} disabled={busy}>Ambil percakapan <ArrowRight size={14} /></button></div>}
          <form onSubmit={sendMessage} className="composer"><div className="composer-toolbar"><div className="composer-actions"><button type="button" className={quickOpen ? "toolbar-active" : ""} disabled={!canReply || Boolean(separateCaption)} ref={quickTrigger} aria-expanded={quickOpen && canReply} onClick={() => setQuickOpen(!quickOpen)}><Sparkles size={16} /> Balasan cepat</button>
            {!demo && <><input ref={fileInput} type="file" hidden accept={chatUploadAccept(selected.platform)} onChange={chooseChatFile} /><button type="button" disabled={!canReply} onClick={() => fileInput.current?.click()}><Paperclip size={16} aria-hidden="true" /> Lampiran</button></>}
            </div><span>{draft.length}/1000</span></div>
            {quickOpen && canReply && <div className="quick-menu" ref={quickMenu}>{quickReplies.map((reply) => <button type="button" key={reply.label} onClick={() => { setDraft(reply.body); setQuickOpen(false); }}><strong>{reply.label}</strong><span>{reply.body}</span></button>)}</div>}
            {draftFile && <div className="chat-draft-file"><Paperclip size={15} aria-hidden="true" /><span>{draftFile.name}</span><button type="button" className="icon-button" aria-label="Lepas lampiran" disabled={busy} onClick={() => setDraftFile(null)}><X size={16} aria-hidden="true" /></button></div>}
            <textarea aria-label="Tulis balasan" placeholder="Tulis balasan untuk pelanggan..." maxLength={1000} rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} disabled={!canReply || Boolean(separateCaption)} />
            <div className="composer-bottom"><span className={separateCaption ? "separate-caption" : undefined}>{separateCaption ? "Teks bisa dikirim sebagai pesan terpisah." : "Enter untuk kirim · Shift + Enter untuk baris baru"}</span><button type="submit" disabled={(!draft.trim() && !draftFile) || !canReply}><Send size={16} />{pendingAction === "send" ? "Mengirim..." : draftFile ? "Kirim lampiran" : "Kirim balasan"}</button></div>
          </form>
        </div>
      </>}
    </main>

    {selected && mobileDetailsOpen && <div className="details-backdrop" aria-hidden="true" onClick={() => { setMobileDetailsOpen(false); detailsTrigger.current?.focus(); }} />}
    {selected && (showDetails || mobileDetailsOpen) && <aside className={`details-panel ${mobileDetailsOpen ? "mobile-open" : ""}`}><div className="details-head"><strong>Detail percakapan</strong><button className="icon-button" aria-label="Tutup detail" onClick={() => { setShowDetails(false); setMobileDetailsOpen(false); }}><X size={18} /></button></div><div className="details-scroll"><div className={`profile-avatar avatar-${selected.platform}`}>{initials(selected.contactName)}</div><h2>{selected.contactName}</h2><p className="profile-contact">{selected.phone ? `+${selected.phone}` : selected.username ? `@${selected.username}` : "Pelanggan Instagram"}</p><span className={`profile-channel ${selected.platform}`}>{selected.platform === "whatsapp" ? <MessageCircle size={13} /> : <Instagram size={13} />}{selected.platform === "whatsapp" ? "WhatsApp" : "Instagram"}</span>
      <div className="detail-divider" /><div className="detail-section"><h3>PENANGGUNG JAWAB</h3><select aria-label="Penanggung jawab" value={selected.assignedTo || ""} disabled={busy || (ownedByOther && currentUser.role !== "owner")} onChange={(event) => void changeConversation("assign", event.target.value || null)}><option value="">Belum ditugaskan</option>{agents.map((agent) => <option key={agent.id} value={agent.id} disabled={agent.id === currentUser.id}>{agent.name}</option>)}</select></div>
      <div className="detail-section"><h3>STATUS</h3><div className="status-options">{(["open", "pending", "closed"] as const).map((status) => <button key={status} className={selected.status === status ? "chosen" : ""} disabled={busy || (ownedByOther && currentUser.role !== "owner")} onClick={() => void changeConversation("status", status)}>{status === "open" ? <span className="status-dot green" /> : status === "pending" ? <Clock3 size={14} /> : <Archive size={14} />}{statusLabel(status)}</button>)}</div></div>
      <div className="detail-divider" /><div className="detail-section"><div className="notes-heading"><h3>CATATAN PELANGGAN</h3>{!notesEditing && <button onClick={() => setNotesEditing(true)} disabled={ownedByOther && currentUser.role !== "owner"}>Edit</button>}</div>{notesEditing ? <><textarea aria-label="Catatan pelanggan" value={notesDraft} maxLength={5000} onChange={(event) => setNotesDraft(event.target.value)} rows={6} /><div className="note-actions"><button onClick={() => setNotesEditing(false)}>Batal</button><button onClick={() => void changeConversation("notes", notesDraft)} disabled={busy}>Simpan</button></div></> : <div className="notes-content">{selected.notes || "Belum ada catatan. Tambahkan konteks penting untuk tim."}</div>}</div>
      <div className="detail-divider" /><div className="detail-section detail-meta"><h3>INFORMASI</h3><div><span>Pesan terakhir</span><strong>{timeLabel(selected.lastMessageAt)}</strong></div><div><span>Channel</span><strong>{selected.platform === "whatsapp" ? "WhatsApp" : "Instagram"}</strong></div></div>
    </div></aside>}
    </>}
    </div>
    {demo && <div className="demo-banner"><Sparkles size={15} /><span>Mode demo · Perubahan hanya tampil di browser ini</span>{loginAvailable && <a href="/login">Masuk <ArrowRight size={14} /></a>}</div>}
    {toast && <div className="toast" role="status"><Check size={16} />{toast}<button aria-label="Tutup" onClick={() => setToast("")}><X size={14} /></button></div>}
  </div>;
}
