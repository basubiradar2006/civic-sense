import test from "node:test";
import assert from "node:assert/strict";
import { isPhonePlaceholder, preferredCamera, cameraError, requestCamera, startPreview } from "../src/lib/camera.js";

test("permission returning after cancel releases the camera", async () => {
    const session = new AbortController();
    let stopped = false;
    const pending = requestCamera({getUserMedia:async()=>({getTracks:()=>[{stop:()=>{stopped=true;}}]})},false,"",session.signal);
    session.abort();
    assert.equal(await pending,null);
    assert.equal(stopped,true);
});

test("preview waits for a frame, independent of render timing",async()=>{
    const video = Object.assign(new EventTarget(),{play:async()=>{},paused:false,readyState:0});
    const stream = {};
    let ready = false;
    const pending = startPreview(video,stream,new AbortController().signal).then(()=>{ready=true;});
    await Promise.resolve();
    assert.equal(video.srcObject,stream);
    assert.equal(ready,false);
    Object.assign(video,{videoWidth:1280,videoHeight:720,readyState:3});
    video.dispatchEvent(new Event("playing"));
    await pending;
    assert.equal(ready,true);
});

test("microphone denied retries with video only",async()=>{
    const stream = {};
    const calls=[];
    const devices={getUserMedia:async opts=>{
        calls.push(opts.audio);
        if (opts.audio) throw new DOMException("Mic blocked","NotAllowedError");
        return stream;
    }};
    assert.equal(await requestCamera(devices,true,"",new AbortController().signal),stream);
    assert.deepEqual(calls,[true,false]);
});

test("camera busy and permissions produce different guidance",()=>{
    assert.match(cameraError({name:"NotReadableError"}),/busy/);
    assert.match(cameraError({name:"NotAllowedError"}),/permission/);
});

test("prefer the UVC laptop webcam over the Windows phone feed without overriding normal mobile selection",()=>{
    const phone = {deviceId:"poco", label:"POCO X6 Neo Windows Virtual Camera"};
    const laptop = {deviceId:"usb", label:"USB2.0 HD UVC WebCam"};
    assert.equal(preferredCamera([phone,laptop]),"usb");
    assert.equal(preferredCamera([laptop,phone]),"usb");
    assert.equal(preferredCamera([phone]),"");
    assert.equal(preferredCamera([{label:"Front camera",deviceId:"front"},{label:"Rear camera",deviceId:"rear"}]),"");
});

test("white central icon on a black field is blocked while normal frames pass",()=>{
    const data = new Uint8ClampedArray(128*72*4);
    const check = () => isPhonePlaceholder(data,128,72);
    assert.equal(check(),false);
    for (let y=27;y<=45;y++) {
        const offset = (y*128+59)*4;
        data.fill(255,offset,offset+4);
    }
    assert.equal(check(),true);
    data.fill(115,0,2000);
    assert.equal(check(),false);
});
