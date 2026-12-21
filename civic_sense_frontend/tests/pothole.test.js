import test from "node:test";
import assert from "node:assert/strict";
import {dimensions,repairFinding,imageMeasurements} from "../src/lib/pothole.js";

const ref = [[0,0],[200,0],[200,100],[0,100]];
const hole = [[10,20],[130,20],[130,80],[10,80]];
test("pixel measurements flag clipped outlines without inventing a scale", () => {
    assert.equal(imageMeasurements([],200,100),null);
    assert.deepEqual(imageMeasurements(hole,200,100),{polygon:hole,span:"120 × 60 px",areaPx:7200,fraction:.36,clipped:false});
    assert.equal(imageMeasurements(ref,200,100).clipped,true);
});
test("calibration recovers real dimensions even with perspective", () => {
    const project = ([x,y]) => [(x+35)/(1+y/300),(y+6)/(1+y/300)];
    assert.deepEqual(dimensions(hole.map(project),ref.map(project),100,50),{width:30,length:60,area:1800});
});
test("missing, crossed and degenerate references give no measurements", () => {
    for (const corners of [[],[ref[0],ref[2],ref[1],ref[3]],ref.map(([x])=>[x,0])])
        assert.equal(dimensions(hole,corners,100,50),null);
    assert.equal(dimensions(hole,ref,0,50),null);
});
test("remaining damage is flagged and a missing detection never proves completion", () => {
    const yes={detections:[{}]}, no={detections:[]};
    assert.match(repairFinding(yes,yes), /remaining damage/);
    assert.match(repairFinding(yes,no), /Check the location/);
    assert.match(repairFinding(no,no), /manually/);
});
