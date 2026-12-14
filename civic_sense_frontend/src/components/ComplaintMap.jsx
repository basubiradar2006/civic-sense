import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import { HeatLayer } from "leaflet.heat";
import "leaflet/dist/leaflet.css";
import { complaintCode, statusLabel } from "../lib/format";
import { COLORS, colorOf, pinOffsets } from "../lib/mapData";

const city = [15.8497, 74.4977];
const coords = p => [p.latitude, p.longitude];

function frame(map, points, animate = false) {
    if (!points.length) map.setView(city, 13);
    else map.fitBounds(points.map(coords), { padding: [52, 58], maxZoom: 17, animate });
}

function makePin(p, select) {
    const pin = document.createElement("span");
    pin.style.backgroundColor = colorOf(p);
    const line = document.createElement("i");
    const graphic = document.createElement("div");
    graphic.append(line, pin);
    const title = [complaintCode(p), p.category, p.priority, statusLabel(p.status)].join(" · ");
    return L.marker(coords(p), {
        title, alt: title, critical: p.priority === "CRITICAL", riseOnHover: true,
        icon: L.divIcon({ className: "cm-pin", iconSize: [28, 34], iconAnchor: [14, 32], html: graphic }),
    }).on("click", () => select(p.id));
}

function showPins(map, markers) {
    const layer = L.layerGroup(markers).addTo(map);
    function arrange() {
        const size = map.getSize();
        const positions = markers.map(m => map.latLngToContainerPoint(m.getLatLng()));
        pinOffsets(positions, size.x, size.y).forEach(([dx, dy], index) => {
            const graphic = markers[index].options.icon.options.html;
            const line = graphic.firstElementChild;
            line.style.width = Math.hypot(dx, dy) + "px";
            line.style.transform = "rotate(" + Math.atan2(dy, dx) + "rad)";
            graphic.lastElementChild.style.transform = "translate(" + dx + "px," + dy + "px) rotate(-45deg)";
        });
    }
    arrange();
    map.on("zoomend resize", arrange);
    return () => {
        map.off("zoomend resize", arrange);
        layer.remove();
    };
}

function focusPlace(map, place) {
    map.stop().flyToBounds(place.bounds, { padding: [24, 32], maxZoom: 16, duration: 0.38 });
}

