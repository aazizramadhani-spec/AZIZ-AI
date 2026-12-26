"use client";

import Link from "next/link";
import { Children, FormEvent, isValidElement, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown, { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import {
  ArrowUp, BookOpen, ChevronDown, CircleAlert, Compass, Copy, Download, Gauge, Layers3, LogOut,
  Menu, MessageSquare, Pencil, Plus, Send, Settings2, Share2, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, X,
} from "lucide-react";
import { ApiError, apiErrorMessage, apiRequest, apiUrl, downloadApiFile } from "@/app/lib/api";

type Role = "OWNER" | "USER";
type AccountStatus = "ACTIVE" | "PENDING" | "SUSPENDED" | "REJECTED";
type ChatMode = "auto" | "local" | "web_search";
type SessionUser = { id: string; name: string; email: string; role: Role; account_status: AccountStatus };
type Conversation = { id: string; title: string; updated_at: string };
type ChatSource = { title: string; url: string; snippet: string; published_date: string | null; prompt_injection_detected: boolean };
type ChatMessage = { id: string; role: "user" | "assistant"; content: string; prompt_tokens: number | null; completion_tokens: number | null; created_at: string; mode?: "local" | "web_search" | null; sources?: ChatSource[]; streaming?: boolean; status?: string };
type Attachment = { id: string; filename: string; media_type: string; summary: string; extraction_notice?: string | null; preview?: string };
type ChatStatus = { available: boolean; model: string | null; message: string };
type Quota = { quota_limit: number | null; quota_used: number; remaining: number | null; is_unlimited: boolean; period_expired: boolean };
type ChatReply = { conversation_id: string; user_message: ChatMessage; assistant_message: ChatMessage; model: string; total_tokens: number; requested_mode: ChatMode; mode: "local" | "web_search"; sources: ChatSource[]; notice: string | null };

const promptIdeas = ["Jelaskan sebuah konsep", "Bantu saya menulis kode", "Buat kerangka untuk sebuah ide"];

function displayModelName(model: string | null | undefined) {
  if (!model) return "Model lokal";
  return model === "aziz-qwen3" || model === "aziz-qwen3:latest" ? "kreavziz1.0" : model;
}

export default function Home() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [backendOffline, setBackendOffline] = useState(false);
  const [authError, setAuthError] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatStatus, setChatStatus] = useState<ChatStatus | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<ChatMode>("auto");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [exportingId, setExportingId] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState("");
  const [feedback, setFeedback] = useState<Record<string, "up" | "down" | undefined>>({});
  const [pinnedToBottom, setPinnedToBottom] = useState(true);
  const chatCanvasRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authErrorCode = params.get("auth_error");
    const errors: Record<string, string> = {
      google_cancelled: "Login Google dibatalkan.", google_state: "Verifikasi login Google kedaluwarsa. Silakan coba lagi.",
      google_config: "Login Google belum dikonfigurasi dengan benar.", google_unverified: "Email Google belum terverifikasi.",
      google_blocked: "Akun ini ditangguhkan atau ditolak. Hubungi Owner AZIZ AI.",
      google_link_conflict: "Akun Google tersebut sudah terhubung ke akun lain.", google_mismatch: "Identitas Google tidak cocok dengan akun yang ditautkan.",
      google_unavailable: "Layanan Google sedang tidak tersedia. Coba lagi.", google_failed: "Login Google gagal. Silakan coba lagi.", google_token: "Google tidak mengembalikan token login yang valid.",
    };
    if (authErrorCode) {
      setAuthError(errors[authErrorCode] || "Login Google gagal. Silakan coba lagi.");
      window.history.replaceState({}, "", window.location.pathname);
    } else if (params.has("auth")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const mobileQuery = window.matchMedia("(max-width: 700px)");
    const syncSidebar = (event?: MediaQueryListEvent) => {
      setSidebarOpen(!(event?.matches ?? mobileQuery.matches));
    };
    syncSidebar();
    mobileQuery.addEventListener("change", syncSidebar);
    return () => mobileQuery.removeEventListener("change", syncSidebar);
  }, []);

  useEffect(() => {
    if (!autoScrollRef.current) return;
    const latest = messages[messages.length - 1];
    const behavior: ScrollBehavior = sending && latest?.role === "assistant" && !latest.content ? "smooth" : "auto";
    scrollToLatest(behavior);
  }, [messages, sending]);

  function scrollToLatest(behavior: ScrollBehavior = "smooth") {
    const element = chatCanvasRef.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior });
  }

  function trackChatScroll() {
    const element = chatCanvasRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const nearBottom = distance < 130;
    autoScrollRef.current = nearBottom;
    setPinnedToBottom(nearBottom);
  }

  function handleExpiredSession(error: unknown): boolean {
    const expired = error instanceof ApiError && error.status === 401
      || error instanceof Error && /sesi tidak valid|sesi.*berakhir|autentikasi diperlukan/i.test(error.message);
    if (!expired) return false;
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setSessionExpired(true);
    setChatError("Sesi tidak valid atau telah berakhir.");
    return true;
  }

  function openRelogin() {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setAuthError("Sesi tidak valid atau telah berakhir. Silakan masuk kembali.");
    setSession(null);
    setSessionExpired(false);
  }

  useEffect(() => {
    let active = true;
    apiRequest<SessionUser>("/api/auth/me")
      .then((user) => { if (active) setSession(user); })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 0) {
          setBackendOffline(true);
          setAuthError(error.message);
        } else if (!(error instanceof ApiError) || error.status !== 401) {
          setAuthError(error instanceof Error ? error.message : "Sesi belum dapat diperiksa.");
        }
      })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);

  const loadConversations = useCallback(async () => {
    const items = await apiRequest<Conversation[]>("/api/chat/conversations?limit=50");
    setConversations(items);
  }, []);

  useEffect(() => {
    if (!session || (session.role === "USER" && session.account_status !== "ACTIVE")) return;
    let active = true;
    Promise.all([
      apiRequest<ChatStatus>("/api/chat/status"),
      apiRequest<Conversation[]>("/api/chat/conversations?limit=50"),
    ]).then(([status, items]) => {
      if (!active) return;
      setChatStatus(status);
      setConversations(items);
      setBackendOffline(false);
    }).catch((error: unknown) => {
      if (!active) return;
      const message = error instanceof Error ? error.message : "Chat belum dapat dimuat.";
      if (error instanceof ApiError && error.status === 0) setBackendOffline(true);
      if (!handleExpiredSession(error)) setChatError(message);
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!session || session.role !== "USER" || session.account_status !== "ACTIVE") {
      setQuota(null);
      return;
    }
    let active = true;
    apiRequest<Quota>("/api/users/me/quota")
      .then((data) => { if (active) setQuota(data); })
      .catch((error: unknown) => {
        if (active && !handleExpiredSession(error)) setChatError(error instanceof Error ? error.message : "Status kuota belum dapat dimuat.");
      });
    return () => { active = false; };
  }, [session]);

  function startNewConversation() {
    autoScrollRef.current = true;
    setPinnedToBottom(true);
    setConversationId(null);
    setMessages([]);
    setPrompt("");
    setEditingMessageId(null);
    setMode("auto");
    if (!sessionExpired) setChatError("");
    if (window.matchMedia("(max-width: 700px)").matches) setSidebarOpen(false);
  }

  async function openConversation(conversation: Conversation) {
    setChatError("");
    try {
      const detail = await apiRequest<{ id: string; messages: ChatMessage[] }>(`/api/chat/conversations/${conversation.id}`);
      setConversationId(detail.id);
      setMessages(detail.messages.filter((message) => !(message.role === "assistant" && message.content.trim() === "Generasi dihentikan sebelum jawaban selesai.")));
      autoScrollRef.current = true;
      setPinnedToBottom(true);
      if (window.matchMedia("(max-width: 700px)").matches) setSidebarOpen(false);
    } catch (error) {
      if (!handleExpiredSession(error)) setChatError(error instanceof Error ? error.message : "Riwayat percakapan gagal dimuat.");
    }
  }

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    if (!session) return;
    const text = prompt.trim() || (attachments.length ? "Tolong analisis lampiran ini." : "");
    if (!text || sending || sessionExpired) return;
    const pendingId = `pending-${Date.now()}`;
    const sentAt = new Date().toISOString();
    const attachedNames = attachments.map((item) => item.filename);
    const progressLabel = mode === "web_search" || /\b(cari|sumber|referensi|link|terbaru|terkini|hari ini)\b/i.test(text)
      ? "Mencari sumber yang relevan dengan percakapan..."
      : /\b(hitung|perhitungan|rumus|integral|statistik|peluang|berapa)\b/i.test(text)
        ? "Menyiapkan perhitungan dan memeriksa konteks..."
        : "Memahami pertanyaan dan konteks percakapan...";
    setMessages((current) => [...current, {
      id: `user-${pendingId}`, role: "user", content: `${text}${attachedNames.length ? `\n\nLampiran: ${attachedNames.join(", ")}` : ""}`,
      prompt_tokens: null, completion_tokens: null, created_at: sentAt,
    }, { id: pendingId, role: "assistant", content: "", prompt_tokens: null, completion_tokens: null, created_at: sentAt, streaming: true, status: progressLabel }]);
    setPrompt("");
    autoScrollRef.current = true;
    setPinnedToBottom(true);
    setSending(true);
    setChatError("");
    const controller = new AbortController(); abortRef.current = controller;
    try {
      let response: Response;
      try {
        const chatRequest = { method: "POST", credentials: "include", signal: controller.signal,
          headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
          body: JSON.stringify({ prompt: text, conversation_id: conversationId, mode, stream: true, attachment_ids: attachments.map((item) => item.id) }) } satisfies RequestInit;
        response = await fetch(apiUrl("/api/chat"), chatRequest);
        if ([404, 405].includes(response.status)) response = await fetch(apiUrl("/api/chat/messages"), chatRequest);
      } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new ApiError("Backend AZIZ AI tidak dapat dijangkau. Pastikan FastAPI aktif dan NEXT_PUBLIC_API_URL sudah benar.", 0);
      }
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null);
        throw new ApiError(apiErrorMessage(data?.detail, `Pesan gagal dikirim (${response.status}).`), response.status);
      }
      const decoder = new TextDecoder();
      let buffer = "";
      let replyConversation = conversationId;
      let ended = false;
      if ((response.headers.get("content-type") || "").includes("application/json")) {
        const reply = await response.json() as ChatReply;
        ended = true; replyConversation = reply.conversation_id;
        setConversationId(reply.conversation_id);
        setMessages((current) => current.map((message) => message.id === `user-${pendingId}` ? reply.user_message : message.id === pendingId ? { ...reply.assistant_message, mode: reply.mode, sources: reply.sources } : message));
      }
      const handleEvent = (raw: string) => {
        if (!raw.trim()) return;
        const item = JSON.parse(raw);
        if (item.type === "meta") {
          replyConversation = item.conversation_id;
          setConversationId(item.conversation_id);
          setMessages((current) => current.map((message) => message.id === `user-${pendingId}` && item.user_message ? item.user_message : message.id === pendingId ? { ...message, mode: item.mode, sources: item.sources || [] } : message));
        } else if (item.type === "token") {
          setMessages((current) => current.map((message) => message.id === pendingId ? { ...message, status: undefined, content: message.content + item.content } : message));
        } else if (item.type === "error") {
          setChatError(apiErrorMessage(item.detail, "Generasi jawaban terhenti."));
        } else if (item.type === "done") {
          ended = true;
          setMessages((current) => current.flatMap((message) => {
            if (message.id === `user-${pendingId}` && item.user_message) return [item.user_message];
            if (message.id === pendingId) return item.assistant_message ? [{ ...item.assistant_message, streaming: false }] : [];
            return [message];
          }));
          if (replyConversation) setConversations((current) => [{ id: replyConversation!, title: current.find((row) => row.id === replyConversation)?.title || text.slice(0, 80), updated_at: item.assistant_message?.created_at || new Date().toISOString() }, ...current.filter((row) => row.id !== replyConversation)]);
        }
      };
      if (!ended) {
        const reader = response.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n"); buffer = lines.pop() || "";
          for (const line of lines) handleEvent(line);
        }
        buffer += decoder.decode(); if (buffer.trim()) handleEvent(buffer);
      }
      if (!ended) throw new Error("Koneksi streaming berakhir sebelum jawaban selesai. Coba kirim ulang.");
      setAttachments((current) => { current.forEach((item) => item.preview && URL.revokeObjectURL(item.preview)); return []; });
      if (replyConversation) void loadConversations().catch(() => undefined);
      if (session.role === "USER") {
        void apiRequest<Quota>("/api/users/me/quota").then(setQuota).catch(() => undefined);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const expired = handleExpiredSession(error);
        if (!expired) setChatError(error instanceof Error ? error.message : "Pesan gagal dikirim. Coba lagi.");
        setPrompt(text);
        setMessages((current) => current.filter((message) => message.id !== pendingId && message.id !== `user-${pendingId}`));
      }
      if (controller.signal.aborted) setMessages((current) => current.flatMap((message) => {
        if (message.id !== pendingId) return [message];
        return message.content ? [{ ...message, streaming: false }] : [];
      }));
    } finally { abortRef.current = null; setSending(false); }
  }

  function stopGenerating() { abortRef.current?.abort(); }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedMessageId(message.id);
      window.setTimeout(() => setCopiedMessageId((current) => current === message.id ? "" : current), 1800);
    } catch { setChatError("Teks belum dapat disalin. Periksa izin clipboard browser."); }
  }

  async function shareMessage(message: ChatMessage) {
    try {
      if (navigator.share) await navigator.share({ title: "AZIZ AI", text: message.content, url: window.location.href });
      else await navigator.clipboard.writeText(`${message.content}\n\n${window.location.href}`);
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") setChatError("Jawaban belum dapat dibagikan dari browser ini.");
    }
  }

  function saveNote(message: ChatMessage) {
    try {
      const key = `aziz-ai-notes:${conversationId || "workspace"}`;
      const existing = JSON.parse(localStorage.getItem(key) || "[]") as Array<{ content: string; saved_at: string }>;
      localStorage.setItem(key, JSON.stringify([...existing, { content: message.content, saved_at: new Date().toISOString() }]));
      setCopiedMessageId(`note-${message.id}`);
      window.setTimeout(() => setCopiedMessageId((current) => current === `note-${message.id}` ? "" : current), 1800);
    } catch { setChatError("Catatan belum dapat disimpan di browser ini."); }
  }

  async function beginEdit(message: ChatMessage) {
    if (!conversationId) return;
    setChatError("");
    try {
      let messageId = message.id;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) {
        const conversation = await apiRequest<{ messages: ChatMessage[] }>(`/api/chat/conversations/${conversationId}`);
        const targetTime = Date.parse(message.created_at);
        const match = conversation.messages
          .filter((item) => item.role === "user" && item.content === message.content)
          .sort((a, b) => Math.abs(Date.parse(a.created_at) - targetTime) - Math.abs(Date.parse(b.created_at) - targetTime))[0];
        if (!match) throw new Error("Pesan belum tersimpan di riwayat. Muat ulang percakapan lalu coba edit kembali.");
        messageId = match.id;
      }
      await apiRequest<void>(`/api/chat/conversations/${conversationId}/messages/${messageId}/edit`, {
        method: "PATCH", body: JSON.stringify({ content: message.content }),
      });
      setMessages((current) => current.slice(0, current.findIndex((item) => item.id === message.id)));
      setEditingMessageId(message.id);
      setPrompt(message.content);
      window.setTimeout(() => document.querySelector<HTMLTextAreaElement>(".prompt-card textarea")?.focus(), 0);
    } catch (error) {
      if (!handleExpiredSession(error)) setChatError(error instanceof Error ? error.message : "Pesan gagal diedit.");
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true); setChatError("");
    try {
      const added: Attachment[] = [];
      for (const file of Array.from(files)) {
        const form = new FormData(); form.append("file", file);
        const result = await apiRequest<Omit<Attachment, "preview">>("/api/attachments", { method: "POST", body: form });
        added.push({ ...result, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined });
      }
      setAttachments((current) => [...current, ...added]);
    } catch (error) { if (!handleExpiredSession(error)) setChatError(error instanceof Error ? error.message : "Lampiran gagal diproses."); }
    finally { setUploading(false); }
  }

  async function exportAnswer(message: ChatMessage, format: string) {
    setExportingId(message.id); setChatError("");
    try { await downloadApiFile("/api/files/generate", { format, title: "AZIZ AI - Jawaban", content: message.content }); }
    catch (error) { if (!handleExpiredSession(error)) setChatError(error instanceof Error ? error.message : "File gagal dibuat."); }
    finally { setExportingId(""); }
  }

  async function logout() {
    setAuthError("");
    try {
      await apiRequest<void>("/api/auth/logout", { method: "POST" });
      setSession(null);
      setConversations([]);
      setMessages([]);
      setConversationId(null);
      setChatStatus(null);
    } catch (error) {
      if (!handleExpiredSession(error)) setAuthError(error instanceof Error ? error.message : "Logout gagal. Hubungkan backend lalu coba lagi.");
    }
  }

  if (checkingSession) return <main className="auth-loading"><span className="brand-symbol"><Sparkles size={20} /></span><p>Memeriksa sesi AZIZ AI...</p></main>;

  if (!session) return <AuthScreen
    offline={backendOffline}
    initialError={authError}
    onAuthenticated={(user) => { setSession(user); setConversations([]); setMessages([]); setConversationId(null); setAuthError(""); setSessionExpired(false); setChatError(""); setBackendOffline(false); }}
  />;

  if (session.role === "USER" && session.account_status !== "ACTIVE") {
    const copy: Record<Exclude<AccountStatus, "ACTIVE">, { title: string; message: string }> = {
      PENDING: { title: "Akun menunggu persetujuan", message: "Permohonan akses Anda sedang ditinjau Owner. Chat AI terbuka setelah akun disetujui." },
      SUSPENDED: { title: "Akun ditangguhkan", message: "Akses chat sementara dihentikan. Hubungi Owner AZIZ AI untuk informasi lebih lanjut." },
      REJECTED: { title: "Permohonan akses ditolak", message: "Akun ini belum mendapat akses chat AI. Hubungi Owner jika Anda memerlukan peninjauan ulang." },
    };
    const statusCopy = copy[session.account_status];
    return <main className="account-status-page"><section className="account-status-card">
      <span className="brand-symbol"><ShieldCheck size={22} /></span><span className="welcome-kicker">STATUS AKUN AZIZ AI</span>
      <h1>{statusCopy.title}</h1><p>{statusCopy.message}</p><span className="status-email">{session.email}</span>
      {authError && <p className="form-error"><CircleAlert size={15} />{authError}</p>}
      <button className="auth-primary" onClick={logout}>Keluar</button>
    </section></main>;
  }

  const currentTitle = conversations.find((item) => item.id === conversationId)?.title || "Percakapan baru";
  const quotaBlocked = session.role === "USER" && Boolean(quota && !quota.is_unlimited && (quota.remaining ?? 0) <= 0);
  const displayMessages = messages.filter((message) => !(message.role === "assistant" && message.content.trim() === "Generasi dihentikan sebelum jawaban selesai."));

  return <main className={`workspace ${sidebarOpen ? "" : "sidebar-hidden"}`}>
    {sidebarOpen && <button className="mobile-scrim" aria-label="Tutup menu" onClick={() => setSidebarOpen(false)} />}
    <aside className="workspace-sidebar">
      <div className="sidebar-brand-row">
        <button className="brand-lockup" type="button" onClick={startNewConversation} aria-label="AZIZ AI beranda">
          <span className="brand-symbol"><Sparkles size={20} /></span><span>AZIZ <b>AI</b></span>
        </button>
        <button className="sidebar-icon mobile-close" aria-label="Tutup menu" onClick={() => setSidebarOpen(false)}><X size={19} /></button>
      </div>

      <button className="start-chat" onClick={startNewConversation}><Plus size={18} /><span>Percakapan baru</span></button>
      <div className="sidebar-nav">
        <button className="sidebar-nav-item" onClick={startNewConversation}><Compass size={17} /><span>Jelajahi AZIZ</span></button>
        <button className="sidebar-nav-item" onClick={startNewConversation}><Layers3 size={17} /><span>Ruang kerja</span></button>
        {session.role === "OWNER" && <Link className="sidebar-nav-item" href="/owner"><ShieldCheck size={17} /><span>Dashboard Owner</span></Link>}
      </div>

      <div className="history-section">
        <div className="section-heading"><span>Terakhir dibuka</span><span className="history-count">{conversations.length}</span></div>
        {conversations.length ? conversations.map((conversation) => <button className={`history-item ${conversation.id === conversationId ? "selected" : ""}`} key={conversation.id} onClick={() => openConversation(conversation)}><MessageSquare size={15} /><span>{conversation.title}</span></button>) : <p className="history-empty">Percakapan Anda akan muncul di sini.</p>}
        {chatError && !sessionExpired && <p className="history-error">{chatError}</p>}
      </div>

      <div className="sidebar-bottom">
        <div className="local-model-card"><span className={`model-status-dot ${chatStatus?.available ? "ready" : ""}`} /><div><strong>{displayModelName(chatStatus?.model)}</strong><small>{chatStatus?.available ? "Siap digunakan" : chatStatus?.message || (backendOffline ? "Backend tidak terhubung" : "Belum aktif")}</small></div><ChevronDown size={15} /></div>
        <div className="account-link"><span className="account-avatar">{session.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</span><span className="account-copy"><strong>{session.name}</strong><small>{session.role === "OWNER" ? "Owner" : "Pengguna"}</small></span><button className="logout-button" onClick={logout} aria-label="Keluar" title="Keluar"><LogOut size={16} /></button></div>
      </div>
    </aside>

    <section className="workspace-main">
      <header className="workspace-topbar">
        <div className="topbar-context"><button className="sidebar-toggle sidebar-icon" aria-label={sidebarOpen ? "Sembunyikan menu" : "Tampilkan menu"} onClick={() => setSidebarOpen((open) => !open)}><Menu size={19} /></button><span className="workspace-label">Workspace</span><span className="topbar-divider">/</span><strong>{currentTitle}</strong></div>
        <div className="topbar-actions"><span className={`preview-tag ${chatStatus?.available ? "model-ready-tag" : ""}`}><i />{chatStatus?.available ? displayModelName(chatStatus.model) : "Model belum aktif"}</span></div>
      </header>

      <div className={`chat-canvas ${displayMessages.length ? "has-messages" : ""}`} ref={chatCanvasRef} onScroll={trackChatScroll}>
        {displayMessages.length === 0 && !sending ? <div className="welcome-panel">
          <div className="welcome-orb"><Sparkles size={27} /></div><span className="welcome-kicker">RUANG KERJA AI PRIBADI</span>
          <h1>Selamat datang di AZIZ AI.<br /><span>Kita mulai dari mana?</span></h1><p>Tempat yang tenang untuk berpikir, belajar, dan mengembangkan ide.</p>
          <div className="prompt-suggestions">{promptIdeas.map((idea, index) => <button key={idea} onClick={() => setPrompt(idea)}><span>{index === 0 ? <BookOpen size={17} /> : index === 1 ? <Settings2 size={17} /> : <Sparkles size={17} />}</span>{idea}</button>)}</div>
        </div> : <div className="message-list" aria-live="polite">{displayMessages.map((message) => <article className={`workspace-message ${message.role}`} key={message.id}>
          {message.role === "assistant" && <span className="assistant-avatar"><Sparkles size={16} /></span>}
          <div className="message-content"><span>{message.role === "user" ? session.name : "AZIZ AI"}</span>
            {message.role === "assistant" ? <>
              {message.content ? <MarkdownContent content={message.content} /> : message.streaming ? <p className="thinking-indicator"><i /><i /><i /> {message.status || "Menyusun jawaban..."}</p> : null}
              {message.mode && <span className={`mode-badge ${message.mode}`}><i />{message.mode === "web_search" ? "Web Search" : "kreavziz1.0"}</span>}
              {message.sources && message.sources.length > 0 && <div className="message-sources"><strong>Sumber</strong><ul>{message.sources.map((source) => <li key={source.url}>{isSafeHttpUrl(source.url) ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || source.url}<span>{source.url}</span></a> : <span>{source.title}</span>}</li>)}</ul></div>}
              {message.completion_tokens != null && <small className="message-token-count">{message.prompt_tokens ?? 0} input · {message.completion_tokens} output token</small>}
              {!message.streaming && message.content && <div className="message-actions" aria-label="Aksi jawaban">
                <button type="button" onClick={() => void copyMessage(message)} title="Salin teks"><Copy size={14} />{copiedMessageId === message.id ? "Tersalin" : "Salin teks"}</button>
                <button type="button" onClick={() => { setPrompt("Tolong jelaskan lebih lanjut: "); document.querySelector<HTMLTextAreaElement>(".prompt-card textarea")?.focus(); }} title="Balas"><MessageSquare size={14} />Balas</button>
                <button type="button" onClick={() => setPrompt(message.content)} title="Kirim ke chat"><Send size={14} />Kirim ke chat</button>
                <button type="button" onClick={() => saveNote(message)} title="Simpan catatan"><BookOpen size={14} />{copiedMessageId === `note-${message.id}` ? "Tersimpan" : "Catatan"}</button>
                <button type="button" onClick={() => void shareMessage(message)} title="Bagikan"><Share2 size={14} />Bagikan</button>
                <button type="button" className={feedback[message.id] === "up" ? "selected" : ""} onClick={() => setFeedback((current) => ({ ...current, [message.id]: current[message.id] === "up" ? undefined : "up" }))} title="Jawaban membantu"><ThumbsUp size={14} /></button>
                <button type="button" className={feedback[message.id] === "down" ? "selected" : ""} onClick={() => setFeedback((current) => ({ ...current, [message.id]: current[message.id] === "down" ? undefined : "down" }))} title="Jawaban kurang membantu"><ThumbsDown size={14} /></button>
              </div>}
              {!message.streaming && message.content && <div className="message-export"><span>Simpan jawaban</span>{["pdf", "docx", "xlsx", "csv", "md", "txt"].map((format) => <button key={format} type="button" onClick={() => exportAnswer(message, format)} disabled={Boolean(exportingId)} title={`Unduh ${format.toUpperCase()}`}><Download size={12} />{format.toUpperCase()}</button>)}</div>}
            </> : <><p className="user-message-text">{message.content}</p><div className="message-actions user-actions">
              <button type="button" onClick={() => void copyMessage(message)} title="Salin pesan"><Copy size={14} />{copiedMessageId === message.id ? "Tersalin" : "Salin"}</button>
              <button type="button" onClick={() => void beginEdit(message)} title="Edit perintah"><Pencil size={14} />Edit</button>
            </div></>}
          </div>
        </article>)}
        </div>}
        {!pinnedToBottom && displayMessages.length > 0 && <button className="jump-latest" type="button" onClick={() => { autoScrollRef.current = true; setPinnedToBottom(true); scrollToLatest(); }}>Ke pesan terbaru ↓</button>}
      </div>

      <form className="prompt-dock" onSubmit={sendMessage}>
        {chatError && <div className="chat-error"><CircleAlert size={15} /><span>{chatError}</span>{sessionExpired && <button type="button" className="relogin-button" onClick={openRelogin}>Login kembali</button>}</div>}
        {session.role === "USER" && quota && <div className={`quota-indicator ${quotaBlocked ? "depleted" : ""}`}><Gauge size={14} />{quota.is_unlimited ? "Kuota tanpa batas" : quota.period_expired ? "Periode kuota berakhir" : `Kuota tersisa: ${new Intl.NumberFormat("id-ID").format(quota.remaining ?? 0)} token`}{quotaBlocked && <span>Hubungi Owner untuk pengaturan kuota.</span>}</div>}
        {attachments.length > 0 && <div className="attachment-tray">{attachments.map((item) => <div className="attachment-chip" key={item.id}>{item.preview ? <img src={item.preview} alt="Pratinjau lampiran" /> : <span className="attachment-file-icon">{item.filename.split(".").pop()?.toUpperCase()}</span>}<span title={item.filename}>{item.filename}<small>{item.extraction_notice || item.summary.slice(0, 90)}</small></span><button type="button" onClick={() => setAttachments((current) => current.filter((row) => { if (row.id === item.id && row.preview) URL.revokeObjectURL(row.preview); return row.id !== item.id; }))} aria-label={`Hapus ${item.filename}`}><X size={14} /></button></div>)}</div>}
        <div className="prompt-card">{editingMessageId && <div className="editing-prompt-banner">Mengedit pesan lama — kirim untuk membuat cabang percakapan baru.<button type="button" onClick={() => { setEditingMessageId(null); setPrompt(""); }}>Batal</button></div>}<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); }
        }} rows={2} placeholder={sessionExpired ? "Sesi berakhir. Login kembali untuk melanjutkan." : quotaBlocked ? "Kuota penggunaan AI Anda habis." : "Tanyakan sesuatu kepada AZIZ AI..."} aria-label="Tulis pesan" disabled={sending || quotaBlocked || sessionExpired} />
          <div className="prompt-toolbar"><div className="prompt-tools"><label className="mode-picker"><span>Mode</span><select value={mode} onChange={(event) => setMode(event.target.value as ChatMode)} disabled={sending} aria-label="Pilih mode AI"><option value="auto">Auto</option><option value="local">Local</option><option value="web_search">Web Search</option></select></label><span className="model-selector"><Sparkles size={15} /> {chatStatus?.available ? displayModelName(chatStatus.model) : "AI lokal"}<i>{chatStatus?.available ? "Siap" : "Tidak aktif"}</i></span><label className={`attach-button ${uploading ? "busy" : ""}`} title="Lampirkan file"><Plus size={15} />{uploading ? "Membaca..." : "Lampirkan"}<input type="file" multiple accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp" onChange={(event) => { void uploadFiles(event.target.files); event.currentTarget.value = ""; }} disabled={sending || uploading || quotaBlocked || sessionExpired} /></label></div>
            {sending ? <button className="submit-prompt stop-prompt" type="button" onClick={stopGenerating} aria-label="Hentikan jawaban"><span>■</span></button> : <button className="submit-prompt" type="submit" disabled={uploading || (!prompt.trim() && !attachments.length) || quotaBlocked || sessionExpired} aria-label="Kirim pesan"><ArrowUp size={20} /></button>}
          </div>
        </div>
        <p className="prompt-disclaimer">AZIZ AI dapat membuat kesalahan. Periksa informasi penting.</p>
      </form>
    </section>
  </main>;
}

