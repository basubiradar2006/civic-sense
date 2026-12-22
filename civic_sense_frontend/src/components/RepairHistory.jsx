import { useEffect, useState } from "react";
import { api, getStoredUser } from "../lib/api";
import Evidence from "./Evidence";
import StarRating from "./StarRating";
import "../styles/repair.css";

export default function RepairHistory({ report, photos }) {
    const [master, setMaster] = useState(null);
    const [stars, setStars] = useState(report.rating || 0);
    const [request, setRequest] = useState(false);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [split, setSplit] = useState(50);
    const current = master || report;
    const stored = getStoredUser();
    const myId = stored?.userId ?? stored?.id;
    const latest = photos.reduce((a, p) => !a || a.uploadedAt < p.uploadedAt ? p : a, null);
    useEffect(() => {
        if (!report.mergedIntoId) return;
        let active = true;
        api("/api/complaints/" + report.mergedIntoId)
            .then(data => { if (active) setMaster(data); })
            .catch(() => { if (active) setMessage("Could not load the linked repair."); });
        return () => { active = false; };
    }, [report.mergedIntoId]);

    async function submit(event) {
        event.preventDefault();
        if (!stars || stars < 1) {
            setMessage("Please choose a rating from 1 to 5 stars.");
            return;
        }
        setBusy(true);
        try {
            await api("/api/complaints/" + report.id + "/feedback", {
                method: "PUT", body: { stars: Number(stars), requestReopen: request },
            });
            setMessage(request ? "Your review request was sent to the officer." : `Thanks! Rated ${stars} / 5 stars.`);
        } catch (error) { setMessage(error.message); }
        finally { setBusy(false); }
    }

    return <section className="repair-panel">
        <h2>Repair history</h2>
        {report.mergedIntoId && <p>Linked to issue #{report.mergedIntoId}</p>}
        <ol>{[...(current.history || []), ...photos.map(p => ({
            action: "PROOF_UPLOADED", actor: "Contractor", at: p.uploadedAt,
        }))].sort((a,b) => a.at.localeCompare(b.at)).map((event, i) =>
            <li key={i}><strong>{event.action.replaceAll("_", " ").toLowerCase()}</strong>
                <span>{event.actor}</span><time>{new Date(event.at).toLocaleString()}</time></li>)}</ol>
        {!current.history?.length && <p>Earlier status changes were not recorded.</p>}
        {latest && report.mediaUrl && report.mediaType !== "VIDEO" && <div>
            <h3>Original and latest proof</h3>
            {latest.reviewNote && <p>{latest.reviewNote}</p>}
            <div className="repair-compare">
                <Evidence src={latest.photoUrl} alt="Latest repair" />
                <Evidence src={report.mediaUrl} alt="Original report" style={{clipPath: "inset(0 " + (100-split) + "% 0 0)"}} />
            </div>
            <label>Show more of the original photo
                <input type="range" value={split} onChange={e => setSplit(e.target.value)} />
            </label>
        </div>}
        {current.status === "RESOLVED" && report.user?.id === myId && <form onSubmit={submit}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span>How was the repair?</span>
                <StarRating value={stars} onChange={setStars} disabled={busy} showValue label="Contractor rating" />
            </div>
            <label><input type="checkbox" checked={request} onChange={e => setRequest(e.target.checked)} /> Request another inspection</label>
            <button disabled={busy || !stars}>Save feedback</button>
        </form>}
        <p role="status">{message}</p>
    </section>;
}
