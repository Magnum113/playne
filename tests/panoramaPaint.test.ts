// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { observePanoramaTiles, panoramaPaint } from '../src/panoramaPaint';
let root: HTMLDivElement;
beforeEach(() => {
 vi.useFakeTimers();
 vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
 vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
 root = document.createElement('div'); document.body.append(root);
});
afterEach(() => { root.remove(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('waits for visible images before letting a timed round start', async () => {
 const img = document.createElement('img'); root.append(img);
 let complete=false;
 Object.defineProperty(img,'complete',{get:()=>complete});
 vi.spyOn(img,'getBoundingClientRect').mockReturnValue({width:100} as DOMRect);
 const ready=vi.fn(); const task=panoramaPaint(root,new AbortController().signal).then(ready);
 await vi.advanceTimersByTimeAsync(1500); expect(ready).not.toHaveBeenCalled();
 complete=true; img.dispatchEvent(new Event('load'));
 await vi.advanceTimersByTimeAsync(900); await task; expect(ready).toHaveBeenCalledTimes(1);
});
it('cancels an old panorama without starting its timer', async () => {
 const controller=new AbortController();
 const task=panoramaPaint(root,controller.signal);
 const check=expect(task).rejects.toThrow('Cancelled'); controller.abort(); await check;
 await vi.advanceTimersByTimeAsync(15000); expect(vi.getTimerCount()).toBe(0);
});
it('fails a stuck image gate so the screen can offer retry', async () => {
 const img=document.createElement('img'); root.append(img);
 Object.defineProperty(img,'complete',{value:false});
 vi.spyOn(img,'getBoundingClientRect').mockReturnValue({width:100} as DOMRect);
 const task=panoramaPaint(root,new AbortController().signal);
 const check=expect(task).rejects.toThrow('Panorama paint timeout');
 await vi.advanceTimersByTimeAsync(12000); await check;
});

function canvasView(browser = "Chrome/130.0") {
  let report!: (list: { getEntries: () => object[] }) => void;
  vi.stubGlobal("PerformanceObserver", class {
    constructor(cb: typeof report) { report = cb; }
    disconnect = vi.fn();
    observe = vi.fn();
  });
  vi.stubGlobal("PerformanceResourceTiming", class { get responseStatus() { return 0; } });
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(browser);
  const controller = new AbortController();
  const tiles = observePanoramaTiles("active", controller.signal);
  root.append(document.createElement("canvas"));
  const task = panoramaPaint(root, controller.signal, tiles);
  function tile(status: number, pano = "active", zoom = 0, bytes = 0) {
    report({ getEntries: () => [{
      name: "https://streetviewpixels-pa.googleapis.com/v1/tile?panoid=" + pano + "&zoom=" + zoom,
      responseStatus: status, decodedBodySize: bytes,
    }] });
  }
  return { task, tile };
}

it("does not mistake an empty canvas or a previous panorama for a loaded image", async () => {
  const { task, tile } = canvasView();
  const ready = vi.fn();
  task.then(ready);
  tile(200, "previous");
  await vi.advanceTimersByTimeAsync(8200);
  expect(ready).not.toHaveBeenCalled();
  tile(200);
  await vi.advanceTimersByTimeAsync(350);
  await task;
  expect(ready).toHaveBeenCalledTimes(1);
});

it.each([0, 403, 503])("rejects a blocked base tile (%i) even without follow-up requests", async status => {
  const { task, tile } = canvasView();
  const check = expect(task).rejects.toMatchObject({ reason: "tiles_failed" });
  tile(status);
  await vi.advanceTimersByTimeAsync(1600);
  await check;
});

it("allows successful imagery during the retry grace period", async () => {
  const { task, tile } = canvasView();
  tile(503);
  await vi.advanceTimersByTimeAsync(500);
  tile(200);
  await vi.advanceTimersByTimeAsync(500);
  await task;
});

it("does not block a renderer that hides successful cross-origin response codes", async () => {
  const { task, tile } = canvasView("Version/18.0 Mobile Safari/605.1");
  const ready = vi.fn();
  task.then(ready);
  tile(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(ready).toHaveBeenCalledTimes(1);
});

it("reports a stalled canvas separately from a blocked image", async () => {
  const { task } = canvasView();
  const check = expect(task).rejects.toMatchObject({ reason: "paint_timeout" });
  await vi.advanceTimersByTimeAsync(12100);
  await check;
});

it("resumes a hidden tab without timing out or starting the clock in the background", async () => {
  let hidden = true;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const { task, tile } = canvasView();
  const ready = vi.fn();
  task.then(ready);
  tile(200);
  await vi.advanceTimersByTimeAsync(24000);
  expect(ready).not.toHaveBeenCalled();
  hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(500);
  await task;
  expect(ready).toHaveBeenCalledTimes(1);
});

it("ignores small pending icons and repeated changes to controls", async () => {
  const img = document.createElement("img");
  Object.defineProperty(img, "complete", { value: false });
  vi.spyOn(img, "getBoundingClientRect").mockReturnValue({ width: 20 } as DOMRect);
  root.append(img);
  const ready = vi.fn();
  const task = panoramaPaint(root, new AbortController().signal).then(ready);
  for (let i=0; i<10; i++) {
    root.append(document.createElement("span"));
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(ready).toHaveBeenCalledTimes(1);
  await task;
});
