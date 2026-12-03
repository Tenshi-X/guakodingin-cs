"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Copy, Download, FileText, Plus, Search, StickyNote } from "lucide-react";
import { MAX_NOTE_BODY, MAX_NOTE_FILE_BYTES, MAX_NOTE_FILE_MB, MAX_NOTE_TITLE, NOTE_FILE_PART_BYTES, type TeamNote } from "@/lib/team-note-types";

type LocalNote = TeamNote & { file?: File };

async function notesRequest(path: string, init?: RequestInit) {
  const response = await fetch(`/api/team-notes${path}`, { cache: "no-store", ...init });
  if (response.status === 401) window.location.assign("/login");
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "Permintaan catatan gagal. Coba lagi.");
  return data;
}

async function stageAttachment(data: FormData) {
  const file = data.get("file");
  if (!(file instanceof File) || file.size === 0) return;
  const uploadId = crypto.randomUUID();
  for (let offset = 0; offset < file.size; offset += NOTE_FILE_PART_BYTES) {
    await notesRequest(`/upload?uploadId=${uploadId}&part=${offset / NOTE_FILE_PART_BYTES}`, {
      method: "PUT", body: file.slice(offset, offset + NOTE_FILE_PART_BYTES),
    });
  }
  data.delete("file");
  data.set("uploadId", uploadId);
  data.set("uploadName", file.name);
  data.set("uploadSize", String(file.size));
}

function outsideDialog(dialog: HTMLDialogElement, x: number, y: number) {
  const bounds = dialog.getBoundingClientRect();
  return x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
}

export default function TeamNotes({ active, demo, userName, sidebarButton }: {
  active: boolean;
  demo: boolean;
  userName: string;
  sidebarButton: ReactNode;
}) {
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [loading, setLoading] = useState(!demo);
  const [listError, setListError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [editor, setEditor] = useState<LocalNote | "new" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setListError("");
    try { setNotes((await notesRequest("")).notes); }
    catch (error) { setListError(error instanceof Error ? error.message : "Gagal memuat catatan."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (active && !demo) void loadNotes();
  }, [active, demo, loadNotes]);

  useEffect(() => {
    if (!editor || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    dialog.current.querySelector<HTMLInputElement>("input[name=title]")?.focus();
  }, [editor]);

  function openEditor(note: LocalNote | "new") {
    setStatus("");
    pressedBackdrop.current = false;
    setEditor(note);
  }

  async function save(data: FormData, current: LocalNote | null) {
    if (demo) {
      const upload = data.get("file");
      const file = upload instanceof File && upload.name ? upload : data.get("removeFile") === "true" ? undefined : current?.file;
      const updated = {
        id: current?.id ?? crypto.randomUUID(),
        title: String(data.get("title")).trim(), body: String(data.get("body")).trim(),
        file, fileName: file?.name ?? null, revision: (current?.revision ?? 0) + 1,
        updatedBy: userName, updatedAt: new Date().toISOString(),
      };
      setNotes((previous) => [updated, ...previous.filter((note) => note.id !== updated.id)]);
    } else {
      await stageAttachment(data);
      if (current) data.set("revision", String(current.revision));
      await notesRequest(current ? `/${current.id}` : "", { method: current ? "PATCH" : "POST", body: data });
      await loadNotes();
    }
    dialog.current?.close();
    setStatus("Catatan disimpan.");
  }

  async function remove(note: LocalNote) {
    if (demo) setNotes((previous) => previous.filter((item) => item.id !== note.id));
    else {
      await notesRequest(`/${note.id}?revision=${note.revision}`, { method: "DELETE" });
      await loadNotes();
    }
    dialog.current?.close();
    setStatus("Catatan dihapus.");
    addButton.current?.focus();
  }

  async function copyText(note: TeamNote) {
    setStatus("");
    try {
      await navigator.clipboard.writeText(note.body);
      setStatus("Teks catatan disalin.");
    } catch {
      setStatus("Teks gagal disalin. Buka catatan untuk menyalinnya secara manual.");
    }
  }

  function downloadDemo(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const query = search.trim().toLowerCase();
  const visible = notes.filter((note) => [note.title, note.body, note.fileName].some((value) => value?.toLowerCase().includes(query)));

  return <main className="team-notes" hidden={!active}>
    <header className="team-notes-header">
      <div className="team-notes-heading">{sidebarButton}<h1>Catatan Tim</h1></div>
      <button type="button" className="notes-primary" ref={addButton} onClick={() => openEditor("new")}><Plus size={18} aria-hidden="true" /> Buat catatan</button>
    </header>
    <div className="team-notes-content">
      <label className="team-notes-search"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Cari catatan tim" placeholder="Cari catatan atau nama file" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <p className="team-notes-feedback" role="status">{status}</p>
      {loading && <p className="team-notes-empty" role="status">Memuat catatan…</p>}
      {!loading && listError && <div className="team-notes-empty"><p role="alert">{listError}</p><button type="button" onClick={() => void loadNotes()}>Coba lagi</button></div>}
      {!loading && !listError && !visible.length && <div className="team-notes-empty"><StickyNote size={27} aria-hidden="true" /><p>{query ? "Catatan tidak ditemukan." : "Belum ada catatan tim."}</p></div>}
      {!loading && !listError && visible.length > 0 && <div className="team-notes-grid">
        {visible.map((note) => <article className="team-note-card" key={note.id}>
          <h2>{note.title}</h2>
          {note.body && <p className="team-note-preview">{note.body}</p>}
          {note.fileName && (note.file
            ? <button type="button" className="team-note-file" onClick={() => downloadDemo(note.file!)}><Download size={16} aria-hidden="true" /><span>{note.fileName}</span></button>
            : <a className="team-note-file" href={`/api/team-notes/${note.id}`} download><Download size={16} aria-hidden="true" /><span>{note.fileName}</span></a>)}
          <footer className="team-note-actions">
            <button type="button" onClick={() => openEditor(note)} aria-label={`Buka catatan ${note.title}`}>Buka</button>
            {note.body && <button type="button" onClick={() => void copyText(note)} aria-label={`Salin teks ${note.title}`}><Copy size={15} aria-hidden="true" /> Salin</button>}
          </footer>
        </article>)}
      </div>}
    </div>
    <dialog className="team-note-dialog" ref={dialog} aria-labelledby="team-note-editor-title" onClose={() => setEditor(null)}
      onPointerDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget && outsideDialog(event.currentTarget, event.clientX, event.clientY); }}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget && outsideDialog(event.currentTarget, event.clientX, event.clientY)
          && !event.currentTarget.querySelector("fieldset:disabled")) event.currentTarget.close();
        pressedBackdrop.current = false;
      }}
      onCancel={(event) => { if (event.currentTarget.querySelector("fieldset:disabled")) event.preventDefault(); }}>
      {editor && <NoteEditor note={editor === "new" ? null : editor} save={save} remove={remove}
        close={() => dialog.current?.close()} reload={demo ? undefined : loadNotes} />}
    </dialog>
  </main>;
}

