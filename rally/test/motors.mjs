import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motors, motorRPM, sampleRate } from '../src/motors.js';
import { vehicles } from '../src/vehicles.js';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const archive = JSON.parse(read('sound/sources.json'));
const credits = read('src/assets/engines-LICENSE.txt');

test('У каждой машины пять диапазонов тяги, два наката и свой сброс выхлопа', () => {
  assert.deepEqual(
    motors.map((v) => v.key),
    vehicles.map((v) => v.key),
  );
  assert.deepEqual(
    Object.keys(archive.motors),
    vehicles.map((v) => v.key),
  );
  const recordings = new Set();
  for (const spec of motors) {
    const bands = JSON.parse(read('sound/recordings/' + spec.key + '.json'));
    const source = archive.motors[spec.key];
    assert.equal(bands.length, 8);
    assert.equal(motorRPM(spec, 0.16), spec.idle);
    assert.equal(motorRPM(spec, 1.03), spec.redline);
    assert.equal(bands[0][0], spec.idle);
    assert.equal(bands[4][0], spec.redline);
    assert.ok(bands[5][0] < 0 && bands[6][0] < bands[5][0]);
    assert.deepEqual(
      bands.map(([rpm]) => rpm),
      [...source.segments.map(([rpm]) => rpm), 0],
    );
    for (const [i, [rpm, code]] of bands.entries()) {
      if (i > 0 && i < 5) assert.ok(bands[i - 1][0] < rpm);
      assert.ok(!recordings.has(code), spec.key);
      recordings.add(code);
      const data = Buffer.from(code, 'base64');
      assert.ok(data.length > sampleRate * 0.12 && data.length < sampleRate * 0.6);
      const decoded = Float32Array.from(data, (b) => {
        const n = (b - 128) / 127;
        return (Math.sign(n) * (128 ** Math.abs(n) - 1)) / 127;
      });
      const rms = Math.sqrt(decoded.reduce((sum, v) => sum + v * v, 0) / data.length);
      assert.ok(rms > 0.075 && rms < 0.32, spec.key + ' ' + i);
      assert.ok(decoded.every((v) => Number.isFinite(v) && Math.abs(v) < 1));
      if (rpm)
        assert.ok(Math.abs(decoded.at(-1) - decoded[0]) < 0.42, 'Щелчок на стыке ' + spec.key + ' ' + i);
      else assert.equal(decoded[0] + decoded.at(-1), 0);
    }
    for (const src of [...source.segments.map((row) => row[1]), source.cut[0]]) {
      const asset = archive.sources[src];
      assert.match(asset.sha256, /^[a-f0-9]{64}$/);
      for (const field of ['title', 'artist', 'license', 'terms', 'page'])
        assert.ok(credits.includes(asset[field]));
    }
  }
});
