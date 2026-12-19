import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { AppHeader } from "../components/ui";
import ComplaintMap from "../components/ComplaintMap";
import PlaceSearch from "../components/PlaceSearch";
import { inPlace } from "../lib/placeSearch";
import { api, AuthError, clearSession, getStoredUser, getToken } from "../lib/api";
import { STATUS_FLOW, SEVERITY_ORDER, statusLabel, complaintCode } from "../lib/format";
import { useRealtime } from "../lib/useRealtime";
import { colorOf, filterPoints, hasLocation, inWard, readWards, inspectionRows } from "../lib/mapData";
import "../styles/CityMap.css";

const initial = { search: "", category: "", priority: "", status: "", from: "", to: "", ward: "", place: null };

function useMapPoints() {
    const navigate = useNavigate();
    const [points, setPoints] = useState(null);
    const [error, setError] = useState(false);
    const latest = useRef(null);
    const timer = useRef(null);
    const refresh = useCallback(async () => {
        const id = Symbol();
        latest.current = id;
        try {
            const data = await api("/api/complaints/map");
            if (!Array.isArray(data)) throw new Error("Invalid response");
            if (id === latest.current) {
                setPoints(previous => previous && JSON.stringify(previous) === JSON.stringify(data) ? previous : data);
                setError(false);
            }
        } catch (err) {
            if (err instanceof AuthError) navigate("/", { replace: true });
            else if (id === latest.current) setError(true);
        }
    }, [navigate]);

    const live = useRealtime(() => {
        // A scheduler pass can publish many changes at once.
        timer.current ??= setTimeout(() => {
            timer.current = null;
            refresh();
        }, 800);
    }, refresh);
    useEffect(() => {
        const start = setTimeout(refresh, 0);
        const poll = live === "offline" ? setInterval(refresh, 30000) : null;
        return () => {
            latest.current = null;
            clearTimeout(start);
            clearInterval(poll);
            clearTimeout(timer.current);
            timer.current = null;
        };
    }, [live, refresh]);
    return { points, error, refresh, live };
}

export default function CityMap() {
    const user = getStoredUser();
    if (!getToken() || !user) return <Navigate to="/" replace />;
    return <Explorer user={user} />;
}

