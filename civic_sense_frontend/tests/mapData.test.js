import test from "node:test";
import assert from "node:assert/strict";
import { inPlace, parsePlaces, searchPlaces } from "../src/lib/placeSearch.js";
import { COLORS, colorOf, filterPoints, inspectionRows, recurringRoads, readWards, inWard, hasLocation, pinOffsets } from "../src/lib/mapData.js";

const point = { id: 7, category: "Pothole", priority: "HIGH", status: "PENDING", roadName: "College Road",
    createdAt: "2026-12-01T23:59:59", latitude: 2, longitude: 3 };

test("city search keeps district as a separate option and shows the city first", () => {
    const result = { display_name: "Example", boundingbox: ["1","4","2","5"], geojson: { type:"Point" } };
    const places = parsePlaces([{ ...result, addresstype:"state_district" }, { ...result, addresstype:"city" }]);
    assert.deepEqual(places.map(p => p.type), ["city", "district"]);
    assert.equal(places[0].boundary, null);
    assert.ok(inPlace(point, places[0]));
    assert.ok(!inPlace({...point, latitude:null}, places[0]));
    assert.ok(!inPlace({...point, longitude:6}, places[0]));
});

test("local cities, districts and Karnataka resolve without network requests", async t => {
    const lookup = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected network request"); });
    const signal = new AbortController().signal;
    const [bagalkote, bagalkoteDistrict] = await searchPlaces("Bagalkot", signal);
    const [belagavi, belagaviDistrict] = await searchPlaces("Belgaum", signal);
    assert.equal(bagalkoteDistrict.type, "district");
    assert.equal(belagaviDistrict.type, "district");
    for (const query of ["Bengalore", "Bangalore", "Bengaluru", "ಬೆಂಗಳೂರು", "Bangalore, Karnataka", "bengalore city"]) {
        const [city] = await searchPlaces(query, signal);
        assert.equal(city.name, "Bengaluru");
        assert.ok(inPlace({ latitude:12.97, longitude:77.59 }, city));
        assert.ok(!inPlace({ latitude:15.85, longitude:74.5 }, city));
    }
    const [state] = await searchPlaces("Karnataka", signal);
    assert.equal(state.type, "state");
    assert.ok(inPlace({latitude:12.97, longitude:77.59}, state));
    assert.equal(lookup.mock.callCount(), 0);
    assert.ok(inPlace({latitude:16.185, longitude:75.697}, bagalkote));
    assert.ok(inPlace({latitude:15.85, longitude:74.5}, belagavi));
    assert.ok(!inPlace({latitude:15.85, longitude:74.5}, bagalkote));
});

test("state polygon excludes reports inside the map rectangle but outside the state", () => {
    const [state] = parsePlaces([{display_name:"Example", addresstype:"state", boundingbox:["0","8","0","8"],
        geojson:{type:"Polygon", coordinates:[[[0,0],[8,0],[0,8],[0,0]]]}}]);
    assert.ok(inPlace(point, state));
    assert.ok(!inPlace({...point, latitude:7}, state));
});

test("combined filters use inclusive report dates and match reference codes", () => {
    const filters = { search: "cp-0007", category: "Pothole", priority: "HIGH", status: "PENDING",
        from: "2026-12-01", to: "2026-12-01" };
    assert.deepEqual(filterPoints([point, {...point, status:"RESOLVED"}, {...point, createdAt:null}], filters), [point]);
    assert.deepEqual(filterPoints([point], { search:"college", from:"2026-12-02" }), []);
    assert.equal(colorOf({...point, status:"RESOLVED"}), COLORS.RESOLVED);
});

test("all critical pins are bright red, including resolved ones", () => {
    assert.equal(colorOf({priority:"CRITICAL", status:"RESOLVED"}), "#ff0000");
    assert.equal(colorOf({priority:"CRITICAL", status:"PENDING"}), "#ff0000");
});

test("overlapping reports separate without moving isolated pins", () => {
    const positions = Array.from({length: 25}, () => ({x:200, y:200}));
    const offsets = pinOffsets([...positions, {x:600, y:100}], 800, 450);
    assert.equal(new Set(offsets.slice(0,25).map(String)).size, 25);
    assert.deepEqual(offsets[25], [0,0]);
    assert.ok(hasLocation({...point, mergedIntoId:3}));
    assert.ok(!hasLocation({...point, latitude:null}));
    assert.ok(!hasLocation({...point, longitude:181}));
});

test("road counts exclude non-damage categories and merged report totals", () => {
    assert.deepEqual(recurringRoads([point, {...point, mergedIntoId:7}]), []);
    assert.deepEqual(recurringRoads([{...point, reportCount:7}, {...point, category:"Garbage"}]), []);
    assert.deepEqual(recurringRoads([point, {...point, id:8, roadName:"college road"}]), [{name:"College Road", count:2}]);
});

test("ward matching uses longitude first and excludes holes", () => {
    const ring = [[0,0],[4,0],[4,3],[0,3],[0,0]];
    const hole = [[1,1],[2,1],[2,2],[1,2],[1,1]];
    const wards = coordinates => readWards({type:"FeatureCollection", features:[
        {geometry:{type:"MultiPolygon", coordinates}}]});
    const [ward] = wards([[ring,hole]]);
    assert.ok(inWard(point, ward));
    assert.ok(!inWard({...point, latitude:1.5, longitude:1.5}, ward));
    assert.ok(!inWard({...point, latitude:4}, ward));
    assert.throws(() => wards([[ring.slice(1)]]));
});

test("inspection demand excludes merged reports and distinguishes resolved and old issues", () => {
    const [row] = inspectionRows([point, {...point,id:8,status:"RESOLVED",createdAt:"2025-01-01"},
        {...point,id:9,mergedIntoId:7}], Date.parse("2026-12-19"));
    assert.equal(row.score, 30);
    assert.equal(row.monthly, "0.3");
    assert.equal(row.count, 2);
});
