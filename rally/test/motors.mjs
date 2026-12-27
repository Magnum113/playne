import test from 'node:test';
import assert from 'node:assert/strict';
import { bank } from '../sound/plugin.mjs';
import { motors, motorRPM, sampleRate } from '../src/motors.js';
import { vehicles } from '../src/vehicles.js';

test('Всем моделям соответствуют пять собственных звуковых диапазонов и шкала тахометра', async () => {
  const sound = JSON.parse(await bank());
  assert.deepEqual(
    motors.map((v) => v.key),
    vehicles.map((v) => v.key),
  );
  assert.equal(sound.length, vehicles.length);
  const recordings = new Set();
  for (const [id, bands] of sound.entries()) {
    const spec = motors[id];
    assert.equal(bands.length, 5);
    assert.equal(motorRPM(spec, 0.16), spec.idle);
    assert.equal(motorRPM(spec, 1.03), spec.redline);
    assert.equal(bands[0][0], spec.idle);
    assert.ok(bands[4][0] > 0.95 * spec.redline);
    let last = 0;
    for (const [rpm, code] of bands) {
      assert.ok(rpm > last && rpm <= spec.redline);
      last = rpm;
      assert.ok(!recordings.has(code), spec.key);
      recordings.add(code);
      const data = Buffer.from(code, 'base64');
      assert.ok(data.length > sampleRate * 0.21 && data.length < sampleRate);
      const peak = data.reduce((max, x) => Math.max(max, Math.abs(x - 128)), 0);
      assert.ok(peak > 90 && peak <= 127);
    }
  }
});
