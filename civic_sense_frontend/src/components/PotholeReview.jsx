import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { complaintCode, severityOf, severityScore, isVideo } from "../lib/format";
import { dimensions, repairFinding, imageMeasurements } from "../lib/pothole";
import Evidence from "./Evidence";
import AiAnalysisPanel from "./AiAnalysisPanel";
import "../styles/PotholeReview.css";

function Photo({ title, src, result, active, corners = [], prompts, onPoint, marked = false, outline }) {
    const size = result && !result.error ? result : null;
    const unit = size ? Math.max(size.width,size.height)/400 : 1;
    return <figure>
        <figcaption>{title}</figcaption>
        <div className="pv-stage">
            <div className="pv-image" style={size ? {
                aspectRatio: size.width + "/" + size.height,
                maxWidth: (size.width / size.height * 48) + "svh",
            } : {}}>
                {src && !isVideo({mediaUrl:src}) ? <Evidence src={src} alt={title} /> : <span>Photo unavailable</span>}
                {size && <svg viewBox={"0 0 "+size.width+" "+size.height} aria-label={marked ? "Pothole outlines" : "Reference corners"}
                    className={onPoint ? "pv-draw" : ""} onClick={onPoint ? event => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        onPoint([(event.clientX-rect.left)*size.width/rect.width,(event.clientY-rect.top)*size.height/rect.height]);
                    } : undefined}>
                    {marked && size.detections.map(({polygon},i) => {
                        const [x,y] = polygon.reduce((a,b) => a[1] < b[1] ? a : b);
                        return <g key={i}>
                            <polygon points={polygon.map(p=>p.join(",")).join(" ")} fillOpacity=".26"
                                strokeWidth={unit*2} fill={active===i ? "#ff533a" : "#ffbb28"}
                                stroke={active===i ? "#ff533a" : "#ffbb28"}/>
                            <text x={Math.min(size.width-22*unit,x)} y={Math.max(20*unit,y-3*unit)}
                                fontSize={16*unit} strokeWidth={3*unit}>{i+1}</text>
                        </g>;
                    })}
                    {outline?.length > 2 && <polygon points={outline.map(p=>p.join(",")).join(" ")}
                        fill="#00ddc433" stroke="#00ddc4" strokeWidth={unit*1.8} strokeLinejoin="round"/>}
                    {prompts?.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={4*unit} fill="#007561" stroke="white" strokeWidth={unit}/>)}
                    {!!corners.length && <polygon points={corners.map(p=>p.join(",")).join(" ")}
                        fill="#2dd4bf33" stroke="#2dd4bf" strokeWidth={unit*2}/>}
                    {corners.map(([x,y],i) => <g key={i}>
                        <circle cx={x} cy={y} r={4*unit} fill="#2dd4bf"/>
                        <text x={x+4*unit} y={y-4*unit} fontSize={14*unit} strokeWidth={2*unit}>{i+1}</text>
                    </g>)}
                </svg>}
            </div>
        </div>
        {marked && <p role="status">{!result ? "Analysing photo..." : result.error ||
            (size.detections.length ? size.detections.length+(size.detections.length === 1 ? " possible pothole" : " possible potholes") : "No pothole detected. Check manually.")}</p>}
    </figure>;
}

const percent = fraction => (100*fraction).toFixed(1)+"%";