export default function ComplaintMap({ points, heat, clustered, select, selected, wards, wardIndex, fitKey, place }) {
    const container = useRef(null);
    const mapRef = useRef(null);
    const framed = useRef(null);
    const [tileError, setTileError] = useState(false);
    const [locationError, setLocationError] = useState(false);

    useEffect(() => {
        const map = L.map(container.current, {
            maxZoom: 19, minZoom: 1, zoomSnap: 0.25, zoomDelta: 0.5,
            wheelDebounceTime: 30, wheelPxPerZoomLevel: 95, inertia: true,
            zoomAnimation: true, markerZoomAnimation: true,
        }).setView(city, 13);
        mapRef.current = map;
        framed.current = null;
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19, keepBuffer: 4, updateWhenZooming: false,
        }).addTo(map);
        tiles.on("tileerror", () => setTileError(true));
        tiles.on("tileload", () => setTileError(false));
        let position;
        map.on("locationfound", ({ latlng }) => {
            position?.remove();
            position = L.circleMarker(latlng, { color: "#fff", fillColor: "#254cef", fillOpacity: 1, radius: 8 })
                .bindTooltip("Your location").addTo(map);
            map.flyTo(latlng, 16, { duration: 0.65 });
        });
        map.on("locationerror", () => setLocationError(true));
        const observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(container.current);
        return () => {
            observer.disconnect();
            map.stopLocate();
            map.off("locationfound locationerror");
            map.remove();
        };
    }, []);

    useEffect(() => {
        if (place) {
            if (framed.current !== fitKey && wardIndex === "") focusPlace(mapRef.current, place);
            framed.current = fitKey;
        } else if (framed.current !== fitKey && (points.length || framed.current?.place)) {
            frame(mapRef.current, points);
            framed.current = fitKey;
        }
    }, [points, fitKey, place, wardIndex]);

    useEffect(() => {
        if (!place) return;
        const style = { interactive: false, color: "#0f766e", weight: 2, fillOpacity: 0.035 };
        const outline = place.boundary
            ? L.geoJSON({ type: "MultiPolygon", coordinates: place.boundary.polygons }, { interactive: false, style })
            : L.rectangle(place.bounds, { ...style, dashArray: "6 6" });
        outline.addTo(mapRef.current);
        return () => outline.remove();
    }, [place]);

    useEffect(() => {
        const map = mapRef.current;
        const boundaries = L.layerGroup().addTo(map);
        wards.forEach(({ name, polygons }, index) => {
            const label = document.createElement("span");
            label.textContent = name;
            const layer = L.geoJSON({ type: "MultiPolygon", coordinates: polygons }, {
                style: { color: "#55419a", weight: 2, fillOpacity: 0.04 },
            }).bindTooltip(label, { sticky: true }).addTo(boundaries);
            if (String(index) === wardIndex) map.fitBounds(layer.getBounds(), { padding: [12, 12] });
        });
        return () => boundaries.remove();
    }, [wards, wardIndex]);

    useEffect(() => {
        const map = mapRef.current;
        if (heat) {
            const layer = new HeatLayer(points.map(coords), {
                radius: 23, blur: 17, minOpacity: 0.32, max: 4, maxZoom: 11,
                gradient: { 0.15: "#2074e0", 0.4: "#00c7ad", 0.65: "#ffdf38", 1: "#e41936" },
            }).addTo(map);
            return () => layer.remove();
        }
        const markers = points.map(p => makePin(p, select));
        if (!clustered) return showPins(map, markers);
        const clusters = new MarkerClusterGroup({
            maxClusterRadius: 34, showCoverageOnHover: false, animate: true,
            iconCreateFunction: cluster => {
                const urgent = cluster.getAllChildMarkers().some(m => m.options.critical);
                return L.divIcon({
                    className: urgent ? "cm-cluster cm-urgent" : "cm-cluster",
                    iconSize: [40, 40], html: String(cluster.getChildCount()),
                });
            },
        });
        clusters.addLayers(markers);
        clusters.addTo(map);
        return () => clusters.remove();
    }, [points, heat, clustered, select]);

    const { id, latitude, longitude } = selected || {};
    useEffect(() => {
        if (id == null) return;
        const map = mapRef.current;
        const location = [latitude, longitude];
        const zoom = Math.max(17, map.getZoom());
        const target = map.project(location, zoom).subtract([0, map.getSize().x < 560 ? 55 : 0]);
        map.flyTo(map.unproject(target, zoom), zoom, { duration: 0.55 });
        const highlight = L.circleMarker(location, {
            radius: 17, weight: 3, color: "#103d39", fillOpacity: 0.12, interactive: false,
        }).addTo(map);
        return () => highlight.remove();
    }, [id, latitude, longitude]);

    return <section className="cm-map" aria-label="Complaint locations">
        <div ref={container} className="cm-canvas" aria-label="Interactive city map" />
        {place && !selected && <div className="cm-place-name" role="status">
            <strong>{place.name} {place.type}</strong> · {points.length ? points.length + " mapped" : "No matching GPS reports"}
        </div>}
        <div className="cm-tools">
            <button onClick={() => {
                select(null);
                if (place && !points.length) focusPlace(mapRef.current, place);
                else frame(mapRef.current, points, true);
            }}>Fit results</button>
            <button onClick={() => { select(null); setLocationError(false); mapRef.current.locate({ timeout: 10000 }); }}>My location</button>
        </div>
        {(tileError || locationError) && <div className="cm-warning" role="status">
            {locationError ? "Location unavailable. Check browser permissions." : "Street tiles unavailable. Check your connection."}
            <button onClick={() => { setTileError(false); setLocationError(false); }}>Dismiss</button>
        </div>}
        {selected && <article className="cm-selection">
            <button aria-label="Close selection" onClick={() => select(null)}>×</button>
            <span className="cp-eyebrow">{complaintCode(selected)} · {selected.priority}</span>
            <h3>{selected.category}</h3>
            <div>{selected.roadName} {selected.roadName && " · "}{statusLabel(selected.status)}</div>
            <small>{selected.createdAt?.slice(0, 10)} · {selected.mergedIntoId != null
                ? "Merged into " + complaintCode({ id: selected.mergedIntoId })
                : (selected.reportCount || 1) + (selected.reportCount > 1 ? " reports" : " report")}</small>
            <Link to={"/report/" + selected.id}>View complaint →</Link>
        </article>}
        <div className="cm-legend">
            {heat ? <>Lower density <i /> Higher density</> :
                Object.entries(COLORS).map(([name, color]) => <span key={name}>
                    <b style={{ background: color }} />{name.toLowerCase()}</span>)}
        </div>
    </section>;
}
