import { useEffect, useRef } from "react";
import { formatINR } from "./StarRating";
import "../styles/Analytics.css";

export default function BudgetConfirmModal({
    open,
    title = "Confirm Budget Allocation",
    actionLabel = "Confirm & Allocate",
    complaintCode,
    category,
    contractorName,
    amount,
    suggestion,
    busy,
    onConfirm,
    onClose,
}) {
    const ref = useRef(null);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [open]);

    if (!open) return null;

    const numAmount = Number(amount) || 0;
    const min = suggestion?.min;
    const max = suggestion?.max;
    const rec = suggestion?.recommended;
    const isLow = min != null && numAmount > 0 && numAmount < min;
    const isHigh = max != null && numAmount > max;

    return (
        <dialog ref={ref} className="bf-dialog" onCancel={onClose}>
            <div className="bf-head">
                <div>
                    <div style={{ fontSize: 11, opacity: 0.85, textTransform: "uppercase", fontWeight: 700 }}>
                        {complaintCode || "Complaint"}
                    </div>
                    <h3>{title}</h3>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    style={{ border: 0, background: "rgba(255,255,255,0.18)", color: "#fff", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontWeight: 700 }}
                >
                    ✕
                </button>
            </div>
            <div className="bf-body">
                <p style={{ margin: 0, color: "var(--cp-ink-2)" }}>
                    Please review and confirm this budget allocation. Once confirmed, it updates in real time for the officer, contractor, work history, and financial analysis dashboard.
                </p>
                <div className="bf-summary">
                    <div className="bf-row"><span>Complaint</span><strong>{complaintCode} · {category}</strong></div>
                    {contractorName && <div className="bf-row"><span>Contractor</span><strong>{contractorName}</strong></div>}
                    {rec != null && (
                        <div className="bf-row">
                            <span>AI Suggested Budget</span>
                            <strong>{formatINR(rec)} ({formatINR(min)}–{formatINR(max)})</strong>
                        </div>
                    )}
                    <div className="bf-row" style={{ borderTop: "1px solid var(--cp-line)", paddingTop: 8, marginTop: 2 }}>
                        <span>Final Allotted Budget</span>
                        <strong style={{ fontSize: 18, color: "#0f766e" }}>{formatINR(numAmount)}</strong>
                    </div>
                </div>
                {isLow && (
                    <div className="bf-warn">
                        Heads up: {formatINR(numAmount)} is below the AI-recommended minimum ({formatINR(min)}). Double-check material scope before confirming.
                    </div>
                )}
                {isHigh && (
                    <div className="bf-warn">
                        Heads up: {formatINR(numAmount)} exceeds the typical maximum ({formatINR(max)}). Ensure the scope justifies the extra cost.
                    </div>
                )}
            </div>
            <div className="bf-foot">
                <button type="button" className="cp-btn cp-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
                <button type="button" className="cp-btn cp-btn-primary" onClick={onConfirm} disabled={busy}>
                    {busy ? "Allocating…" : actionLabel}
                </button>
            </div>
        </dialog>
    );
}
