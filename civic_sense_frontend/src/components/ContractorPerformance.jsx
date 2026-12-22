import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { csv } from "../lib/performance";
import { shortAddress } from "../lib/format";
import { EmptyState, SkeletonList } from "./ui";
import StarRating, { formatCompactINR, formatINR } from "./StarRating";
import "../styles/Analytics.css";

const TIER_CLASS = {
    "Top Rated": "an-tier-top",
    Reliable: "an-tier-reliable",
    Average: "an-tier-average",
    "Needs Attention": "an-tier-low",
    New: "an-tier-new",
};

function fmtDate(val) {
    if (!val) return "—";
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export default function ContractorPerformance({ mode = "PERFORMANCE", contractorId = null, refreshKey = 0 }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [ratingFilter, setRatingFilter] = useState("ALL");

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const url = contractorId
                ? `/api/contractor/performance?contractorId=${contractorId}`
                : "/api/contractor/performance";
            const res = await api(url);
            setData(res);
            setError("");
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [contractorId]);

    useEffect(() => {
        load();
    }, [load, refreshKey]);

    const filteredHistory = useMemo(() => {
        const list = data?.history || [];
        const q = search.trim().toLowerCase();
        return list.filter((item) => {
            if (ratingFilter === "UNRATED" && item.rating) return false;
            if (["5", "4", "3", "2", "1"].includes(ratingFilter) && Math.round(item.rating || 0) !== Number(ratingFilter)) return false;
            if (!q) return true;
            return [item.code, item.category, item.address, item.description]
                .filter(Boolean)
                .some((v) => String(v).toLowerCase().includes(q));
        });
    }, [data, search, ratingFilter]);

    if (loading) return <div className="an-wrap"><SkeletonList rows={3} /></div>;
    if (error) return (
        <div className="an-wrap">
            <div className="cp-error">{error} <button className="cp-btn cp-btn-sm cp-btn-ghost" onClick={load}>Retry</button></div>
        </div>
    );
    if (!data) return null;

    const exportHistory = () => {
        const rows = [
            ["Code", "Category", "Location", "Severity", "Resolved On", "Budget (INR)", "Citizen Rating / 5", "Reports"],
            ...filteredHistory.map((h) => [
                h.code,
                h.category,
                h.address || "",
                h.severityLevel || "",
                fmtDate(h.resolvedAt),
                h.budget ?? 0,
                h.rating ?? "Unrated",
                h.reportCount ?? 1,
            ]),
        ];
        const link = document.createElement("a");
        link.href = "data:text/csv;charset=utf-8,%EF%BB%BF" + encodeURIComponent(csv(rows));
        link.download = `contractor-history-${data.contractorId}.csv`;
        link.click();
    };

    const maxDist = Math.max(1, ...Object.values(data.ratingDistribution || {}));

    return (
        <div className="an-wrap">
            {/* Shared KPI strip */}
            <div className="an-kpis">
                <div className="an-kpi tone-amber">
                    <span className="an-kpi-label">Citizen rating</span>
                    <span className="an-kpi-value">
                        {data.averageRating != null ? `${Number(data.averageRating).toFixed(2)}` : "—"}
                        <span className={`an-tier ${TIER_CLASS[data.tier] || "an-tier-new"}`}>{data.tier}</span>
                    </span>
                    <span className="an-kpi-sub">
                        <StarRating value={data.averageRating || 0} size="sm" /> · {data.ratedCount} review{data.ratedCount === 1 ? "" : "s"}
                    </span>
                </div>
                <div className="an-kpi tone-green">
                    <span className="an-kpi-label">Problems solved</span>
                    <span className="an-kpi-value">{data.resolvedCount}</span>
                    <span className="an-kpi-sub">of {data.totalAssigned} total assigned</span>
                </div>
                <div className="an-kpi tone-teal">
                    <span className="an-kpi-label">Budget on solved</span>
                    <span className="an-kpi-value">{formatCompactINR(data.resolvedBudget)}</span>
                    <span className="an-kpi-sub">{formatINR(data.totalBudget)} total allotted</span>
                </div>
                <div className="an-kpi tone-blue">
                    <span className="an-kpi-label">On-time SLA</span>
                    <span className="an-kpi-value">{data.onTimeRate != null ? `${data.onTimeRate}%` : "—"}</span>
                    <span className="an-kpi-sub">
                        {data.avgResolutionHours != null ? `Avg ${data.avgResolutionHours}h to resolve` : "Awaiting completed jobs"}
                    </span>
                </div>
            </div>

            {mode === "PERFORMANCE" && (
                <div className="an-grid-2">
                    {/* Citizen 5-star rating breakdown */}
                    <div className="an-card">
                        <div className="an-card-head">
                            <h3>Citizen 5-star rating breakdown</h3>
                            <span>Based on solved problems</span>
                        </div>
                        <div className="an-rating-hero">
                            <div className="an-rating-big">
                                <strong>{data.averageRating != null ? Number(data.averageRating).toFixed(1) : "0.0"}</strong>
                                <StarRating value={data.averageRating || 0} size="sm" />
                                <div className="an-kpi-sub" style={{ marginTop: 4 }}>{data.ratedCount} rating{data.ratedCount === 1 ? "" : "s"}</div>
                            </div>
                            <div className="an-dist">
                                {[5, 4, 3, 2, 1].map((star) => {
                                    const count = data.ratingDistribution?.[star] || 0;
                                    const pct = data.ratedCount ? Math.round((count / data.ratedCount) * 100) : 0;
                                    return (
                                        <div className="an-dist-row" key={star}>
                                            <span>{star} ★</span>
                                            <div className="an-track">
                                                <div className="an-fill an-fill-amber" style={{ width: `${(count / maxDist) * 100}%` }} />
                                            </div>
                                            <span style={{ textAlign: "right" }}>{count} ({pct}%)</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                        <p className="cp-muted" style={{ fontSize: 12, margin: 0 }}>
                            Citizens rate your work from 1 to 5 stars after an officer resolves a complaint.
                            Maintain 4.5+ stars to earn the <b>Top Rated</b> tier.
                        </p>
                    </div>

                    {/* 6-month trend chart */}
                    <div className="an-card">
                        <div className="an-card-head">
                            <h3>6-month performance trend</h3>
                            <span>Solved jobs & average rating</span>
                        </div>
                        <TrendChart trend={data.trend || []} />
                    </div>
                </div>
            )}

            {/* Solved problems & budget history (always shown on HISTORY, compact preview on PERFORMANCE) */}
            <div className="an-card">
                <div className="an-card-head">
                    <h3>Solved problems & budget history ({filteredHistory.length})</h3>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <input
                            className="cp-input"
                            style={{ maxWidth: 210, padding: "6px 10px", fontSize: 12.5 }}
                            placeholder="Search code, issue, area…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <select
                            className="cp-select"
                            style={{ padding: "6px 10px", fontSize: 12.5 }}
                            value={ratingFilter}
                            onChange={(e) => setRatingFilter(e.target.value)}
                        >
                            <option value="ALL">All ratings</option>
                            {[5, 4, 3, 2, 1].map((s) => <option key={s} value={s}>{s} star{s === 1 ? "" : "s"}</option>)}
                            <option value="UNRATED">Unrated</option>
                        </select>
                        {filteredHistory.length > 0 && (
                            <button className="cp-btn cp-btn-sm cp-btn-ghost" onClick={exportHistory}>Export CSV</button>
                        )}
                    </div>
                </div>

                {filteredHistory.length === 0 ? (
                    <EmptyState icon="check" title="No solved problems match">
                        Once issues assigned to you are resolved by an officer, they appear here with their allotted budget and citizen star rating.
                    </EmptyState>
                ) : (
                    <div className="an-table-wrap">
                        <table className="an-table">
                            <thead>
                                <tr>
                                    <th>Code</th>
                                    <th>Problem</th>
                                    <th>Location</th>
                                    <th>Resolved</th>
                                    <th>Budget Given</th>
                                    <th>Citizen Rating</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(mode === "PERFORMANCE" ? filteredHistory.slice(0, 6) : filteredHistory).map((item) => (
                                    <tr key={item.id}>
                                        <td><span className="an-code">{item.code}</span></td>
                                        <td>
                                            <b>{item.category}</b>
                                            {item.severityLevel && <div className="an-kpi-sub">{item.severityLevel} · {item.reportCount} report{item.reportCount === 1 ? "" : "s"}</div>}
                                        </td>
                                        <td>{shortAddress(item)}</td>
                                        <td style={{ whiteSpace: "nowrap" }}>{fmtDate(item.resolvedAt)}</td>
                                        <td className="an-money">{formatINR(item.budget)}</td>
                                        <td>
                                            {item.rating ? (
                                                <StarRating value={item.rating} size="sm" showValue />
                                            ) : (
                                                <span className="cp-muted" style={{ fontSize: 12 }}>Awaiting rating</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <td colSpan={4} style={{ fontWeight: 800, paddingTop: 12 }}>Total budget across listed solved jobs</td>
                                    <td className="an-money" style={{ paddingTop: 12 }}>
                                        {formatINR(filteredHistory.reduce((s, x) => s + (Number(x.budget) || 0), 0))}
                                    </td>
                                    <td />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

function TrendChart({ trend }) {
    const W = 460;
    const H = 195;
    const pad = { top: 18, right: 34, bottom: 32, left: 32 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;
    const maxJobs = Math.max(1, ...trend.map((t) => t.resolved || 0));
    const step = cw / Math.max(1, trend.length);
    const barW = Math.min(28, step * 0.48);

    const ratingPoints = trend
        .map((t, i) => (t.avgRating != null ? { x: pad.left + step * i + step / 2, y: pad.top + ch - (t.avgRating / 5) * ch, v: t.avgRating } : null))
        .filter(Boolean);
    const linePath = ratingPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

    return (
        <div>
            <div className="an-legend" style={{ marginBottom: 8 }}>
                <span><i style={{ background: "#0f766e" }} />Solved jobs</span>
                <span><i style={{ background: "#f59e0b" }} />Avg rating (/5)</span>
            </div>
            <div className="an-chart-scroll">
                <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 320, maxHeight: 220 }}>
                    {[0, 0.25, 0.5, 0.75, 1].map((g) => {
                        const y = pad.top + ch * (1 - g);
                        return (
                            <g key={g}>
                                <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={g === 0 ? undefined : "3 3"} />
                                <text x={pad.left - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">{Math.round(maxJobs * g)}</text>
                                <text x={W - pad.right + 6} y={y + 4} fontSize="10" fill="#b45309">{(5 * g).toFixed(1)}</text>
                            </g>
                        );
                    })}
                    {trend.map((t, i) => {
                        const cx = pad.left + step * i + step / 2;
                        const bh = ((t.resolved || 0) / maxJobs) * ch;
                        return (
                            <g key={t.month || t.label}>
                                <rect x={cx - barW / 2} y={pad.top + ch - bh} width={barW} height={Math.max(0, bh)} rx="4" fill="#0f766e" opacity="0.88">
                                    <title>{`${t.label}: ${t.resolved} solved · ${formatINR(t.budget)}${t.avgRating != null ? ` · ${t.avgRating}★` : ""}`}</title>
                                </rect>
                                <text x={cx} y={H - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#475569">{t.label}</text>
                            </g>
                        );
                    })}
                    {linePath && <path d={linePath} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                    {ratingPoints.map((p, i) => (
                        <circle key={i} cx={p.x} cy={p.y} r="4.2" fill="#f59e0b" stroke="#fff" strokeWidth="1.5">
                            <title>{`${p.v} / 5 stars`}</title>
                        </circle>
                    ))}
                </svg>
            </div>
        </div>
    );
}
