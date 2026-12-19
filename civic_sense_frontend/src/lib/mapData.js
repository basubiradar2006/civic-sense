import { complaintCode } from "./format.js";

export const COLORS = {
    CRITICAL: "#ff0000", HIGH: "#ed641d", MEDIUM: "#edb014",
    LOW: "#2872cc", UNASSESSED: "#64748b", RESOLVED: "#13835c",
};

export function colorOf(point) {
    if (point.priority === "CRITICAL") return COLORS.CRITICAL;
    return point.status === "RESOLVED" ? COLORS.RESOLVED : COLORS[point.priority] || COLORS.UNASSESSED;
}

export function hasLocation(p) {
    return Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 85.05112878
        && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;
}

// Keep the actual marker at its GPS position. Move just the artwork, using
// nearby free screen cells. The line from the pin tip identifies the address.
export function pinOffsets(positions, width, height) {
    const step = 34;
    const occupied = new Map();
    const next = new Map();
    const offsets = [[0, 0]];
    for (let radius = 1; radius <= 12; radius++) {
        for (let i = -radius; i < radius; i++) {
            offsets.push([i, -radius], [radius, i], [-i, radius], [-radius, -i]);
        }
    }
    offsets.sort(([a,b], [c,d]) => a*a + b*b - c*c - d*d);
    return positions.map(({ x, y }) => {
        const col = Math.round(x / step), row = Math.round(y / step);
        const origin = x + "," + y;
        const visible = x >= 0 && y >= 0 && x <= width && y <= height;
        for (let i = next.get(origin) || 0; i < offsets.length; i++) {
            const [a,b] = offsets[i];
            const key = (col + a) + "," + (row + b);
            if (occupied.has(key)) continue;
            const dx = a * step, dy = b * step;
            if (i && visible && (x + dx < 16 || x + dx > width - 16 || y + dy < 35 || y + dy > height - 20)) continue;
            let collision = false;
            for (let u = -1; u <= 1 && !collision; u++) {
                for (let v = -1; v <= 1; v++) {
                    const pin = occupied.get((col + a + u) + "," + (row + b + v));
                    if (pin && Math.abs(pin.x - x - dx) < 30 && Math.abs(pin.y - y - dy) < 33) {
                        collision = true;
                        break;
                    }
                }
            }
            if (collision) continue;
            occupied.set(key, { x: x + dx, y: y + dy });
            next.set(origin, i + 1);
            return [dx, dy];
        }
        return [0, 0];
    });
}

export function filterPoints(points, filters) {
    const query = filters.search?.trim().toLowerCase();
    return points.filter(p => {
        const date = p.createdAt?.slice(0, 10);
        return (!filters.category || p.category === filters.category)
            && (!filters.priority || p.priority === filters.priority)
            && (!filters.status || p.status === filters.status)
            && (!filters.from || (date && date >= filters.from))
            && (!filters.to || (date && date <= filters.to))
            && (!query || [complaintCode(p), p.category, p.roadName].some(s => s?.toLowerCase().includes(query)));
    });
}

export function recurringRoads(points) {
    const roads = new Map();
    for (const p of points) {
        if (p.mergedIntoId != null) continue;
        const name = p.roadName?.trim();
        if (!name || !["Pothole", "Road Damage", "Road Collapse"].includes(p.category)) continue;
        const key = name.toLowerCase();
        const item = roads.get(key) || { name, count: 0 };
        item.count++;
        roads.set(key, item);
    }
    return [...roads.values()].filter(r => r.count > 1).sort((a, b) => b.count - a.count);
}

function validRing(ring) {
    return Array.isArray(ring) && ring.length >= 4
        && ring.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
            && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
        && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
}

export function readWards(data) {
    if (data?.type !== "FeatureCollection" || !Array.isArray(data.features) || !data.features.length)
        throw new Error("Expected a GeoJSON feature collection.");
    return data.features.map((feature, index) => {
        const { type, coordinates } = feature?.geometry || {};
        const polygons = type === "Polygon" ? [coordinates] : type === "MultiPolygon" ? coordinates : null;
        if (!Array.isArray(polygons) || !polygons.length ||
            !polygons.every(p => Array.isArray(p) && p.length && p.every(validRing)))
            throw new Error("Expected closed ward polygons.");
        const props = feature.properties || {};
        return { name: String(props.name ?? props.WARD_NAME ?? props.ward ?? props.WARD_NO ?? index + 1), polygons };
    });
}

function insideRing(ring, x, y) {
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
        const [a, b] = ring[i - 1], [c, d] = ring[i];
        if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
    }
    return inside;
}

export function inWard(point, ward) {
    const contains = ring => insideRing(ring, point.longitude, point.latitude);
    return ward.polygons.some(([outer, ...holes]) => contains(outer) && !holes.some(contains));
}

// Relative inspection demand, not a surveyed pavement condition rating.
export function inspectionRows(points, asOf) {
    const rows = new Map();
    for (const point of points) {
        const name = point.roadName?.trim();
        if (!name || point.mergedIntoId != null ||
            !["Pothole", "Road Damage", "Road Collapse"].includes(point.category)) continue;
        const key = name.toLowerCase();
        const row = rows.get(key) || { name, count: 0, open: 0, recent: 0, high: 0 };
        row.count++;
        if (point.status !== "RESOLVED") {
            row.open++;
            if (["HIGH", "CRITICAL"].includes(point.priority)) row.high++;
        }
        const age = asOf - Date.parse(point.createdAt);
        if (age >= 0 && age < 90 * 86400000) row.recent++;
        rows.set(key, row);
    }
    return [...rows.values()].filter(r => r.count > 1).map(r => ({
        ...r, score: Math.min(100, r.open * 10 + r.high * 15 + r.recent * 5),
        monthly: (r.recent / 3).toFixed(1),
    })).sort((a,b) => b.score - a.score || b.count - a.count);
}
