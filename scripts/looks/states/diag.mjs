// Diagnosis only, never merged: why the stand-in microphone fails in Safari's engine, and what the 30 s click is.
import { areas } from './states.mjs';
import { launch, open, origins } from './harness.mjs';
const item = areas.voice.find(([name]) => name === 'recording');
const { steps, ...options } = item[2];
const browser = await launch('webkit');
{
  const { page, ctx } = await open(browser, { origin: origins.main, pathname: item[1], look: 'plain', width: 390, ...options });
  console.log('### parts', JSON.stringify(await page.evaluate(async () => {
    const out = { has: Boolean(navigator.mediaDevices), secure: isSecureContext, gum: String(navigator.mediaDevices?.getUserMedia).slice(0, 60), MediaRecorder: typeof MediaRecorder, MediaStream: typeof MediaStream, dest: typeof AudioContext.prototype.createMediaStreamDestination, src: typeof AudioContext.prototype.createMediaStreamSource, wasm: typeof WebAssembly };
    try { out.asked = String(await navigator.mediaDevices.getUserMedia({ audio: true })); } catch (e) { out.asked = e.name + ': ' + e.message; }
    let ctx; try { ctx = new AudioContext(); out.state = ctx.state; out.rate = ctx.sampleRate; } catch (e) { out.ctx = String(e); }
    let d; try { d = ctx.createMediaStreamDestination(); out.tracks = d.stream.getAudioTracks().length; } catch (e) { out.destErr = e.name + ': ' + e.message; }
    try { ctx.createMediaStreamSource(d.stream); out.srcOk = true; } catch (e) { out.srcErr = e.name + ': ' + e.message; }
    try { ctx.createMediaStreamSource(new MediaStream()); out.emptyOk = true; } catch (e) { out.emptyErr = e.name + ': ' + e.message; }
    try { const s = ctx.createScriptProcessor(4096, 1, 1); let n = 0; const o = ctx.createOscillator(); o.connect(s); s.connect(ctx.destination); s.onaudioprocess = () => { n += 1; }; o.start(); await ctx.resume().catch((e) => { out.resume = String(e); }); out.after = ctx.state; await new Promise((r) => { const c = new MessageChannel(); let i = 0; c.port1.onmessage = () => (i++ < 200000 ? c.port2.postMessage(0) : r()); c.port2.postMessage(0); }); out.blocks = n; } catch (e) { out.spErr = String(e); }
    return out;
  }).catch((e) => e.message.slice(0, 400))));
  await ctx.close();
}
const chromium = await launch('chromium');
const run = async (n) => {
  for (const [engine, b, side, look] of [['webkit', browser, 'on', 'dawn'], ['webkit', browser, 'main', 'plain'], ['chromium', chromium, 'main', 'plain']]) {
    const t = Date.now();
    try {
      const { page, ctx } = await open(b, { origin: origins[side], pathname: item[1], look, width: 390, ...options });
      try { await steps(page); console.log(`worker ${n} ${engine} ${side}: ok in ${Date.now() - t} ms`); } catch (e) { console.log(`worker ${n} ${engine} ${side}: ${Date.now() - t} ms: ${e.message.slice(0, 1800)}`); }
      await ctx.close();
    } catch (e) { console.log(`worker ${n} ${engine} ${side} OPEN: ${e.message.slice(0, 500)}`); }
  }
};
await Promise.all([1, 2, 3].map(run));
await browser.close(); await chromium.close();
