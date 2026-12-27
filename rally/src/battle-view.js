import * as T from 'three';
import { HZ } from './race.js';
import { LAP, LAPS } from './circuit.js';
import { armorGeometry, displayRadius } from './battle-body.js';
import { battleEffects } from './battle-effects.js';
import { equipment } from './battle-models.js';
import { previewYaw, selectedKit } from './battle-hud.js';
import { barrel, collected, supplyPass } from './battle.js';
import { mounts, slotX, gunHeight, weaponScale, rebootTicks } from './armory.js';
import { clamp, sm } from './course.js';

const TAU = Math.PI * 2;
const forward = new T.Vector3(),
  matrix = new T.Matrix4(),
  turn = new T.Euler();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Полёт отсчитывается от момента взрыва. Манёвр не изменяет пройденную
// дистанцию и таймер, а при перерисовке того же кадра поза воспроизводится.
function tumble(car, event, age, player) {
  const scale = 1 - sm(age, 1.76, 2.13);
  if (!scale) {
    car.root.visible = false;
    return;
  }
  const t = clamp(age / 1.16, 0, 1),
    side = event.seed % 2 === 0 ? 1 : -1;
  const speed = Math.hypot(event.vx, event.vz);
  const forwardTravel =
    (1 - (1 - t) ** 2) * Math.min(player ? 0.23 : 0.41, (player ? 7 : 12) / Math.max(1, speed));
  const bounce = clamp((age - 1.16) / 0.49, 0, 1);
  const lift = 4 * t * (1 - t) * (player ? 2.89 : 3.85) + 2.7 * bounce * (1 - bounce);
  const spin = t * t * (3 - 2 * t);
  const drift = side * t * (player ? 1.14 : 2.16);
  car.root.matrix.makeRotationFromEuler(
    turn.set(
      -Math.PI * spin + 0.3 * Math.sin(bounce * Math.PI),
      -event.h + side * spin * 2.9,
      side * (TAU * spin + 0.21 * t),
      'YXZ',
    ),
  );
  car.root.matrix.scale(forward.setScalar(scale));
  car.root.matrix.setPosition(
    event.x + event.vx * forwardTravel + Math.cos(event.h) * drift,
    event.y + lift + 0.72 * spin,
    event.z + event.vz * forwardTravel + Math.sin(event.h) * drift,
  );
  car.root.matrix.multiply(matrix.makeTranslation(0, -0.7, 0));
  car.root.matrixWorldNeedsUpdate = true;
}

