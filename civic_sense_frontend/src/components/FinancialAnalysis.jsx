import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { csv } from "../lib/performance";
import { EmptyState, SkeletonList } from "./ui";
import StarRating, { formatCompactINR, formatINR } from "./StarRating";
import "../styles/Analytics.css";

const RANGES = [
    { key: "month", label: "Monthly (12M)" },
    { key: "half_year", label: "6 Months" },
    { key: "year", label: "Yearly" },
];

const PIE_COLORS = ["#0f766e", "#2563eb", "#f59e0b", "#7c3aed", "#dc2626", "#0891b2", "#65a30d", "#db2777"];

const todayISO = () => new Date().toISOString().slice(0, 10);

export default function FinancialAnalysis({ refreshKey = 0 }) {
    const [range, setRange] = useState("month");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [showForm, setShowForm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");
    const [form, setForm] = useState({
        amount: "",
        periodType: "MONTHLY",
        periodStart: todayISO(),
        department: "Municipal Roads & Civic Works",
        referenceCode: "",
        notes: "",
    });

    const load = useCallback(async (selectedRange = range) => {
        try {
            setLoading(true);
            const res = await api(`/api/finance/summary?range=${selectedRange}`);
            setData(res);
            setError("");
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [range]);

    useEffect(() => {
        load(range);
    }, [range, refreshKey, load]);

    const addAllocation = async (e) => {
        e.preventDefault();
        setSaving(true);
        setNotice("");
        try {
            await api("/api/finance/allocations", {
                method: "POST",
                body: { ...form, amount: Number(form.amount) },
            });
            setForm((f) => ({ ...f, amount: "", referenceCode: "", notes: "" }));
            setShowForm(false);
            setNotice("Government fund allotment recorded.");
            await load(range);
        } catch (err) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const removeAllocation = async (id) => {
        try {
            await api(`/api/finance/allocations/${id}`, { method: "DELETE" });
            await load(range);
        } catch (err) {
            setError(err.message);
        }
    };

    const exportReport = () => {
        if (!data) return;
        const rows = [
            ["Period", "Govt Allotted (INR)", "Assigned to Jobs (INR)", "Spent / Resolved (INR)", "Issues Filed"],
            ...(data.series || []).map((s) => [s.label, s.allotted, s.assignedBudget, s.spentResolved, s.issueCount]),
        ];
        const link = document.createElement("a");
        link.href = "data:text/csv;charset=utf-8,%EF%BB%BF" + encodeURIComponent(csv(rows));
        link.download = `civicpulse-financial-${range}.csv`;
        link.click();
    };

    const t = data?.totals || {};
    const totalAllotted = Number(t.totalAllotted) || 0;
    const spentPct = totalAllotted > 0 ? Math.min(100, (Number(t.totalSpentResolved) / totalAllotted) * 100) : 0;
    const committedOnly = Math.max(0, (Number(t.totalAllocatedToJobs) || 0) - (Number(t.totalSpentResolved) || 0));
    const committedPct = totalAllotted > 0 ? Math.min(100 - spentPct, (committedOnly / totalAllotted) * 100) : 0;

    return (
        <section className="cp-panel">
            <div className="an-wrap">
                {/* Header toolbar */}
                <div className="an-toolbar">
                    <div>
                        <div className="cp-eyebrow">Government budget & utilization</div>
                        <h2 style={{ margin: "2px 0 0", fontSize: 21, fontWeight: 800 }}>Financial Analysis</h2>
                    </div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                        <div className="an-seg" role="tablist" aria-label="Time period">
                            {RANGES.map((r) => (
                                <button
                                    key={r.key}
                                    role="tab"
                                    aria-selected={range === r.key}
                                    className={range === r.key ? "is-active" : ""}
                                    onClick={() => setRange(r.key)}
                                >
                                    {r.label}
                                </button>
                            ))}
                        </div>
                        <button className="cp-btn cp-btn-sm cp-btn-ghost" onClick={exportReport} disabled={!data}>
                            Export CSV
                        </button>
                        <button className="cp-btn cp-btn-sm cp-btn-primary" onClick={() => setShowForm((s) => !s)}>
                            {showForm ? "Close form" : "+ Record Govt Allotment"}
                        </button>
                    </div>
                </div>

                {error && <div className="cp-error">{error}</div>}
                {notice && <div className="cp-chip cp-chip-ok" style={{ width: "fit-content", padding: "6px 12px" }}>{notice}</div>}

                {/* Add government allocation form */}
                {showForm && (
                    <form className="an-form" onSubmit={addAllocation}>
                        <label className="an-field">
                            Amount (₹ INR)
                            <input
                                type="number"
                                min="1"
                                step="any"
                                required
                                placeholder="e.g. 500000"
                                value={form.amount}
                                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                            />
                        </label>
                        <label className="an-field">
                            Allotment Cycle
                            <select value={form.periodType} onChange={(e) => setForm({ ...form, periodType: e.target.value })}>
                                <option value="MONTHLY">Monthly</option>
                                <option value="HALF_YEARLY">6 Months (Half-Yearly)</option>
                                <option value="YEARLY">Yearly (Annual)</option>
                            </select>
                        </label>
                        <label className="an-field">
                            Period Start Date
                            <input
                                type="date"
                                required
                                value={form.periodStart}
                                onChange={(e) => setForm({ ...form, periodStart: e.target.value })}
                            />
                        </label>
                        <label className="an-field">
                            Department / Scheme
                            <input
                                type="text"
                                placeholder="Municipal Roads & Civic Works"
                                value={form.department}
                                onChange={(e) => setForm({ ...form, department: e.target.value })}
                            />
                        </label>
                        <label className="an-field">
                            Sanction Ref Code
                            <input
                                type="text"
                                placeholder="GO-2026-RD-14"
                                value={form.referenceCode}
                                onChange={(e) => setForm({ ...form, referenceCode: e.target.value })}
                            />
                        </label>
                        <label className="an-field">
                            Notes
                            <input
                                type="text"
                                placeholder="Optional remark"
                                value={form.notes}
                                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            />
                        </label>
                        <div className="an-form-actions">
                            <button className="cp-btn cp-btn-primary" type="submit" disabled={saving}>
                                {saving ? "Saving…" : "Save allotment"}
                            </button>
                        </div>
                    </form>
                )}

                {loading && !data ? (
                    <SkeletonList rows={4} />
                ) : data && (
                    <>
                        {/* Period KPI Cards */}
                        <div className="an-kpis">
                            <div className="an-kpi tone-teal">
                                <span className="an-kpi-label">This month allotted</span>
                                <span className="an-kpi-value">{formatCompactINR(t.allottedThisMonth)}</span>
                                <span className="an-kpi-sub">{formatINR(t.allottedThisMonth)}</span>
                            </div>
                            <div className="an-kpi tone-blue">
                                <span className="an-kpi-label">Last 6 months allotted</span>
                                <span className="an-kpi-value">{formatCompactINR(t.allottedLast6Months)}</span>
                                <span className="an-kpi-sub">{formatINR(t.allottedLast6Months)}</span>
                            </div>
                            <div className="an-kpi tone-green">
                                <span className="an-kpi-label">This year allotted</span>
                                <span className="an-kpi-value">{formatCompactINR(t.allottedThisYear)}</span>
                                <span className="an-kpi-sub">{formatINR(t.allottedThisYear)}</span>
                            </div>
                            <div className="an-kpi tone-amber">
                                <span className="an-kpi-label">Spent on solved</span>
                                <span className="an-kpi-value">{formatCompactINR(t.totalSpentResolved)}</span>
                                <span className="an-kpi-sub">{t.spentPct}% of total govt funds</span>
                            </div>
                            <div className={`an-kpi ${Number(t.remainingBalance) < 0 ? "tone-red" : "tone-slate"}`}>
                                <span className="an-kpi-label">Remaining balance</span>
                                <span className="an-kpi-value">{formatCompactINR(t.remainingBalance)}</span>
                                <span className="an-kpi-sub">{t.budgetedIssueCount} / {t.totalIssueCount} issues budgeted</span>
                            </div>
                        </div>

                        {/* Fund Utilization Bar */}
                        <div className="an-card" style={{ gap: 8 }}>
                            <div className="an-card-head">
                                <h3>Overall Fund Utilization</h3>
                                <span>
                                    {formatINR(t.totalAllocatedToJobs)} committed of {formatINR(t.totalAllotted)} allotted ({t.utilizationPct}%)
                                </span>
                            </div>
                            <div className="an-util-bar" aria-label="Fund utilization">
                                <div className="an-util-spent" style={{ width: `${spentPct}%` }} title={`Spent (Resolved): ${formatINR(t.totalSpentResolved)}`} />
                                <div className="an-util-assigned" style={{ width: `${committedPct}%` }} title={`Committed (Active): ${formatINR(committedOnly)}`} />
                            </div>
                            <div className="an-legend">
                                <span><i style={{ background: "#0f766e" }} />Spent on Resolved ({formatINR(t.totalSpentResolved)})</span>
                                <span><i style={{ background: "#3b82f6" }} />Committed to Open Jobs ({formatINR(committedOnly)})</span>
                                <span><i style={{ background: "#e2e8f0" }} />Unallocated Balance ({formatINR(Math.max(0, Number(t.remainingBalance) || 0))})</span>
                            </div>
                        </div>

                        {/* Grouped Bar Chart */}
                        <div className="an-card">
                            <div className="an-card-head">
                                <h3>
                                    Government Allotments vs Work Expenditure ({RANGES.find((r) => r.key === range)?.label})
                                </h3>
                                <span>Half-yearly & yearly grants are prorated cleanly in shorter views</span>
                            </div>
                            <GroupedBarChart series={data.series || []} />
                        </div>

                        {/* Category Donut + Contractor Budget/Rating Table */}
                        <div className="an-grid-2">
                            <div className="an-card">
                                <div className="an-card-head">
                                    <h3>Budget by Issue Category</h3>
                                    <span>Assigned ₹ share</span>
                                </div>
                                <CategoryDonut items={data.byCategory || []} />
                            </div>

                            <div className="an-card">
                                <div className="an-card-head">
                                    <h3>Contractor Budget & Citizen Rating</h3>
                                    <span>Top spend & quality</span>
                                </div>
                                {(data.byContractor || []).length === 0 ? (
                                    <p className="cp-muted" style={{ fontSize: 13 }}>No jobs assigned to contractors yet.</p>
                                ) : (
                                    <div className="an-table-wrap">
                                        <table className="an-table">
                                            <thead>
                                                <tr>
                                                    <th>Contractor</th>
                                                    <th>Solved</th>
                                                    <th>Total Budget</th>
                                                    <th>Rating</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {data.byContractor.map((c) => (
                                                    <tr key={c.contractorId}>
                                                        <td><b>{c.name}</b></td>
                                                        <td>{c.resolved} / {c.jobs}</td>
                                                        <td className="an-money">{formatINR(c.totalBudget)}</td>
                                                        <td>
                                                            {c.avgRating != null
                                                                ? <StarRating value={c.avgRating} size="sm" showValue />
                                                                : <span className="cp-muted" style={{ fontSize: 12 }}>—</span>}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Recorded Government Allocations Ledger */}
                        <div className="an-card">
                            <div className="an-card-head">
                                <h3>Government Allotment Ledger ({(data.allocations || []).length})</h3>
                                <span>Monthly, 6-month & yearly sanctions</span>
                            </div>
                            {(data.allocations || []).length === 0 ? (
                                <EmptyState icon="layers" title="No government allotments recorded yet">
                                    Click <b>+ Record Govt Allotment</b> above to enter monthly, 6-month, or annual budget grants.
                                </EmptyState>
                            ) : (
                                <div className="an-table-wrap">
                                    <table className="an-table">
                                        <thead>
                                            <tr>
                                                <th>Period</th>
                                                <th>Cycle</th>
                                                <th>Department</th>
                                                <th>Ref Code</th>
                                                <th>Amount</th>
                                                <th />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {data.allocations.map((a) => (
                                                <tr key={a.id}>
                                                    <td>
                                                        <b>{a.periodLabel}</b>
                                                        {a.notes && <div className="an-kpi-sub">{a.notes}</div>}
                                                    </td>
                                                    <td>
                                                        <span className="an-code">
                                                            {a.periodType === "HALF_YEARLY" ? "6 MONTHS" : a.periodType}
                                                        </span>
                                                    </td>
                                                    <td>{a.department || "—"}</td>
                                                    <td>{a.referenceCode || "—"}</td>
                                                    <td className="an-money">{formatINR(a.amount)}</td>
                                                    <td style={{ textAlign: "right" }}>
                                                        <button className="an-del-btn" onClick={() => removeAllocation(a.id)}>Delete</button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>
        </section>
    );
}

function GroupedBarChart({ series }) {
    const W = 760;
    const H = 260;
    const pad = { top: 20, right: 20, bottom: 42, left: 60 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const maxVal = Math.max(
        1000,
        ...series.flatMap((s) => [s.allotted || 0, s.assignedBudget || 0, s.spentResolved || 0])
    );
    const step = cw / Math.max(1, series.length);
    const groupW = Math.min(54, step * 0.72);
    const bw = groupW / 3 - 2;

    return (
        <div>
            <div className="an-legend" style={{ marginBottom: 10 }}>
                <span><i style={{ background: "#0f766e" }} />Govt Allotted</span>
                <span><i style={{ background: "#3b82f6" }} />Assigned to Jobs</span>
                <span><i style={{ background: "#f59e0b" }} />Spent (Resolved)</span>
            </div>
            <div className="an-chart-scroll">
                <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 500, maxHeight: 290 }}>
                    {[0, 0.25, 0.5, 0.75, 1].map((g) => {
                        const y = pad.top + ch * (1 - g);
                        return (
                            <g key={g}>
                                <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={g === 0 ? undefined : "3 3"} />
                                <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#64748b">
                                    {formatCompactINR(maxVal * g)}
                                </text>
                            </g>
                        );
                    })}
                    {series.map((s, i) => {
                        const gx = pad.left + step * i + (step - groupW) / 2;
                        const bars = [
                            { val: s.allotted || 0, color: "#0f766e", name: "Govt Allotted" },
                            { val: s.assignedBudget || 0, color: "#3b82f6", name: "Assigned" },
                            { val: s.spentResolved || 0, color: "#f59e0b", name: "Spent" },
                        ];
                        return (
                            <g key={s.label}>
                                {bars.map((b, bi) => {
                                    const bh = (b.val / maxVal) * ch;
                                    return (
                                        <rect
                                            key={b.name}
                                            x={gx + bi * (bw + 2)}
                                            y={pad.top + ch - bh}
                                            width={Math.max(4, bw)}
                                            height={Math.max(0, bh)}
                                            rx="3"
                                            fill={b.color}
                                        >
                                            <title>{`${s.label} — ${b.name}: ${formatINR(b.val)} (${s.issueCount} issues)`}</title>
                                        </rect>
                                    );
                                })}
                                <text
                                    x={pad.left + step * i + step / 2}
                                    y={H - 14}
                                    textAnchor="middle"
                                    fontSize="11"
                                    fontWeight="600"
                                    fill="#475569"
                                >
                                    {s.label}
                                </text>
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
}

function CategoryDonut({ items }) {
    const budgeted = items.filter((i) => i.assignedBudget > 0);
    const total = budgeted.reduce((s, i) => s + i.assignedBudget, 0);
    if (!total) {
        return <p className="cp-muted" style={{ fontSize: 13 }}>Assign budgets to issues to see category spending distribution.</p>;
    }
    const r = 56;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    return (
        <div className="an-donut-wrap">
            <svg width="150" height="150" viewBox="0 0 150 150" style={{ flexShrink: 0 }}>
                <circle cx="75" cy="75" r={r} fill="none" stroke="#f1f5f9" strokeWidth="22" />
                {budgeted.map((item, idx) => {
                    const frac = item.assignedBudget / total;
                    const dash = frac * circ;
                    const seg = (
                        <circle
                            key={item.category}
                            cx="75"
                            cy="75"
                            r={r}
                            fill="none"
                            stroke={PIE_COLORS[idx % PIE_COLORS.length]}
                            strokeWidth="22"
                            strokeDasharray={`${dash} ${circ - dash}`}
                            strokeDashoffset={-offset}
                            transform="rotate(-90 75 75)"
                        >
                            <title>{`${item.category}: ${formatINR(item.assignedBudget)} (${Math.round(frac * 100)}%)`}</title>
                        </circle>
                    );
                    offset += dash;
                    return seg;
                })}
                <text x="75" y="72" textAnchor="middle" fontSize="11" fill="#64748b" fontWeight="700">TOTAL</text>
                <text x="75" y="88" textAnchor="middle" fontSize="13" fill="#0f172a" fontWeight="800">{formatCompactINR(total)}</text>
            </svg>
            <div className="an-donut-list">
                {budgeted.map((item, idx) => {
                    const pct = Math.round((item.assignedBudget / total) * 100);
                    return (
                        <div className="an-donut-item" key={item.category}>
                            <span>
                                <i style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                                {item.category}
                            </span>
                            <b>{formatCompactINR(item.assignedBudget)} ({pct}%)</b>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
