import { warmContacts } from './tyres.js';
import { debrisRig } from './debris-rig.js';
import { preparePanels } from './crumple.js';
import { prepareShadows, solidPart } from './shadows.js';
import { library } from './models.js';
import { glassShower } from './glass.js';
import { particleEffects } from './particles.js';
import { brakeSet } from './brakes.js';
import { moisture } from './asphalt.js';
import { crash } from './audio.js';
import { road } from './circuit.js';

export async function damageEffects(scene, winter) {
  const [discs] = await Promise.all([
    brakeSet(scene, library),
    preparePanels(library),
    prepareShadows(library),
  ]);
  const chips = glassShower(scene),
    particles = particleEffects(scene, winter);
  const debris = [];
  const flights = new WeakMap();
  function makePart(car, side) {
    const wing = side === 'wing';
    const { frame, offset } = wing
      ? { frame: car.wing.clone(true), offset: car.wing.position }
      : car.shell.detached(side);
    frame.visible = true;
    if (!wing) {
      frame.position.set(0, 0, 0);
      frame.quaternion.identity();
      frame.scale.setScalar(1);
    }
    frame.children.forEach(solidPart);
    return { rig: debrisRig(frame, wing, winter), offset };
  }
  function prepare(cars) {
    warmContacts();
    const spares = [];
    for (const car of cars) {
      if (!car.shell) continue;
      spares.push(...car.shell.prepare());
      if (!flights.has(car)) {
        const set = { nose: makePart(car, 'nose'), tail: makePart(car, 'tail') };
        if (car.wing) set.wing = makePart(car, 'wing');
        flights.set(car, set);
      }
    }
    return spares;
  }
  function launch(h, car, side, circuit) {
    if (!flights.has(car)) prepare([car]);
    const set = flights.get(car);
    let part = set[side];
    if (!part) return;
    // A repair pickup can restore a panel while the first one is still
    // airborne. The replacement needs its own body and local bounds.
    // The wing may also have switched geometry since the grid preview.
    const frame = part.rig.object;
    if (
      frame.parent ||
      (side === 'wing' && frame.children.some((m, i) => m.geometry !== car.wing.children[i].geometry))
    ) {
      part = set[side] = makePart(car, side);
    }
    let wall;
    if (!winter && h.kind === 'Wall') {
      const sign = Math.sign(h.d);
      wall = circuit ? circuit.road(h.s, sign * circuit.wall(h.s, sign)) : road(h.s, sign * 9.13);
    }
    part.rig.launch(h, part.offset, wall);
    scene.add(part.rig.object);
    debris.push({ hit: h, rig: part.rig });
  }
  let last, seen;
  function frame(race, cars) {
    chips.clear();
    // Смена камеры после финиша не должна запускать удар и осколки заново.
    if (race !== last && !race?.shot) {
      for (const part of debris) scene.remove(part.rig.object);
      debris.length = 0;
      seen = new WeakSet();
      particles.clear();
    }
    last = race;
    for (let i = 0; i < cars.length; i++) {
      const c = race?.cars[i];
      const edge = winter ? 2.93 : (race?.circuit?.half ?? 7);
      const rain = c && !winter && !race.circuit ? moisture(c.s, c.d) : 0;
      cars[i].coat?.state.advance(c, race?.time ?? 0, rain, c ? Math.abs(c.d) - edge : 0, !!race?.shot);
    }
    if (!race) return;
    for (let i = debris.length - 1; i >= 0; i--) {
      const part = debris[i],
        age = race.time - part.hit.time;
      if (age >= 2.22 || !race.events.includes(part.hit)) {
        scene.remove(part.rig.object);
        debris.splice(i, 1);
      }
    }
    const me = race.cars[0];
    for (const h of race.events) {
      const age = Math.max(0, race.time - h.time);
      if ((me.x - h.x) ** 2 + (me.z - h.z) ** 2 > 112 ** 2) continue;
      if (!seen.has(h)) {
        seen.add(h);
        if (age < 0.27) {
          particles.impact(h);
          crash(h.energy, h, h.glass ? 'Glass' : h.kind, me);
          const car = cars[h.i];
          car.coat?.state.mark(h);
          if (h.detached && car.wing) launch(h, car, 'wing', race.circuit);
          if (h.bumper && car.shell) launch(h, car, h.bumper, race.circuit);
        }
      }
      if (h.glass || h.kind === 'Window') chips.show(h, age);
    }
    for (const part of debris) part.rig.step(race.time - part.hit.time);
    particles.frame(race);
  }
  frame.prepare = prepare;
  frame.discs = discs;
  return frame;
}
