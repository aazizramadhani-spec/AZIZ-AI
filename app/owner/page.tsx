"use client";

import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ApiError, apiRequest } from "@/app/lib/api";
import {
  ArrowLeft, Check, CircleAlert, Clock3, LogOut, RefreshCw, Search,
  LayoutDashboard, ShieldCheck, Sparkles, Users, Wallet, X,
} from "lucide-react";

type User = {
  id: string; name: string; email: string; role: "OWNER" | "USER";
  account_status: "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED";
  quota: { quota_limit: number | null; quota_used: number; remaining: number | null; is_unlimited: boolean; period_start: string | null; period_end: string | null; period_expired: boolean } | null;
};
type Overview = { total_users: number; active_users: number; pending_users: number; suspended_users: number; quota_used: number; quota_limit: number };
type SessionUser = { name: string; email: string; role: string };
type Gate = "checking" | "login" | "owner" | "forbidden" | "offline";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

const statusLabels: Record<User["account_status"], string> = {
  PENDING: "Menunggu", ACTIVE: "Aktif", REJECTED: "Ditolak", SUSPENDED: "Ditangguhkan",
};

function number(value: number | null | undefined) {
  return new Intl.NumberFormat("id-ID").format(value ?? 0);
}

export default function OwnerDashboard() {
  const [gate, setGate] = useState<Gate>("checking");
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [view, setView] = useState<"overview" | "users" | "quotas">("overview");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<User | null>(null);
  const [quotaLimit, setQuotaLimit] = useState("");
  const [unlimited, setUnlimited] = useState(false);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");

  const loadDashboard = useCallback(async () => {
    const [me, summary, people] = await Promise.all([
      apiRequest<SessionUser>("/api/auth/me"),
      apiRequest<Overview>("/api/owner/overview"),
      apiRequest<User[]>("/api/owner/users?limit=100"),
    ]);
    setSessionUser(me);
    if (me.role !== "OWNER") { setGate("forbidden"); return; }
    setOverview(summary);
    setUsers(people);
    setGate("owner");
    setError("");
  }, []);

  useEffect(() => {
    let mounted = true;
    apiRequest<SessionUser>("/api/auth/me")
      .then(async (me) => {
        if (!mounted) return;
        setSessionUser(me);
        if (me.role !== "OWNER") { setGate("forbidden"); return; }
        await loadDashboard();
      })
      .catch((cause: unknown) => {
        if (!mounted) return;
        if (cause instanceof ApiError && cause.status === 401) { setGate("login"); return; }
        if (cause instanceof ApiError && cause.status === 403) { setGate("forbidden"); return; }
        setError(cause instanceof Error ? cause.message : "Backend belum dapat dihubungi.");
        setGate("offline");
      });
    return () => { mounted = false; };
  }, [loadDashboard]);

  async function changeStatus(user: User, account_status: User["account_status"]) {
    setBusy(true); setError("");
    try {
      await apiRequest(`/api/owner/users/${user.id}/status`, { method: "PATCH", body: JSON.stringify({ account_status }) });
      await loadDashboard();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Status pengguna gagal diperbarui."); }
    finally { setBusy(false); }
  }

  function openQuota(user: User) {
    setSelected(user);
    setQuotaLimit(user.quota?.quota_limit == null ? "" : String(user.quota.quota_limit));
    setUnlimited(Boolean(user.quota?.is_unlimited));
    setPeriodStart(user.quota?.period_start ? new Date(user.quota.period_start).toISOString().slice(0, 16) : "");
    setPeriodEnd(user.quota?.period_end ? new Date(user.quota.period_end).toISOString().slice(0, 16) : "");
  }

  async function saveQuota(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true); setError("");
    try {
      await apiRequest(`/api/owner/users/${selected.id}/quota`, {
        method: "PATCH",
        body: JSON.stringify({
          quota_limit: unlimited ? null : Number(quotaLimit),
          is_unlimited: unlimited,
          period_start: periodStart ? new Date(periodStart).toISOString() : null,
          period_end: periodEnd ? new Date(periodEnd).toISOString() : null,
        }),
      });
      setSelected(null);
      await loadDashboard();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Kuota gagal diperbarui."); }
    finally { setBusy(false); }
  }

  async function logout() {
    setError("");
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      setSessionUser(null);
      setGate("login");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Logout gagal. Pastikan backend terhubung, lalu coba lagi.");
    }
  }

  const visibleUsers = useMemo(() => users.filter((user) => {
    const matchesFilter = filter === "ALL" || user.account_status === filter;
    const search = query.toLowerCase().trim();
    return matchesFilter && (!search || user.name.toLowerCase().includes(search) || user.email.toLowerCase().includes(search));
  }), [users, filter, query]);

  if (gate !== "owner") {
    return <main className="owner-gate">
      <section className="owner-gate-card">
        <Link className="gate-back" href="/"><ArrowLeft size={17} /> Kembali ke AZIZ AI</Link>
        <div className="owner-gate-logo"><ShieldCheck size={23} /></div>
        <span className="owner-kicker">AZIZ AI · OWNER</span>
        <h1>{gate === "offline" ? "Backend belum tersambung" : gate === "forbidden" ? "Akses Owner diperlukan" : gate === "checking" ? "Memeriksa sesi..." : "Masuk ke dashboard Owner"}</h1>
        <p>{gate === "offline" ? (error || `FastAPI belum merespons di ${API_BASE}. Jalankan backend untuk membuka dashboard.`) : gate === "forbidden" ? "Akun ini tidak memiliki akses ke dashboard Owner." : "Masuk melalui halaman utama. Dashboard ini tersedia untuk akun dengan akses Owner."}</p>
        {gate === "login" && <Link className="owner-primary owner-login-link" href="/">Masuk melalui login AZIZ AI</Link>}
        {gate === "offline" && <button className="owner-primary" onClick={() => { setGate("checking"); loadDashboard().catch(() => setGate("offline")); }}><RefreshCw size={16} /> Coba lagi</button>}
      </section>
    </main>;
  }

  return <main className="owner-shell">
    <aside className="owner-sidebar">
      <Link className="brand-lockup" href="/"><span className="brand-symbol"><Sparkles size={20} /></span><span>AZIZ <b>AI</b></span></Link>
      <div className="owner-side-label">ADMINISTRASI</div>
      <button className={`owner-nav ${view === "overview" ? "active" : ""}`} aria-current={view === "overview" ? "page" : undefined} onClick={() => setView("overview")}><LayoutDashboard size={17} /> Ringkasan</button>
      <button className={`owner-nav ${view === "users" ? "active" : ""}`} aria-current={view === "users" ? "page" : undefined} onClick={() => setView("users")}><Users size={17} /> Pengguna <span>{overview?.pending_users ?? 0}</span></button>
      <button className={`owner-nav ${view === "quotas" ? "active" : ""}`} aria-current={view === "quotas" ? "page" : undefined} onClick={() => setView("quotas")}><Wallet size={17} /> Kuota</button>
      <div className="owner-sidebar-bottom">
        <div className="owner-session"><span className="account-avatar">AZ</span><div><strong>{sessionUser?.name}</strong><small>Owner</small></div><button aria-label="Keluar" onClick={logout}><LogOut size={16} /></button></div>
      </div>
    </aside>

    <section className="owner-main">
      <header className="owner-topbar"><div><span>AZIZ AI</span><b>/</b><strong>Dashboard Owner</strong></div><button onClick={() => { loadDashboard().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Pembaruan gagal.")); }}><RefreshCw size={16} /> Segarkan</button></header>
      <div className="owner-content" id="overview">
        <div className="owner-page-heading"><div><span className="owner-kicker">OWNER CONTROL CENTER</span><h1>{view === "overview" ? "Ringkasan sistem" : view === "users" ? "Manajemen pengguna" : "Manajemen kuota"}</h1><p>{view === "overview" ? "Pantau akun, permohonan akses, dan penggunaan kuota." : view === "users" ? "Tinjau permohonan dan kelola status akun." : "Atur batas dan periode penggunaan setiap pengguna."}</p></div><span className="owner-live"><i /> Terhubung ke API</span></div>
        {error && <div className="owner-error owner-inline-error"><CircleAlert size={16} />{error}</div>}
        {view === "overview" && <div className="owner-stat-grid">
          <Stat icon={<Users size={18} />} label="Total pengguna" value={number(overview?.total_users)} tone="violet" />
          <Stat icon={<ShieldCheck size={18} />} label="Pengguna aktif" value={number(overview?.active_users)} tone="green" />
          <Stat icon={<Clock3 size={18} />} label="Menunggu approval" value={number(overview?.pending_users)} tone="amber" />
          <Stat icon={<Wallet size={18} />} label="Unit terpakai" value={number(overview?.quota_used)} tone="blue" />
        </div>}
        {view !== "quotas" && <section className="owner-panel" id="users">
          <div className="owner-panel-heading"><div><h2>Pengguna</h2><p>Approval, status akun, dan kebijakan kuota.</p></div><label className="owner-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau email" /></label></div>
          {view === "users" && <div className="owner-filter-row">{[["ALL", "Semua"], ["PENDING", "Menunggu"], ["ACTIVE", "Aktif"], ["SUSPENDED", "Ditangguhkan"], ["REJECTED", "Ditolak"]].map(([key, label]) => <button key={key} className={filter === key ? "selected" : ""} onClick={() => setFilter(key)}>{label}{key === "PENDING" && overview?.pending_users ? <span>{overview.pending_users}</span> : null}</button>)}</div>}
          <div className="owner-table-scroll"><table className="owner-table"><thead><tr><th>PENGGUNA</th><th>STATUS</th><th>KUOTA</th><th>PERIODE</th><th>AKSI</th></tr></thead><tbody>
            {visibleUsers.map((user) => <tr key={user.id}>
              <td><div className="owner-user-cell"><span className="user-initials">{user.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small></span></div></td>
              <td><span className={`account-status ${user.account_status.toLowerCase()}`}><i />{statusLabels[user.account_status]}</span></td>
              <td><strong>{user.quota?.is_unlimited ? "Unlimited" : `${number(user.quota?.quota_used)} / ${number(user.quota?.quota_limit)}`}</strong></td>
              <td>{user.quota?.period_end ? new Date(user.quota.period_end).toLocaleDateString("id-ID") : "Tanpa periode"}</td>
              <td><div className="owner-row-actions">
                {user.account_status === "PENDING" ? <><button className="approve-user" disabled={busy} onClick={() => changeStatus(user, "ACTIVE")}><Check size={14} /> Setujui</button><button className="reject-user" disabled={busy} onClick={() => changeStatus(user, "REJECTED")}>Tolak</button></> : user.account_status === "ACTIVE" ? <button className="quiet-action" disabled={busy} onClick={() => changeStatus(user, "SUSPENDED")}>Tangguhkan</button> : <button className="quiet-action" disabled={busy} onClick={() => changeStatus(user, "ACTIVE")}>Aktifkan</button>}
                {view === "users" && <button className="quiet-action" disabled={busy} onClick={() => { setView("quotas"); openQuota(user); }}>Kuota</button>}
              </div></td>
            </tr>)}
            {visibleUsers.length === 0 && <tr><td className="owner-empty" colSpan={5}>Belum ada pengguna pada filter ini.</td></tr>}
          </tbody></table></div>
          <div className="owner-panel-footer">Data ditampilkan dari API AZIZ AI · {users.length} akun</div>
        </section>}
        {view === "quotas" && <section className="owner-panel quota-management-panel">
          <div className="owner-panel-heading"><div><h2>Kuota pengguna</h2><p>Batas, penggunaan aktual, dan periode akses.</p></div></div>
          <div className="quota-management-list">{users.map((user) => <article key={user.id} className="quota-management-row">
            <div className="quota-management-user"><span className="user-initials">{user.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small></span></div>
            <div className="quota-management-info"><strong>{user.quota?.is_unlimited ? "Unlimited" : `${number(user.quota?.quota_used)} / ${number(user.quota?.quota_limit)} unit`}</strong><small>{user.quota?.period_end ? `Berlaku sampai ${new Date(user.quota.period_end).toLocaleDateString("id-ID")}` : "Periode tidak dibatasi"}</small></div>
            <button className="quiet-action" disabled={busy} onClick={() => openQuota(user)}>Ubah kuota</button>
          </article>)}</div>
        </section>}
      </div>
    </section>

    {selected && <div className="owner-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
      <form className="owner-modal" onSubmit={saveQuota}>
        <div className="owner-modal-heading"><div><span className="owner-kicker">PENGELOLAAN KUOTA</span><h2>{selected.name}</h2><p>{selected.email}</p></div><button type="button" onClick={() => setSelected(null)} aria-label="Tutup"><X size={19} /></button></div>
        <label className="quota-unlimited"><input type="checkbox" checked={unlimited} onChange={(event) => setUnlimited(event.target.checked)} /><span><strong>Akses unlimited</strong><small>Tetap mengikuti periode yang ditentukan.</small></span></label>
        {!unlimited && <label className="quota-field">Batas penggunaan<input type="number" min="0" step="1" value={quotaLimit} onChange={(event) => setQuotaLimit(event.target.value)} required /><small>Penggunaan tercatat: {number(selected.quota?.quota_used)} unit</small></label>}
        <div className="quota-period-fields"><label className="quota-field">Mulai periode<input type="datetime-local" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></label><label className="quota-field">Akhir periode<input type="datetime-local" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></label></div>
        {error && <div className="owner-error"><CircleAlert size={16} />{error}</div>}
        <div className="owner-modal-actions"><button type="button" className="owner-secondary" onClick={() => setSelected(null)}>Batal</button><button className="owner-primary" disabled={busy}>Simpan kuota</button></div>
      </form>
    </div>}
  </main>;
}

function Stat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone: string }) {
  return <article className="owner-stat-card"><span className={`stat-symbol ${tone}`}>{icon}</span><span className="stat-label">{label}</span><strong>{value}</strong></article>;
}
