// Звук двигателя и снега синтезируется в браузере.
let ctx, out, engine, sub, filter, motor, snow, noise, skid, tyre;
let enabled = true;
try {
  enabled = localStorage.getItem('rally.sound') !== 'off';
} catch {}
export const audible = () => enabled;
export function toggle() {
  enabled = !enabled;
  try {
    localStorage.setItem('rally.sound', enabled ? 'on' : 'off');
  } catch {}
  if (enabled) wake();
  else silence();
}
export function wake() {
  if (!enabled) return;
  try {
    if (ctx) {
      ctx.resume().catch(() => {});
      return;
    }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain();
    out.gain.value = 0.42;
    out.connect(ctx.destination);
    engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    sub = ctx.createOscillator();
    sub.type = 'square';
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.5;
    motor = ctx.createGain();
    motor.gain.value = 0;
    engine.connect(filter);
    sub.connect(filter);
    filter.connect(motor).connect(out);
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate),
      data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource(),
      pass = ctx.createBiquadFilter();
    source.buffer = buffer;
    noise = buffer;
    source.loop = true;
    pass.type = 'bandpass';
    pass.frequency.value = 1400;
    pass.Q.value = 0.5;
    snow = ctx.createGain();
    snow.gain.value = 0;
    source.connect(pass).connect(snow).connect(out);
    tyre = ctx.createBiquadFilter();
    tyre.type = 'bandpass';
    tyre.Q.value = 10;
    skid = ctx.createGain();
    skid.gain.value = 0;
    source.connect(tyre).connect(skid).connect(out);
    source.start();
    engine.start();
    sub.start();
  } catch {
    ctx = null;
  }
}
export function silence() {
  if (!ctx) return;
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
}
export function beep(start = false) {
  if (!ctx || !enabled) return;
  const tone = ctx.createOscillator(),
    amp = ctx.createGain(),
    t = ctx.currentTime;
  out.gain.setTargetAtTime(0.42, t, 0.01);
  tone.frequency.value = start ? 1040 : 570;
  amp.gain.setValueAtTime(0.2, t);
  amp.gain.exponentialRampToValueAtTime(0.001, t + (start ? 0.52 : 0.18));
  tone.connect(amp).connect(out);
  tone.start();
  tone.stop(t + 0.6);
}
export function crash(force) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime;
  const hit = ctx.createBufferSource(),
    tone = ctx.createBiquadFilter(),
    level = ctx.createGain();
  hit.buffer = noise;
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(1900 + 5000 * force, t);
  tone.frequency.exponentialRampToValueAtTime(84, t + 0.23);
  level.gain.setValueAtTime(Math.min(0.97, 0.23 + 1.84 * force), t);
  level.gain.exponentialRampToValueAtTime(0.001, t + 0.31);
  hit.connect(tone).connect(level).connect(out);
  hit.start(t);
  hit.stop(t + 0.32);
}
export function rev(car, waiting, formula = false) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime,
    hz = 32 + car.rpm * (formula ? 226 : document.body.dataset.mode === 'city' ? 132 : 105);
  out.gain.setTargetAtTime(0.42, t, 0.05);
  engine.frequency.setTargetAtTime(hz, t, 0.025);
  sub.frequency.setTargetAtTime(hz * 0.5, t, 0.025);
  filter.frequency.setTargetAtTime(180 + 1300 * car.rpm * (0.35 + 0.65 * car.thr), t, 0.025);
  motor.gain.setTargetAtTime(waiting ? 0.05 : 0.07 + 0.075 * car.thr, t, 0.025);
  const asphalt = document.body.dataset.mode === 'city';
  tyre.frequency.setTargetAtTime(740 + 6 * car.v + 165 * Math.sin(23 * t) * Math.abs(car.sl), t, 0.045);
  skid.gain.setTargetAtTime(
    waiting || !asphalt ? 0 : 0.57 * (car.skid || 0) * Math.min(1, car.v / 19),
    t,
    0.045,
  );
  snow.gain.setTargetAtTime(
    waiting
      ? 0
      : car.air > 0.03
        ? 0.01
        : (asphalt ? 0.069 : 0.12) * Math.min(1, car.v / 50) * (1 + 3 * Math.abs(car.sl)),
    t,
    0.025,
  );
}