function Explorer({ user }) {
    const { points, error, refresh, live } = useMapPoints();
    const [filters, setFilters] = useState(initial);
    const [resetId, setResetId] = useState(0);
    const [mode, setMode] = useState("Pins");
    const [expanded, setExpanded] = useState(false);
    const [wards, setWards] = useState([]);
    const [wardError, setWardError] = useState(false);
    const [selectedId, select] = useState(null);
    const [limit, setLimit] = useState(40);
    const navigate = useNavigate();
    const local = useMemo(() => filters.place ? points?.filter(p => inPlace(p, filters.place)) : points,
        [points, filters.place]);
    const categories = useMemo(() => [...new Set(points?.map(p => p.category).filter(Boolean))].sort(), [points]);
    const [playing, setPlaying] = useState(false);
    const days = useMemo(() => [...new Set((local || []).map(p => p.createdAt?.slice(0,10)).filter(Boolean))].sort(), [local]);
    useEffect(() => {
        if (!playing) return;
        const timer = setTimeout(() => {
            const next = days.find(day => day > filters.to && day >= filters.from);
            if (!next) { setPlaying(false); return; }
            setFilters(previous => ({...previous,to:next}));
        }, 900);
        return () => clearTimeout(timer);
    }, [days, filters.to, filters.from, playing]);
    const results = useMemo(() => {
        const ward = wards[filters.ward];
        const filtered = filterPoints(local || [], filters);
        return ward ? filtered.filter(p => hasLocation(p) && inWard(p, ward)) : filtered;
    }, [local, filters, wards]);
    const mapped = useMemo(() => results.filter(hasLocation), [results]);
    const [asOf] = useState(Date.now);
    const roads = useMemo(() => inspectionRows(mapped, asOf), [mapped, asOf]);
    const selected = results.find(p => p.id === selectedId);
    const dashboard = { CITIZEN: "/citizen", OFFICER: "/officer", CONTRACTOR: "/contractor" }[user.role] || "/";

    function update(next) {
        setPlaying(false);
        select(null);
        setLimit(40);
        setFilters(next);
    }

    function field(name) {
        return { value: filters[name], onChange: e => update({ ...filters, [name]: e.target.value }) };
    }

    async function importWards(e) {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = "";
        try {
            setWards(readWards(JSON.parse(await file.text())));
            update({ ...filters, ward: "" });
            setWardError(false);
        } catch {
            setWardError(true);
        }
    }

    return <div className="cp-app">
        <AppHeader role={user.role} user={user} live={live} onLogout={() => { clearSession(); navigate("/"); }}>
            <Link className="cp-map-link" to={dashboard}>← Dashboard</Link>
        </AppHeader>
        <main className="cp-main cm">
            <div className="cm-heading">
                <div>
                    <div className="cp-eyebrow">CivicPulse / City overview</div>
                    <h1>Complaint map</h1>
                    <div className="cm-sub" aria-live="polite">
                        {points ? results.length + " of " + points.length + " reports · " + mapped.length + " mapped" : error ? "Map data unavailable" : "Loading reports…"}
                        {results.length > mapped.length && " · " + (results.length - mapped.length) + " without usable GPS"}
                        {mode === "Heatmap" ? " · Includes merged reports" : mode === "Clusters" ? " · Red groups include critical reports" : " · Lines show exact locations"}
                    </div>
                </div>
                <div className="cm-switch" role="group" aria-label="Map view">
                    {["Pins", "Clusters", "Heatmap"].map(name =>
                        <button key={name} aria-pressed={mode === name} onClick={() => setMode(name)}>{name}</button>)}
                </div>
            </div>
            <PlaceSearch key={resetId} place={filters.place} points={points}
                onChange={place => update({ ...filters, place, search: "", ward: "" })} />
            <div className={"cm-filters" + (expanded ? " expanded" : "")}>
                <label>Filter reports<input type="search" placeholder="Road, category or CP-…" {...field("search")} /></label>
                <button className="cm-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {expanded ? "Hide filters" : "Filters (" + [filters.category, filters.status, filters.priority, filters.from, filters.to].filter(Boolean).length + ")"}
                </button>
                <label>Category<select {...field("category")}><option value="">All categories</option>
                    {categories.map(c => <option key={c}>{c}</option>)}</select></label>
                <label>Priority<select {...field("priority")}><option value="">All priorities</option>
                    {[...SEVERITY_ORDER, "UNASSESSED"].map(s => <option key={s} value={s}>{s.toLowerCase()}</option>)}</select></label>
                <label>Status<select {...field("status")}><option value="">All statuses</option>
                    {STATUS_FLOW.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></label>
                <label>Reported from<input type="date" max={filters.to} {...field("from")} /></label>
                <label>Through<input type="date" min={filters.from} {...field("to")} /></label>
                <button onClick={() => { setResetId(resetId + 1); update({ ...initial }); }}>Reset</button>
            </div>
            {filters.to && filters.from > filters.to && <p role="alert">Choose an end date on or after the start date.</p>}
            {error && <p role="alert">Couldn’t refresh complaints. {points && "Showing the last available results."} <button onClick={refresh}>Retry</button></p>}
            {days.length > 1 && <div className="cm-playback">
                <button onClick={() => {
                    if (playing) { setPlaying(false); return; }
                    if (!filters.to || filters.to >= days.at(-1)) update({...filters,to:days.find(d => d >= filters.from) || ""});
                    setPlaying(true);
                }}>{playing ? "Pause playback" : "Play report dates"}</button>
                <span>{filters.to || "All dates"} / current statuses</span>
                {filters.to && <button onClick={() => update({...filters,to:""})}>Show through today</button>}
            </div>}
            <div className="cm-body">
                <ComplaintMap points={mapped} place={filters.place} heat={mode === "Heatmap"} clustered={mode === "Clusters"} selected={selected} select={select}
                    wards={wards} wardIndex={filters.ward} fitKey={filters} />
                <aside>
                    <div className="cm-summary">
                        <h2>Reports <span>{results.length}</span></h2>
                        <small>{results.filter(p => p.status === "RESOLVED").length} resolved</small>
                        <button onClick={refresh}>Refresh</button>
                    </div>
                    <div className="cm-list">
                        {points && !results.length && <p>{filters.place && !local.length ? "No mapped complaints in this area." : points.length ? "No reports match these filters." : "No complaints yet."}</p>}
                        {results.slice(0, limit).map(p => <button key={p.id} aria-pressed={selectedId === p.id}
                            onClick={() => {
                                if (!hasLocation(p)) return navigate("/report/" + p.id);
                                select(p.id);
                                if (window.matchMedia("(max-width: 800px)").matches)
                                    document.querySelector(".cm-map").scrollIntoView({ block: "center" });
                            }}>
                            <b style={{ background: colorOf(p) }} />
                            <div><strong>{p.category}</strong> <small>{complaintCode(p)}</small>
                                <div>{p.roadName || p.createdAt?.slice(0, 10)}</div>
                                {p.mergedIntoId != null && <div>Merged into {complaintCode({ id: p.mergedIntoId })}</div>}
                                {!hasLocation(p) && <div>No usable GPS · View report →</div>}
                                <small>{statusLabel(p.status)} · {p.priority}</small>
                            </div>
                        </button>)}
                        {limit < results.length && <button onClick={() => setLimit(limit + 40)}>Show more reports</button>}
                    </div>
                    {roads.length > 0 && <div className="cm-roads">
                        <h3>Road inspection priorities</h3>
                        <small>Filtered reports only. Each open issue adds 10, high or critical adds 15 more, and each issue filed in 90 days adds 5. Capped at 100.</small>
                        {roads.map(r => <button key={r.name} onClick={() => update({ ...filters, search: r.name })}>
                            {r.name} / {r.score} of 100 / {r.open} open of {r.count}
                            <small> / {r.monthly} reports per 30 days at the recent rate</small></button>)}
                    </div>}
                    <div className="cm-wards">
                        {wards.length > 0 && <select aria-label="Filter by ward" {...field("ward")}>
                            <option value="">All wards</option>
                            {wards.map((w, i) => <option key={i} value={i}>{w.name}</option>)}
                        </select>}
                        <label>Ward boundaries · GeoJSON<input type="file" accept=".geojson,.json" onChange={importWards} /></label>
                        {wards.length > 0 && <button onClick={() => { setWards([]); update({ ...filters, ward: "" }); }}>Remove boundaries</button>}
                        {wardError && <div role="alert">Choose a GeoJSON collection of ward polygons.</div>}
                    </div>
                </aside>
            </div>
        </main>
    </div>;
}
