import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { EmptyState, SkeletonList } from "./ui";
import StarRating, { formatCompactINR, formatINR } from "./StarRating";
import ContractorPerformance from "./ContractorPerformance";
import "../styles/Analytics.css";

const TIER_CLASS = {
    "Top Rated": "an-tier-top",
    Reliable: "an-tier-reliable",
    Average: "an-tier-average",
    "Needs Attention": "an-tier-low",
    New: "an-tier-new",
};

export default function ContractorRankings({ refreshKey = 0 }) {
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [selectedId, setSelectedId] = useState(null);

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const data = await api("/api/contractors/rankings");
            setRows(Array.isArray(data) ? data : []);
            setError("");
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load, refreshKey]);

    const topPicks = useMemo(() => rows.filter((r) => r.recommended).slice(0, 3), [rows]);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter((r) =>
            [r.name, r.email, r.tier, r.aiReason].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))
        );
    }, [rows, search]);

    const selected = rows.find((r) => r.id === selectedId);

    return (
        <section className="cp-panel">
            <div className="an-wrap">
                <div className="an-toolbar">
                    <div>
                        <div className="cp-eyebrow">Ratings, workload & AI picks</div>
                        <h2 style={{ margin: "2px 0 0", fontSize: 21, fontWeight: 800 }}>Contractor Performance</h2>
                    </div>
                    <input
                        className="cp-input"
                        style={{ maxWidth: 250, padding: "7px 11px", fontSize: 13 }}
                        placeholder="Search contractor…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>

                {error && (
                    <div className="cp-error">
                        {error} <button className="cp-btn cp-btn-sm cp-btn-ghost" onClick={load}>Retry</button>
                    </div>
                )}

                {loading && !rows.length ? (
                    <SkeletonList rows={4} />
                ) : rows.length === 0 ? (
                    <EmptyState icon="users" title="No contractors registered yet">
                        Contractors will appear here once accounts exist.
                    </EmptyState>
                ) : (
                    <>
                        {/* Top Recommended AI Picks */}
                        {topPicks.length > 0 && (
                            <div className="an-card" style={{ background: "linear-gradient(180deg, #f0fdfa 0%, #fff 60%)", borderColor: "#99f6e4" }}>
                                <div className="an-card-head">
                                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        <span className="ai-badge">✦ Top Recommended</span>
                                        <h3 style={{ margin: 0 }}>Best contractors to assign right now</h3>
                                    </div>
                                    <span>Ranked by citizen 5-star rating, SLA, experience & active load</span>
                                </div>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 12 }}>
                                    {topPicks.map((c, idx) => (
                                        <div
                                            key={c.id}
                                            style={{
                                                background: "#fff",
                                                border: idx === 0 ? "2px solid #0f766e" : "1px solid #cbd5e1",
                                                borderRadius: 12,
                                                padding: "13px 14px",
                                                display: "flex",
                                                flexDirection: "column",
                                                gap: 7,
                                            }}
                                        >
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                    <span className="an-code">#{idx + 1}</span>
                                                    <b style={{ fontSize: 14.5 }}>{c.name}</b>
                                                </div>
                                                <span className={`an-tier ${TIER_CLASS[c.tier] || "an-tier-new"}`}>{c.tier}</span>
                                            </div>
                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                                {c.averageRating != null ? (
                                                    <StarRating value={c.averageRating} size="sm" showValue />
                                                ) : (
                                                    <span className="cp-muted" style={{ fontSize: 12 }}>No ratings yet</span>
                                                )}
                                                <span style={{ fontSize: 11.5, fontWeight: 800, color: "#0f766e" }}>
                                                    AI Score {Math.round(c.score)}/100
                                                </span>
                                            </div>
                                            <p style={{ margin: 0, fontSize: 12.2, color: "#334155", lineHeight: 1.4 }}>
                                                {c.aiReason}
                                            </p>
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto", paddingTop: 4 }}>
                                                <span className="cp-muted" style={{ fontSize: 11.5 }}>
                                                    {c.resolvedCount} solved · {c.activeCount} active
                                                </span>
                                                <button
                                                    className="cp-btn cp-btn-sm cp-btn-ghost"
                                                    onClick={() => setSelectedId(selectedId === c.id ? null : c.id)}
                                                >
                                                    {selectedId === c.id ? "Hide details" : "View history"}
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Full Leaderboard Table */}
                        <div className="an-card">
                            <div className="an-card-head">
                                <h3>All Contractors ({filtered.length})</h3>
                                <span>Click View to inspect 5-star breakdown, trend & budget history</span>
                            </div>
                            <div className="an-table-wrap">
                                <table className="an-table">
                                    <thead>
                                        <tr>
                                            <th>Rank</th>
                                            <th>Contractor</th>
                                            <th>Citizen Rating</th>
                                            <th>Solved / Active</th>
                                            <th>On-time SLA</th>
                                            <th>Budget Handled</th>
                                            <th>AI Analysis</th>
                                            <th />
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.map((c) => (
                                            <tr key={c.id} style={selectedId === c.id ? { background: "#f0fdfa" } : undefined}>
                                                <td>
                                                    <span className="an-code">#{c.rank}</span>
                                                </td>
                                                <td>
                                                    <b>{c.name}</b>{" "}
                                                    {c.recommended && <span className="an-tier an-tier-top" style={{ marginLeft: 4 }}>Top</span>}
                                                    <div className="an-kpi-sub">{c.tier} · Score {Math.round(c.score)}</div>
                                                </td>
                                                <td>
                                                    {c.averageRating != null ? (
                                                        <div>
                                                            <StarRating value={c.averageRating} size="sm" showValue />
                                                            <div className="an-kpi-sub">{c.ratedCount} review{c.ratedCount === 1 ? "" : "s"}</div>
                                                        </div>
                                                    ) : (
                                                        <span className="cp-muted" style={{ fontSize: 12 }}>Unrated</span>
                                                    )}
                                                </td>
                                                <td>
                                                    <b>{c.resolvedCount}</b> solved · {c.activeCount} active
                                                    {c.overdueCount > 0 && (
                                                        <div style={{ color: "#dc2626", fontSize: 11.5, fontWeight: 700 }}>
                                                            {c.overdueCount} overdue
                                                        </div>
                                                    )}
                                                </td>
                                                <td>{c.onTimeRate != null ? `${c.onTimeRate}%` : "—"}</td>
                                                <td className="an-money" title={formatINR(c.totalBudget)}>
                                                    {formatCompactINR(c.totalBudget)}
                                                </td>
                                                <td style={{ maxWidth: 270, fontSize: 12, color: "#475569", lineHeight: 1.38 }}>
                                                    {c.aiReason}
                                                </td>
                                                <td>
                                                    <button
                                                        className="cp-btn cp-btn-sm cp-btn-ghost"
                                                        onClick={() => setSelectedId(selectedId === c.id ? null : c.id)}
                                                    >
                                                        {selectedId === c.id ? "Close" : "View"}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Drill-down contractor detail panel */}
                        {selected && (
                            <div className="an-card" style={{ borderColor: "#0f766e", padding: 0, overflow: "hidden" }}>
                                <div className="an-card-head" style={{ padding: "14px 18px", background: "#f0fdfa", borderBottom: "1px solid #99f6e4" }}>
                                    <div>
                                        <span className="cp-eyebrow">Detailed contractor report</span>
                                        <h3 style={{ margin: 0 }}>{selected.name} — Performance & History</h3>
                                    </div>
                                    <button className="cp-btn cp-btn-sm cp-btn-ghost" onClick={() => setSelectedId(null)}>Close</button>
                                </div>
                                <ContractorPerformance mode="PERFORMANCE" contractorId={selected.id} refreshKey={refreshKey} />
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