// В витрине учитываем весь круг, описанный бамперами при повороте,
// и реальное свободное место между заголовком и кнопками.
export function frameGarage(cam, vehicle, hero, lookHeight) {
  const narrow = cam.aspect < 1.08;
  const w = innerWidth,
    h = innerHeight;
  const setup = document.querySelector('#menu .setup');
  const left = narrow ? 0 : setup.closest('.intro').getBoundingClientRect().right;
  const right = narrow ? w : w - Math.min(27, w * 0.02);
  const top = document.querySelector('#menu .battleTools').getBoundingClientRect().bottom;
  const bottom = narrow
    ? setup.getBoundingClientRect().top
    : document.querySelector('#menu .best').getBoundingClientRect().top;
  const d = Math.hypot(cam.position.x - hero.x, cam.position.z - hero.z);
  const eye = cam.position.y - hero.y,
    pitch = Math.atan2(lookHeight - eye, d);
  const radius = displayRadius(vehicle);
  const low = Math.tan(Math.atan2(-eye, d - radius) - pitch);
  const high = Math.tan(Math.atan2(mounts[vehicle][0] + 1.23 - eye, d - 1.6) - pitch);
  const span = radius / Math.sqrt(d * d - radius * radius);
  const focus = Math.min(((right - left) * 0.46) / span, (Math.max(60, bottom - top) * 0.94) / (high - low));
  cam.fov = T.MathUtils.radToDeg(2 * Math.atan(h / (2 * focus)));
  cam.updateProjectionMatrix();
  cam.projectionMatrix.elements[8] = 1 - (left + right) / w;
  cam.projectionMatrix.elements[9] = (top + bottom + (low + high) * focus) / h - 1;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

function markers(cam) {
  const tags = [1, 2, 3].map(() => {
    const tag = document.createElement('span');
    tag.className = 'enemyTag';
    tag.append(document.createElement('i'));
    document.getElementById('targetTags').append(tag);
    return tag;
  });
  const point = new T.Vector3(),
    sight = document.getElementById('gunsight');
  return (race) => {
    const b = race.battle,
      player = b.units[0];
    const me = race.cars[0],
      axis = barrel(me, race.grid[0], 0, -slotX(0, race.grid[0]));
    point.set(axis.x + axis.dx * 24, axis.y + axis.slope * 24, axis.z + axis.dz * 24).project(cam);
    sight.hidden = !!(
      player.down ||
      point.z >= 1 ||
      point.z < 0 ||
      Math.abs(point.x) > 0.97 ||
      Math.abs(point.y) > 0.82
    );
    sight.classList.toggle('confirm', race.frame - player.scoreAt < 16);
    sight.style.transform =
      'translate3d(' +
      Math.round(((1 + point.x) * innerWidth) / 2) +
      'px,' +
      Math.round(((1 - point.y) * innerHeight) / 2) +
      'px,0)';
    tags.forEach((tag, k) => {
      const i = k + 1,
        u = b.units[i],
        p = race.cars[i];
      const dist = point.copy(p).distanceTo(cam.position);
      point.y += mounts[race.grid[i]][0] + 1.17 + Math.min(1.9, dist * 0.023);
      point.project(cam);
      tag.hidden = !!(
        u.down ||
        race.times[i] !== null ||
        dist > 88 ||
        point.z > 1 ||
        point.z < 0 ||
        Math.abs(point.x) > 0.932 ||
        point.y > 0.79 ||
        point.y < -0.65
      );
      if (tag.hidden) return;
      tag.style.setProperty('--hp', u.hp / 100);
      tag.classList.toggle('safe', !!u.shield);
      tag.classList.toggle('struck', race.frame - u.hitAt < 12);
      tag.style.transform =
        'translate3d(' +
        Math.round(((1 + point.x) * innerWidth) / 2) +
        'px,' +
        Math.round(((1 - point.y) * innerHeight) / 2) +
        'px,0) scale(' +
        clamp(1.25 - dist * 0.009, 0.62, 1.14) +
        ')';
    });
  };
}

function supplyModels(scene, models) {
  const pools = [[], []],
    used = [0, 0];
  const base = new T.RingGeometry(0.72, 0.79, 40);
  base.rotateX(-Math.PI / 2);
  const glow = [0xffb21e, 0x33ff96].map(
    (color) =>
      new T.MeshBasicMaterial({
        color: new T.Color(color).multiplyScalar(3.2),
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: T.DoubleSide,
      }),
  );
  function make(k) {
    const c = models.box(k),
      ring = new T.Mesh(base, glow[k]);
    scene.add(c, ring);
    const item = { c, ring };
    pools[k].push(item);
    return item;
  }
  // Both supply materials must participate in the staging render.
  for (const k of [0, 1]) {
    const { c, ring } = make(k);
    c.visible = ring.visible = false;
  }
  return (race, time) => {
    used.fill(0);
    if (race)
      for (const box of race.battle.boxes) {
        const car = race.cars[0],
          lap = race.circuit ? 0 : supplyPass(box, car, race.city);
        const d = box.s + lap * LAP - car.s;
        if (d < -20 || d > 153 || collected(box, 0, lap) || (race.city && !race.circuit && box.s + lap * LAP >= LAPS * LAP))
          continue;
        const k = Number(box.repair),
          { c, ring } = pools[k][used[k]++] ?? make(k);
        const rise = reduced ? 0 : Math.sin(time * 3 + box.s) * 0.088;
        c.visible = ring.visible = true;
        c.scale.setScalar(1.25 + sm(d, 20, 95) * 0.74);
        c.rotation.y = -box.angle + rise * 1.35;
        c.position.set(box.x, box.y + 0.687 + rise, box.z);
        ring.position.set(box.x, box.y + 0.091, box.z);
        ring.rotation.set(box.slope || 0, -box.angle, 0, 'YXZ');
        ring.scale.setScalar(1.1 + rise * 1.45);
      }
    pools.forEach((pool, k) => {
      for (let j = used[k]; j < pool.length; j++) pool[j].c.visible = pool[j].ring.visible = false;
    });
  };
}

export function battleView(effects, cam, reflection) {
  const models = equipment(reflection);
  const fire = battleEffects(effects, models);
  const assemblies = new WeakMap(),
    skins = new Map();
  const supplies = supplyModels(effects, models),
    showTargets = markers(cam);
  const maskColor = new T.Color(reflection ? 0xffead8 : 0xfff0d7);

  function fit(car, id, kit) {
    const key = id * 3 + kit[0];
    const current = assemblies.get(car);
    if (current?.key === key && current.heavy === kit[1]) return current;
    if (current) car.root.remove(current.node);
    if (!skins.has(key)) skins.set(key, armorGeometry(id, kit[0]));
    const armor = skins.get(key);
    const node = new T.Group();
    node.add(models.mesh(armor.shell), models.glow(armor.leds));
    const [y, z] = mounts[id],
      rack = models.rack();
    rack.position.set(0, y, z);
    if (id === 10) rack.scale.x = 0.89;
    node.add(rack);
    const guns = kit.map((gun, k) => {
      const pivot = new T.Group(),
        body = models.gun(gun);
      pivot.position.set(slotX(k, id), y + gunHeight(k), z);
      body.scale.setScalar(weaponScale[gun]);
      pivot.add(body);
      node.add(pivot);
      return { pivot, body };
    });
    const data = { node, guns, key, heavy: kit[1] };
    car.root.add(node);
    assemblies.set(car, data);
    return data;
  }

  return {
    pose(car, i, race, time) {
      if (!car.root.visible) return;
      const unit = race?.battle?.units[i],
        id = car.vehicle || 0;
      const kit = unit?.kit || selectedKit();
      const { guns } = fit(car, id, kit);
      const frame = HZ * time;
      guns.forEach(({ body, pivot }, k) => {
        const age = unit ? Math.max(0, frame - unit.shotAt[k]) / HZ : 9;
        const kick = age > 0.2 ? 0 : Math.exp(-age * 18);
        pivot.rotation.x = (kit[k] === 5 ? 0.096 : 0) + kick * 0.099;
        body.position.z = (k ? 0.247 : 0.127) * kick;
        if (body.spin) body.spin.rotation.z = unit ? unit.shots * 0.65 + Math.min(age, 0.3) * 15 : 0;
      });
      if (!unit) {
        if (previewYaw) {
          car.root.matrix.multiply(matrix.makeRotationY(previewYaw));
          car.root.matrixWorldNeedsUpdate = true;
        }
        for (const wheel of car.wheels) wheel.visible = true;
        return;
      }
      const fall = (rebootTicks - unit.down + frame - race.frame) / HZ;
      for (let j = 0; j < car.wheels.length; j++)
        car.wheels[j].visible = !unit.down || j % 2 === 1 || fall < 0.115;
      if (unit.down) {
        const event = race.battle.events.findLast((e) => e.type === 'wreck' && e.i === i);
        if (event) tumble(car, event, Math.max(0, fall), i === 0);
        else car.root.visible = false;
      }
    },
    frame(race, cars, fill, time) {
      supplies(race, time);
      fill.color.copy(maskColor);
      fire(race, cars, fill, time);
      if (!race) return;
      showTargets(race);
    },
  };
}
