import { useState } from "react";
import { nearestFirst, position } from "../lib/field";
import { hasLocation } from "../lib/mapData";
import { mapsUrl, complaintCode } from "../lib/format";
import "../styles/repair.css";

export default function FieldPlan({jobs}) {
    const [origin, setOrigin] = useState(null);
    const [error, setError] = useState("");
    const [costs, setCosts] = useState({});
    const open = jobs.filter(j => ["ASSIGNED","IN_PROGRESS"].includes(j.status));
    const mapped = open.filter(hasLocation);
    const route = origin ? nearestFirst(mapped,origin) : mapped;
    if (!open.length) return null;
    return <details className="repair-panel performance">
        <summary>Plan stops and estimate repair costs</summary>
        <p>Nearest stop first using straight-line distance. Check road access before travelling.</p>
        <button onClick={async () => {
            try { setOrigin(await position()); setError(""); }
            catch (e) { setError(e.message); }
        }}>Plan from my location</button>
        <p role="status">{error}</p>
        <ol>{[...route,...open.filter(j => !hasLocation(j))].map((job,i) => <li key={job.id}>
            <strong>{i+1}. {complaintCode(job)} {job.category}</strong>
            {hasLocation(job) ? <a href={mapsUrl(job)} target="_blank" rel="noreferrer">Directions</a> : "No location"}
            {["Materials","Labour"].map(item => {
                const key = job.id + item;
                return <label key={key}>{item} (INR) <input type="number" min="0" step="0.01" value={costs[key] || ""}
                    style={{width:95}} onChange={e => setCosts({...costs,[key]: e.target.value})} /></label>;
            })}
        </li>)}</ol>
        <strong>Estimate INR {open.reduce((sum,j) => sum + Math.max(0,Number(costs[j.id+"Materials"]||0)) +
            Math.max(0,Number(costs[j.id+"Labour"]||0)),0).toFixed(2)}</strong>
        <p>Estimates are temporary and cleared when you leave this page.</p>
    </details>;
}
