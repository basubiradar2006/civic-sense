import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { complaintCode, isVideo, statusLabel } from "../lib/format";
import Evidence from "./Evidence";

function Slide({ item }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <span role="status">Could not display this file.</span>;
    return <Evidence src={item.mediaUrl} video={isVideo(item)} controls playsInline
        alt={(item.workPhoto ? "Repair photo for " : "Report photo for ") + complaintCode({id:item.reportId})}
        onError={() => setFailed(true)} />;
}

export default function LocationGallery({ selected, select }) {
    const dialog = useRef(null);
    const [items, setItems] = useState(null);
    const [index, setIndex] = useState(0);
    const [attempt, setAttempt] = useState(0);
    const { id } = selected;

    useEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => element.close();
    }, []);

    useEffect(() => {
        let active = true;
        api("/api/complaints/" + id + "/map-media")
            .then(data => { if (active) setItems(data); })
            .catch(() => { if (active) setItems(false); });
        return () => { active = false; };
    }, [id, attempt]);

    const current = items?.[index];
    const multiple = items?.length > 1;
    const move = delta => setIndex(value => (value + delta + items.length) % items.length);
    const close = () => select(null);
    return <dialog ref={dialog} className="cm-gallery" aria-labelledby="location-heading"
        onCancel={close} onClick={event => { if (event.target === dialog.current) close(); }}
        onKeyDown={event => {
            if (!multiple || event.target.tagName === "VIDEO") return;
            if (event.key === "ArrowLeft") move(-1);
            if (event.key === "ArrowRight") move(1);
        }}>
        <div className="cm-gallery-body">
            <header>
                <button type="button" aria-label="Close location" onClick={close}>&times;</button>
                <span className="cp-eyebrow">{complaintCode(selected)} &middot; {selected.priority}</span>
                <h2 id="location-heading">{selected.category}</h2>
                <p>{[selected.roadName, statusLabel(selected.status), selected.createdAt?.slice(0,10)].filter(Boolean).join(" / ")}</p>
            </header>
            <div className="cm-gallery-frame">
                {items === null ? <span role="status">Loading photos...</span> :
                    items === false ? <div role="alert">Could not load photos. <button onClick={() => {
                        setItems(null);
                        setAttempt(value => value + 1);
                    }}>Retry</button></div> :
                    current ? <Slide key={current.mediaUrl} item={current} /> :
                    <span>No photos or videos for this location.</span>}
            </div>
            {multiple && <nav aria-label="Location photos">
                <button type="button" onClick={() => move(-1)}>Previous</button>
                <span aria-live="polite" aria-atomic="true">{index + 1} of {items.length}</span>
                <button type="button" onClick={() => move(1)}>Next &rarr;</button>
            </nav>}
            <footer>
                <small>{current ? (current.workPhoto ? "Repair photo" : isVideo(current) ? "Report video" : "Report photo")
                    + " / " + complaintCode({id:current.reportId}) : complaintCode(selected)}</small>
                <Link to={"/report/" + (current?.reportId ?? id)}>View complaint &rarr;</Link>
            </footer>
        </div>
    </dialog>;
}
