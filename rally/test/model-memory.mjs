import test from 'node:test';
import assert from 'node:assert/strict';
import { retainModel } from '../src/model-memory.js';

test('Гараж, соперник и призрак освобождают общие буферы обеих сеток только после последнего владельца', () => {
  const freed = [];
  const asset = (name) => ({ dispose: () => freed.push(name) });
  const full = asset('кузов'),
    far = asset('дальний'),
    map = asset('ливрея');
  const model = [full];
  const garage = retainModel(model),
    grid = retainModel(model),
    ghost = retainModel(model);
  garage.add(full);
  garage.add(map);
  grid.add(full);
  grid.add(far);
  grid.add(map);
  ghost.add(full);
  garage.release();
  grid.release();
  grid.release();
  assert.deepEqual(freed, []);
  ghost.release();
  assert.deepEqual(freed, ['кузов', 'ливрея', 'дальний']);
  const next = retainModel(model);
  next.add(full);
  ghost.release();
  next.release();
  assert.deepEqual(freed, ['кузов', 'ливрея', 'дальний', 'кузов']);
});

test('Смена машины освобождает только ресурсы её модели', () => {
  const released = [];
  const body = (id) => ({ dispose: () => released.push(id) });
  const a = body(1),
    b = body(2);
  const x = retainModel(a),
    y = retainModel(b);
  x.add(a);
  y.add(b);
  x.release();
  assert.deepEqual(released, [1]);
  y.release();
  assert.deepEqual(released, [1, 2]);
});
