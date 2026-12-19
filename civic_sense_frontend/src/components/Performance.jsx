import { useState } from "react";
import { performanceRows, csv } from "../lib/performance";
import { hasLocation, inWard, readWards } from "../lib/mapData";
import "../styles/repair.css";

const columns = ["Group", "Issues", "Resolved", "Resolved %", "Overdue", "Mean hours", "Rating / 5"];

export default function Performance({ reports }) {
    const [period, setPeriod] = useState("30");
    const [month, setMonth] = useState("");
    const [group, setGroup] = useState("Contractor");
    const [wards, setWards] = useState([]);
    const [error, setError] = useState("");
    const [now] = useState(Date.now);
    const data = reports.filter(c => month ? c.createdAt?.startsWith(month) :
        period === "all" || Date.parse(c.createdAt) >= now - Number(period) * 86400000);
    const rows = performanceRows(data, c => {
        if (group === "Ward") return (hasLocation(c) && wards.find(w => inWard(c,w))?.name) || "Outside boundaries";
        if (group === "Category") return c.category || "Other";
        if (group === "Report date") return c.createdAt?.slice(0,10) || "Unknown";
        return c.contractor ? c.contractor.name + " #" + c.contractor.id : "Unassigned";
    });
    if (group === "Report date") rows.sort((a,b) => a.name.localeCompare(b.name));
    const exportData = csv([columns, ...rows.map(r => Object.values(r))]);
    return <details className="repair-panel performance">
        <summary>Performance and monthly reports</summary>
        <form onSubmit={e => e.preventDefault()}>
            <label>Grouped by <select value={group} onChange={e => setGroup(e.target.value)}>
                {["Contractor","Category","Report date","Ward"].map(g => <option key={g}>{g}</option>)}
            </select></label>
            <label>Reports created <select value={month ? "" : period} onChange={e => { setPeriod(e.target.value); setMonth(""); }}>
                <option disabled value="">Selected month</option>
                {[7,30,90].map(n => <option key={n} value={n}>Last {n} days</option>)}<option value="all">All time</option>
            </select></label>
            <label>Or month <input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
            {group === "Ward" && <label>Ward GeoJSON <input type="file" accept=".geojson,.json" onChange={async e => {
                const file = e.target.files[0];
                if (!file) return;
                try { setWards(readWards(JSON.parse(await file.text()))); setError(""); }
                catch { setWards([]); setError("Choose a valid ward polygon collection."); }
            }} /></label>}
        </form>
        <p>{group} / {month || (period === "all" ? "All time" : "Last " + period + " days")}</p>
        {group === "Ward" && !wards.length ? <p>{error || "Load ward boundaries to calculate results."}</p> :
        !rows.length ? <p>No issues in this period.</p> : <>
            <div style={{overflowX:"auto"}}><table><thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{rows.map(r => <tr key={r.name}>{Object.values(r).map((v,i) => <td key={i}>{v}</td>)}</tr>)}</tbody></table></div>
            <p>Current outcomes for issues filed in this period. Merged reports are excluded. Averages use available timestamps and ratings.</p>
            <footer><a download={"CivicPulse-" + (month || period) + ".csv"} href={"data:text/csv;charset=utf-8,%EF%BB%BF" + encodeURIComponent(exportData)}>Export CSV for Excel</a>
            <button onClick={() => window.print()}>Print / Save PDF</button></footer>
        </>}
    </details>;
}