function isSafeHttpUrl(value?: string) {
  if (!value) return false;
  try { return ["https:", "http:"].includes(new URL(value).protocol); }
  catch { return false; }
}

const markdownComponents: Components = {
  a: ({ href, children }) => isSafeHttpUrl(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>,
  table: ({ children }) => <div className="markdown-table-wrap"><table>{children}</table></div>,
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  img: ({ alt }) => <span className="markdown-image-placeholder">[Gambar: {alt || "tanpa deskripsi"}]</span>,
};

function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const source = Children.toArray(children).map((child) =>
    isValidElement<{ children?: ReactNode }>(child) ? Children.toArray(child.props.children).join("") : "",
  ).join("");
  return <div className="markdown-code-wrap"><button type="button" className="copy-code-button" onClick={async () => {
    try { await navigator.clipboard.writeText(source); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }
    catch { /* Clipboard permissions vary by browser; answer-level copy remains available. */ }
  }}><Copy size={12} />{copied ? "Tersalin" : "Salin kode"}</button><pre className="markdown-code-block">{children}</pre></div>;
}

function MarkdownContent({ content }: { content: string }) {
  return <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeSanitize, rehypeKatex]} components={markdownComponents}>{content}</ReactMarkdown></div>;
}

function GoogleMark() {
  return <span className="google-mark" aria-hidden="true">G</span>;
}

