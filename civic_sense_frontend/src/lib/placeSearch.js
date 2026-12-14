import { hasLocation, inWard, readWards } from "./mapData.js";
import local from "./localPlaces.json" with { type: "json" };

const types = new Set(["city", "town", "municipality", "state", "province", "region", "village", "district"]);
const aliases = new Map([
    ["bagalkot", "bagalkote"], ["bagalakote", "bagalkote"], ["belgaum", "belagavi"],
    ["bengalore", "bengaluru"], ["bangalore", "bengaluru"], ["bangaluru", "bengaluru"],
    ["bengalooru", "bengaluru"], ["ಬೆಂಗಳೂರು", "bengaluru"],
]);
const localMatches = new Map();
const cache = new Map();
let nextRequest = 0;

export function parsePlaces(rows) {
    const places = [];
    for (const row of rows) {
        const type = row.addresstype === "state_district" ? "district" : row.addresstype || row.type;
        if (!types.has(type) || !row.display_name || row.boundingbox?.length !== 4) continue;
        const [south, north, west, east] = row.boundingbox.map(Number);
        if (!(south >= -90 && south < north && north <= 90 && west >= -180 && west < east && east <= 180)) continue;
        let boundary = null;
        if (["Polygon", "MultiPolygon"].includes(row.geojson?.type)) {
            [boundary] = readWards({ type: "FeatureCollection", features: [{ geometry: row.geojson }] });
        }
        const name = row.display_name.split(",")[0];
        places.push({ name, label: row.display_name, type, bounds: [[south, west], [north, east]], boundary });
    }
    return places.sort((a, b) => Number(a.type === "district") - Number(b.type === "district"));
}

export function inPlace(point, place) {
    const [[south, west], [north, east]] = place.bounds;
    return hasLocation(point) && point.latitude >= south && point.latitude <= north
        && point.longitude >= west && point.longitude <= east
        && (!place.boundary || inWard(point, place.boundary));
}

// Explicit submissions only. Don't send complaint details or GPS to the geocoder.
export async function searchPlaces(query, signal) {
    signal.throwIfAborted();
    const [first, ...rest] = query.trim().toLowerCase().replace(/\s+/g, " ").split(/\s*,\s*/);
    const shortName = first.replace(/(?: city)?(?: karnataka)?(?: india)?$/, "");
    const name = aliases.get(shortName) || shortName;
    if (Object.hasOwn(local.places, name) && rest.every(s => ["karnataka", "india"].includes(s))) {
        if (!localMatches.has(name)) localMatches.set(name, parsePlaces(local.places[name]));
        return localMatches.get(name);
    }
    const city = aliases.get(first) || first;
    const key = [city, ...rest].join(", ");
    if (cache.has(key)) return cache.get(key);
    // Cancelled searches must not reserve slots and delay later submissions.
    while (nextRequest > Date.now()) {
        await new Promise(resolve => setTimeout(resolve, nextRequest - Date.now()));
        signal.throwIfAborted();
    }
    nextRequest = Date.now() + 1050;
    const params = new URLSearchParams({
        q: key, format: "jsonv2", polygon_geojson: "1",
        polygon_threshold: "0.0005", limit: "6", "accept-language": "en",
    });
    const endpoint = import.meta.env?.VITE_PLACE_SEARCH_URL || "https://nominatim.openstreetmap.org/search";
    const response = await fetch(endpoint + "?" + params, { signal });
    if (!response.ok) throw new Error("Place search unavailable");
    const places = parsePlaces(await response.json());
    if (cache.size >= 20) cache.delete(cache.keys().next().value);
    cache.set(key, places);
    return places;
}