function NoteEditor({ note, save, remove, close, reload }: {
  note: LocalNote | null;
  save: (data: FormData, note: LocalNote | null) => Promise<void>;
  remove: (note: LocalNote) => Promise<void>;
  close: () => void;
  reload?: () => Promise<void>;
}) {
  const [removeFile, setRemoveFile] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : "Terjadi kesalahan.");
      if (reload) void reload();
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!String(form.get("title")).trim()) { setError("Isi judul catatan."); return; }
    if (!String(form.get("body")).trim()) { setError("Isi teks catatan."); return; }
    if ((fileInput.current?.files?.[0]?.size ?? 0) > MAX_NOTE_FILE_BYTES) { setError(`Ukuran lampiran maksimal ${MAX_NOTE_FILE_MB} MB.`); return; }
    form.set("removeFile", String(removeFile));
    void run(() => save(form, note));
  }

  return <form onSubmit={submit}>
    <h2 id="team-note-editor-title">{note ? "Edit catatan" : "Buat catatan"}</h2>
    <fieldset disabled={busy}>
      <label>Judul<input name="title" defaultValue={note?.title} maxLength={MAX_NOTE_TITLE} required /></label>
      <label>Teks<textarea name="body" defaultValue={note?.body} maxLength={MAX_NOTE_BODY} required rows={6} /></label>
      {note?.fileName && !removeFile && <div className="team-note-current-file"><FileText size={17} aria-hidden="true" /><span>{note.fileName}</span><button type="button" onClick={() => setRemoveFile(true)}>Lepas</button></div>}
      {removeFile && <button type="button" className="undo-file" onClick={() => setRemoveFile(false)}>Pertahankan lampiran lama</button>}
      <label>{note?.fileName && !removeFile ? "Ganti lampiran" : "Lampiran (opsional)"} <span className="team-note-file-hint">Maksimal {MAX_NOTE_FILE_MB} MB</span><input name="file" type="file" ref={fileInput} /></label>
    </fieldset>
    {error && <p className="team-note-error" role="alert">{error}</p>}
    {note && confirmDelete && <div className="team-note-confirm"><p>Hapus catatan ini untuk seluruh tim?</p><button type="button" disabled={busy} onClick={() => void run(() => remove(note))}>Ya, hapus</button><button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Kembali</button></div>}
    <footer className="team-note-editor-actions">
      {note && !confirmDelete && <button type="button" className="team-note-delete" disabled={busy} onClick={() => setConfirmDelete(true)}>Hapus</button>}
      <button type="button" disabled={busy} onClick={close}>Tutup</button>
      <button type="submit" className="notes-primary" disabled={busy || confirmDelete}>{busy ? "Memproses…" : "Simpan"}</button>
    </footer>
  </form>;
}