export default function PotholeReview({ complaint: c, onClose, onReview, onInspect, busy }) {
    const modal = useRef(null);
    const [results,setResults] = useState({});
    const [proofs,setProofs] = useState([]);
    const [attempt,setAttempt] = useState(0);
    const [index,setIndex] = useState(0);
    const [proofIndex,setProofIndex] = useState(0);
    const [corners,setCorners] = useState([]);
    const [reference,setReference] = useState(["",""]);
    const [measuring,setMeasuring] = useState(false);
    const [depth,setDepth] = useState("");
    const [manual,setManual] = useState("");
    const [position,setPosition] = useState(c.hazardEvidence?.position || "");
    const [reason,setReason] = useState("");
    const [message,setMessage] = useState("");
    const path = "/api/complaints/"+c.id;
    const [saved,setSaved] = useState(null);
    const [mode,setMode] = useState("saved");
    const [prompts,setPrompts] = useState([]);
    const [working,setWorking] = useState(false);
    const original = saved && (!results.original || results.original.error)
        ? {...saved,detections:[]} : results.original;
    const [trace,setTrace] = useState(null);
    const guided = mode === "MobileSAM";
    const drawing = mode === "Manual";
    const correction = mode === "saved" ? saved?.polygon : trace;
    const tracing = correction != null;
    const source = mode === "saved" ? saved?.source : mode;
    const mask = original?.detections?.[index];
    const pixels = imageMeasurements(correction ?? mask?.polygon,original?.width,original?.height);
    const estimate = dimensions(pixels?.polygon,corners,Number(reference[0]),Number(reference[1]));
    const proof = proofs[proofIndex];
    const after = results[proof?.id];
    const pending = c.history?.at(-1)?.action === "INSPECTION_REQUESTED";
    const closed = c.status === "RESOLVED";
    const video = isVideo(c);

    useEffect(() => {
        const dialog = modal.current;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    useEffect(() => {
        let active = true;
        async function analyze(id) {
            let data;
            try {
                data = await api(path+"/potholes"+(id ? "?proofId="+id : ""),{method:"POST"});
            } catch (error) { data = {error:error.message}; }
            if (active) setResults(old => ({...old,[id || "original"]:data}));
        }
        async function run() {
            if (!active) return;
            if (!video) {
                try {
                    const outline = await api(path+"/potholes/outline");
                    if (active) setSaved(outline);
                } catch (error) { if (active) setMessage("Cannot load saved outline. "+error.message); }
            }
            if (!active) return;
            await analyze();
            if (!active) return;
            try {
                const photos = await api(path+"/work-photos");
                if (!active) return;
                photos.sort((a,b) => b.uploadedAt.localeCompare(a.uploadedAt) || b.id-a.id);
                setProofs(photos);
                for (const p of photos) {
                    if (!active) return;
                    await analyze(p.id);
                }
            } catch (error) { if (active) setMessage("Repair photos unavailable. "+error.message); }
        }
        const timer = setTimeout(run,0);
        return () => { active = false; clearTimeout(timer); };
    },[path,attempt,video]);

    function switchMode(next) {
        setMode(next);
        setTrace(next === "Manual" || next === "MobileSAM" ? [] : null);
        setPrompts([]); setManual(""); setDepth(""); setMessage(""); setReason("");
    }

    async function guide(points) {
        if (working || points.length>12) return;
        setPrompts(points); setTrace([]); setMessage("");
        if (!points.length) return;
        setWorking(true);
        try {
            const query = points.map(([x,y]) => [x/original.width,y/original.height]
                .map(n=>Math.max(0,Math.min(1,n)).toFixed(6)).join(",")).join(";");
            const result = await api(path+"/potholes?points="+encodeURIComponent(query),{method:"POST"});
            const polygon = result.model==="MobileSAM" && result.detections?.[0]?.polygon;
            if (polygon) setTrace(polygon);
            else setMessage("No connected outline found. Choose a different point or trace manually.");
        } catch (error) { setMessage(error.message); }
        finally { setWorking(false); }
    }

    async function saveOutline() {
        setWorking(true);
        try {
            const body = {width:original.width,height:original.height,polygon:trace,source};
            const outline = await api(path+"/potholes/outline",{method:"PUT",body});
            setSaved(outline); setMode("saved"); setTrace(null); setPrompts([]);
            setMessage("Outline saved for this photo. Severity unchanged.");
        } catch (error) { setMessage(error.message); }
        finally { setWorking(false); }
    }

    async function save(event) {
        event.preventDefault();
        const width = manual ? Number(manual) : estimate?.width;
        if (!width && !depth && !position) return setMessage("Enter a measurement or road position first.");
        const log = manual ? "Field width" : estimate ?
            (tracing ? source+" outline" : "YOLOv8s #"+(index+1))+" estimated "+estimate.width+" x "+estimate.length+" cm, "+estimate.area+
            " cm². Reference "+reference.join(" x ")+" cm at "+corners.map(p=>p.map(Math.round).join(",")).join(" / ") :
            "Manual review";
        try {
            const options = await api(path+"/severity/roads");
            const evidence = {...c.hazardEvidence, position:position || null};
            if (width) evidence.widthCm = width;
            if (depth) evidence.depthCm = Number(depth);
            const ok = await onReview(c,{evidence,roadId:options.roadId,priority:options.priority,
                reason:log+". "+reason.trim()});
            setMessage(ok ? "Review saved. Severity recalculated with existing priority overrides." :
                "Could not save. Check your measurements and retry.");
        } catch (error) { setMessage(error.message); }
    }

    return <dialog ref={modal} className="pv-dialog" onCancel={onClose} aria-labelledby="pv-title">
        <header><div><span className="cp-eyebrow">{complaintCode(c)} / Road inspection</span>
            <h2 id="pv-title">AI & YOLO analysis</h2></div>
            <button className="cp-btn cp-btn-ghost" onClick={onClose}>Close</button></header>
        <div style={{ padding: "0 0 14px" }}>
            <AiAnalysisPanel complaintId={c.id} role="OFFICER" budgetHint={c.budget} compact />
        </div>
        <div className="pv-layout">
            <section>
                <div className="pv-pair">
                    <Photo title="Original complaint" src={video ? null : c.mediaUrl} result={original}
                        corners={corners} onPoint={measuring && corners.length < 4 ? p=>setCorners([...corners,p]) : null}/>
                    <Photo title={tracing ? (mode==="saved" ? "Saved outline / " : "Preview / ")+source : "YOLO outlines"} src={video ? null : c.mediaUrl}
                        result={tracing ? original : results.original} active={index} marked={!tracing}
                        corners={drawing ? trace : []} outline={!drawing ? correction : null} prompts={prompts}
                        onPoint={drawing ? p=>setTrace([...trace,p]) : guided && !working ? p=>guide([...prompts,p]) : null}/>
                </div>
                {original?.detections && <fieldset disabled={working} className="pv-tabs pv-tools">
                    {saved && <button aria-pressed={mode==="saved"} onClick={()=>switchMode("saved")}>Saved outline</button>}
                    <button aria-pressed={!tracing} onClick={()=>switchMode("yolo")}>YOLO</button>
                    <button aria-pressed={guided} onClick={()=>switchMode("MobileSAM")}>Click to outline</button>
                    <button aria-pressed={drawing} onClick={()=>switchMode("Manual")}>Trace manually</button>
                    {(drawing || guided) && <>
                        <button disabled={guided ? !prompts.length : !trace.length}
                            onClick={()=>guided ? guide(prompts.slice(0,-1)) : setTrace(trace.slice(0,-1))}>Undo point</button>
                        <button disabled={!pixels} onClick={saveOutline}>{saved ? "Replace saved outline" : "Save outline"}</button>
                    </>}
                </fieldset>}
                {working && <p role="status">Processing outline...</p>}
                {guided && <p>Click inside the damage on the right. Add points inside missed areas, then check the outline before saving. {prompts.length}/12 points</p>}
                {drawing && <p>Tap around the visible edge in order on the right photo. Three or more points calculate the visible area.</p>}
                {tracing && <p>Only visible boundaries can be marked. Water may hide the underlying damage.</p>}
                {!tracing && !!original?.detections?.length && <>
                    <div className="pv-tabs">{original.detections.map((d,i) =>
                        <button key={i} aria-pressed={i===index} onClick={()=>{
                            if (index !== i) {
                                setIndex(i);
                                setDepth("");
                                setManual("");
                                setReason("");
                                setMessage("");
                            }
                        }}>#{i+1} / {percent(d.confidence)}</button>)}</div>
                    <p>Confidence is the model score for each detection. The percentage under image area shows how much of this photo it covers.</p>
                </>}
                {pixels && <>
                    <button className="cp-btn cp-btn-ghost" onClick={()=>{setMeasuring(!measuring);setCorners([]);}}>
                        {measuring ? "Remove calibration" : "Calibrate with a known rectangle"}</button>
                    {measuring && <div className="pv-calibrate">
                        <p>Use a flat rectangle of known size on the same road surface near the pothole. Click its four corners in order on the original photo, starting with the width edge. Skip this if no reference is visible.</p>
                        <div className="pv-pair">{["Width 1-2 (cm)","Height 2-3 (cm)"].map((label,i)=>
                            <label key={label}>{label}<input type="number" min="0.1" max="10000" step="any"
                                value={reference[i]} onChange={e=>setReference(reference.map((v,k)=>i===k?e.target.value:v))}/></label>)}</div>
                        <button className="cp-link-btn" onClick={()=>setCorners([])}>Reset corners ({corners.length}/4)</button>
                        {corners.length===4 && !estimate && <p role="alert">Check both dimensions and corner order. Use a larger reference if needed.</p>}
                    </div>}
                </>}
                {proof && <>
                    <h3>Repair comparison</h3>
                    <label>Repair photo<select value={proofIndex} onChange={e=>setProofIndex(Number(e.target.value))}>
                        {proofs.map((p,i)=><option key={p.id} value={i}>{i+1}. {new Date(p.uploadedAt).toLocaleString()}
                            {results[p.id]?.detections?.length ? " / Check damage" : ""}</option>)}</select></label>
                    <div className="pv-pair">
                        <Photo title="Before" src={video ? null : c.mediaUrl} result={original} marked active={index}/>
                        <Photo title="After" src={proof.photoUrl} result={after} marked/>
                    </div>
                    <p className="pv-alert">{after?.error || repairFinding(original,after)}</p>
                    {proof.reviewNote && <p>{proof.reviewNote}</p>}
                    {proofs.some(p=>results[p.id]?.detections?.length) && <p role="status">At least one work photo shows possible remaining damage. Check the dates and all flagged photos.</p>}
                </>}
                <button disabled={working} className="cp-link-btn" onClick={()=>{switchMode("saved");setIndex(0);setProofIndex(0);setResults({});setAttempt(attempt+1);}}>Refresh analysis and repair photos</button>
            </section>
            <aside>
                <span className="cp-eyebrow">Current priority</span>
                <h3>{severityOf(c)}{severityScore(c) != null && " / "+severityScore(c)}</h3>
                {pixels && <><h4>{tracing ? "Visible outline" : "Pothole #"+(index+1)}</h4>
                    {pixels.clipped && <p className="pv-alert">Outline reaches the image edge. Measurements may cover only part of the damage.</p>}
                    <dl>{[[tracing ? "Source" : "Confidence",tracing ? source : percent(mask.confidence)],
                        ["Image width × height",pixels.span],["Image area",pixels.areaPx+" px² / "+percent(pixels.fraction)],
                        ["Est. width",estimate ? estimate.width+" cm":"Uncalibrated"],
                        ["Est. length",estimate ? estimate.length+" cm":"Uncalibrated"],
                        ["Est. area",estimate ? estimate.area+" cm²":"Uncalibrated"]].map(([name,val])=>
                        <div key={name}><dt>{name}</dt><dd>{val}</dd></div>)}</dl></>}
                {pixels && !estimate && <p>For centimetres, calibrate using a known rectangle in this photo or enter field measurements.</p>}
                <p>Recorded width {c.hazardEvidence?.widthCm ? c.hazardEvidence.widthCm+" cm" : "unknown"} / depth {c.hazardEvidence?.depthCm ? c.hazardEvidence.depthCm+" cm" : "unknown"}</p>
                <p>Depth requires a separate measurement. Confirm that all recorded values refer to the selected pothole.</p>
                {!closed && <form onSubmit={save}>
                    <label>Measured width (cm)<input type="number" min="0.1" max="10000" step="any" value={manual}
                        placeholder={estimate ? "Use estimate "+estimate.width : "Keep recorded width"} onChange={e=>setManual(e.target.value)}/></label>
                    <label>Measured depth (cm)<input type="number" min="0.1" max="10000" step="any" value={depth}
                        placeholder="Keep recorded depth" onChange={e=>setDepth(e.target.value)}/></label>
                    <label>Road position<select value={position} onChange={e=>setPosition(e.target.value)}>
                        <option value="">Unknown</option><option value="SHOULDER">Shoulder</option>
                        <option value="TRAVEL_LANE">Travel lane</option><option value="JUNCTION">Junction</option>
                        <option value="FOOTPATH">Footpath</option></select></label>
                    <label>Officer review note<textarea required maxLength={220} value={reason} onChange={e=>setReason(e.target.value)}/></label>
                    <button disabled={!!busy || !reason.trim()} className="cp-btn cp-btn-primary">Approve inputs and recalculate</button>
                    <button type="button" className="cp-btn cp-btn-ghost" disabled={pending || !!busy} onClick={async ()=>{
                        const ok = await onInspect(c);
                        setMessage(ok ? "Inspection request recorded in complaint history." : "Could not record request.");
                    }}>{pending ? "Inspection requested" : "Request field inspection"}</button>
                </form>}
                <p role="status">{message}</p>
                <small>{original?.model || "YOLOv8s pothole"} / Officer approval required for changes</small>
            </aside>
        </div>
    </dialog>;
}
