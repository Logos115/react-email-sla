import { useEffect, useMemo, useState } from "react";
import "./App.css";

const STATUSES = [
  { key: "NEW", title: "New" },
  { key: "AWAITING_REPLY", title: "Awaiting Reply" },
  { key: "OVERDUE", title: "Overdue" },
  { key: "REPLIED", title: "Replied" },
];

async function apiGet(path) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json();
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString();
}

function hoursSince(iso) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  return ms / (1000 * 60 * 60);
}

function Badge({ children }) {
  return <span className="badge">{children}</span>;
}

function ThreadCard({ t }) {
  const ageHrs = hoursSince(t.lastInboundAt);
  return (
    <div className="card">
      <div className="cardTitle">{t.subject || "(no subject)"}</div>

      <div className="meta">
        <div><span className="label">Assigned:</span> {t.assignedToEmail || "—"}</div>
        <div><span className="label">Last inbound:</span> {formatDate(t.lastInboundAt)}</div>
        <div><span className="label">Last outbound:</span> {formatDate(t.lastOutboundAt)}</div>
      </div>

      <div className="row">
        <Badge>Conv: {t.conversationId?.slice(0, 10)}…</Badge>
        {ageHrs != null && <Badge>Age: {ageHrs.toFixed(1)}h</Badge>}
      </div>
    </div>
  );
}

export default function App() {
  const [stats, setStats] = useState({ NEW: 0, AWAITING_REPLY: 0, OVERDUE: 0, REPLIED: 0 });
  const [threadsByStatus, setThreadsByStatus] = useState({
    NEW: [],
    AWAITING_REPLY: [],
    OVERDUE: [],
    REPLIED: [],
  });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threadsByStatus;

    const next = {};
    for (const s of Object.keys(threadsByStatus)) {
      next[s] = threadsByStatus[s].filter((t) => {
        const hay = [
          t.subject,
          t.conversationId,
          t.assignedToEmail,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }
    return next;
  }, [threadsByStatus, search]);

  async function loadAll() {
    setErr("");
    try {
      const s = await apiGet("/api/stats");
      setStats(s);

      // fetch each column
      const results = await Promise.all(
        STATUSES.map(({ key }) => apiGet(`/api/threads?status=${encodeURIComponent(key)}`))
      );

      const next = {};
      STATUSES.forEach(({ key }, i) => (next[key] = results[i] || []));
      setThreadsByStatus(next);
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("connected", () => setLive(true));
    es.addEventListener("refresh", () => loadAll());
    es.onerror = () => {
      setLive(false);
      es.close();
    };
    return () => es.close();
  }, []);

  useEffect(() => {
    if (live) return;
    const id = setInterval(loadAll, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <div className="title">Email SLA Dashboard</div>
          <div className="subtitle">Shared mailbox thread tracking</div>
        </div>

        <div className="controls">
          <input
            className="input"
            placeholder="Search subject / conversationId / assignee…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {live && <span className="live">● Live</span>}

          <button className="btn" onClick={loadAll}>
            Refresh now
          </button>
        </div>
      </header>

      {err && (
        <div className="error">
          <b>Error:</b> {err}
        </div>
      )}

      {loading ? (
        <div className="loading">Loading…</div>
      ) : (
        <div className="board">
          {STATUSES.map(({ key, title }) => (
            <div key={key} className="col">
              <div className="colHeader">
                <div className="colTitle">{title}</div>
                <div className="count">{stats[key] ?? 0}</div>
              </div>

              <div className="colBody">
                {(filtered[key] || []).map((t) => (
                  <ThreadCard key={t.id} t={t} />
                ))}

                {(filtered[key] || []).length === 0 && (
                  <div className="empty">No threads</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
