import test from "node:test";
import assert from "node:assert/strict";
import { csv, performanceRows } from "../src/lib/performance.js";
import { nearestFirst } from "../src/lib/field.js";

test("summary excludes merged submissions and unknown repair times", () => {
    const reports = [
        {status:"RESOLVED", createdAt:"2026-09-01T08:30", resolvedAt:"2026-09-01T10:00", rating:4},
        {status:"RESOLVED"},
        {status:"PENDING", escalated:true},
        {status:"PENDING", mergedIntoId:42},
    ];
    assert.deepEqual(performanceRows(reports, () => "Centre"), [
        {name:"Centre",total:3,resolved:2,percent:67,overdue:1,hours:"1.5",rating:"4.0"},
    ]);
});

test("quoted CSV preserves commas and neutralizes spreadsheet formulas", () => {
    assert.equal(csv([['a,b','=1+1','"']]), '"a,b","\'=1+1",""""');
});

test("stop planner measures each leg from the previous job", () => {
    const jobs = [2,-1,-3].map(longitude => ({latitude:0,longitude}));
    assert.deepEqual(nearestFirst(jobs,{latitude:0,longitude:0}).map(j => j.longitude),[-1,-3,2]);
    assert.equal(jobs[0].longitude,2);
});