function AuthScreen({ offline, initialError, onAuthenticated }: { offline: boolean; initialError: string; onAuthenticated: (user: SessionUser) => void }) {
  const [registerMode, setRegisterMode] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const user = await apiRequest<SessionUser>(registerMode ? "/api/auth/register" : "/api/auth/login", {
        method: "POST", body: JSON.stringify(registerMode ? { name, email, password } : { email, password }),
      });
      onAuthenticated(user);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Permintaan gagal. Coba lagi."); }
    finally { setBusy(false); }
  }

  return <main className="auth-page"><section className="auth-card">
    <span className="brand-symbol"><Sparkles size={22} /></span><span className="welcome-kicker">AZIZ AI · WORKSPACE</span>
    <h1>{registerMode ? "Buat akun AZIZ AI" : "Masuk ke AZIZ AI"}</h1><p>{registerMode ? "Akun baru akan menunggu persetujuan Owner sebelum chat tersedia." : "Masuk dengan email dan password akun Anda."}</p>
    {(offline || error) && <div className="form-error"><CircleAlert size={15} />{error || "Backend belum terhubung. Jalankan FastAPI lalu coba lagi."}</div>}
    <form className="auth-form" onSubmit={submit}>
      {registerMode && <label>Nama<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={120} required /></label>}
      <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></label>
      <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={registerMode ? "new-password" : "current-password"} minLength={registerMode ? 12 : 1} maxLength={128} required />{registerMode && <small>Minimal 12 karakter, huruf besar/kecil, angka, dan simbol.</small>}</label>
      <button className="auth-primary" disabled={busy || offline}>{busy ? "Memproses..." : registerMode ? "Daftar" : "Masuk"}</button>
    </form>
    {!registerMode && <><div className="auth-divider"><span>atau</span></div><a className="google-login-button" href={apiUrl("/api/auth/google/login")}><GoogleMark />Masuk dengan Google</a></>}
    <button className="auth-mode-switch" onClick={() => { setRegisterMode((current) => !current); setError(""); }}>{registerMode ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}</button>
  </section></main>;
}
