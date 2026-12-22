import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatINR } from "./StarRating";
import "../styles/Analytics.css";

export default function AiAnalysisPanel({
    complaintId,
    role = "OFFICER",
    budgetHint = null,
    onApplyBudget,
    onOpenYolo,
    compact = false,
}) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [showBreakdown, setShowBreakdown] = useState(!compact);

    useEffect(() => {
        if (!complaintId) return undefined;
        let active = true;
        setLoading(true);
        api(`/api/complaints/${complaintId}/ai-analysis`)
            .then((res) => {
                if (active) {
                    setData(res);
                    setError("");
                }
            })
            .catch((err) => {
                if (active) setError(err.message);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [complaintId, budgetHint]);

    if (loading) {
        return <div className="ai-panel"><span className="cp-muted" style={{ fontSize: 12.5 }}>Running AI analysis…</span></div>;
    }
    if (error) {
        return <div className="ai-panel"><span style={{ color: "#b91c1c", fontSize: 12.5 }}>{error}</span></div>;
    }
    if (!data) return null;

    const bs = data.budgetSuggestion;
    const isContractor = role === "CONTRACTOR";

    return (
        <div className="ai-panel">
            <div className="ai-panel-head">
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span className="ai-badge">✦ AI Analysis</span>
                    <span className="ai-badge ai-badge-soft">{data.severityLevel}</span>
                    {bs?.confidence && <span className="ai-badge ai-badge-soft">{bs.confidence} est.</span>}
                </div>
                {!isContractor && data.supportsYolo && onOpenYolo && (
                    <button type="button" className="cp-btn cp-btn-sm cp-btn-dark" onClick={onOpenYolo}>
                        Open YOLO + AI Review
                    </button>
                )}
            </div>

            <div className="ai-section">
                <strong>What is this</strong>
                <span>{data.whatIsThis}</span>
            </div>

            <div className="ai-section">
                <strong>What happened</strong>
                <span>{data.whatHappened}</span>
            </div>

            {bs && (
                <div className="ai-budget-card">
                    <div className="ai-budget-top">
                        <div>
                            <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "#047857" }}>
                                {isContractor ? "Reference Job Budget" : "Recommended Budget"}
                            </div>
                            <div className="ai-budget-amt">{formatINR(bs.recommended)}</div>
                            <div className="cp-muted" style={{ fontSize: 11.5 }}>
                                Fair range: {formatINR(bs.min)} – {formatINR(bs.max)}
                            </div>
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {!isContractor && onApplyBudget && (
                                <button
                                    type="button"
                                    className="ai-suggest-chip"
                                    onClick={() => onApplyBudget(bs.recommended, bs)}
                                >
                                    Use {formatINR(bs.recommended)}
                                </button>
                            )}
                            <button
                                type="button"
                                className="cp-btn cp-btn-sm cp-btn-ghost"
                                onClick={() => setShowBreakdown((s) => !s)}
                            >
                                {showBreakdown ? "Hide breakdown" : "Breakdown"}
                            </button>
                        </div>
                    </div>
                    <div style={{ fontSize: 12, color: "#065f46" }}>{data.budgetVerdict}</div>
                    {showBreakdown && bs.breakdown?.length > 0 && (
                        <div className="ai-breakdown">
                            {bs.breakdown.map((line) => (
                                <div className="ai-breakdown-row" key={line.item}>
                                    <span><b>{line.item}</b> <span className="cp-muted">· {line.note}</span></span>
                                    <span className="an-money">{formatINR(line.amount)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="cp-muted" style={{ fontSize: 11 }}>{bs.summary}</div>
                </div>
            )}

            <div className="ai-section">
                <strong>{isContractor ? "Recommended repair steps" : "AI suggestions for officer"}</strong>
                <ul className="ai-list">
                    {(isContractor ? data.contractorSteps : data.officerSuggestions)?.map((pt, i) => (
                        <li key={i}>{pt}</li>
                    ))}
                </ul>
            </div>

            {isContractor && data.safetyChecklist?.length > 0 && (
                <div className="ai-section">
                    <strong>Site safety checklist</strong>
                    <ul className="ai-list">
                        {data.safetyChecklist.map((pt, i) => (
                            <li key={i}>{pt}</li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
