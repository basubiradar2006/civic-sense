import { useEffect, useMemo, useRef, useState } from "react";
import { inPlace, searchPlaces } from "../lib/placeSearch";

export default function PlaceSearch({ place, onChange, points }) {
    const [query, setQuery] = useState("");
    const [choices, setChoices] = useState([]);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const request = useRef(null);
    const counts = useMemo(() => choices.map(area =>
        points?.filter(p => inPlace(p, area)).length), [choices, points]);
    useEffect(() => () => request.current?.abort(), []);

    function cancel() {
        request.current?.abort();
        setLoading(false);
        setMessage("");
    }

    async function submit(event) {
        event.preventDefault();
        if (!query.trim()) return;
        cancel();
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        const timeout = setTimeout(() => controller.abort("timeout"), 15000);
        try {
            const matches = await searchPlaces(query, controller.signal);
            if (controller.signal.aborted) return;
            if (!matches.length) {
                setMessage("No city or state found. Try adding the state or country.");
                return;
            }
            setChoices(matches);
            onChange(matches[0]);
        } catch {
            if (!controller.signal.aborted || controller.signal.reason === "timeout")
                setMessage("Place search is unavailable. Check your connection and retry.");
        } finally {
            clearTimeout(timeout);
            if (request.current === controller) setLoading(false);
        }
    }

    return <form className="cm-place" onSubmit={submit}>
        <input type="search" aria-label="City, district or state" placeholder="City, district or state"
            maxLength={120} value={query} onChange={event => {
                cancel();
                setQuery(event.target.value);
                if (!event.target.value && place) onChange(null);
            }} />
        <button className="cm-find" disabled={loading || !query.trim()}>{loading ? "Finding…" : "Search map"}</button>
        {place && <button type="button" onClick={() => { cancel(); setQuery(""); onChange(null); }}>Clear area</button>}
        {place && <div className="cm-area" role="status">
            {choices.map((choice, index) => <button key={index} type="button" title={choice.label}
                aria-pressed={choice === place} onClick={() => { cancel(); onChange(choice); }}>
                {choices.filter(c => c.name === choice.name && c.type === choice.type).length > 1 ? choice.label : choice.name}
                {" "}{choice.type}{counts[index] != null && " · " + counts[index] + " total"}
            </button>)}
            {!place.boundary && <span>Approximate area · municipal boundary unavailable</span>}
        </div>}
        {message && <div role="alert">{message}</div>}
    </form>;
}
