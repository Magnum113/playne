import * as THREE from 'three';
import { venues } from './gp/venues.js';
import { nightSky, lightsAtNight } from './gp/districts.js';
import { makeTrack } from './gp/scenery.js';
import { evening } from './harbor.js';
import { U, V } from './world.js';

// Same meshes, surface, landmarks and time of day as in the asphalt race.
// Cars, damage, weapons and camera stay in the shared battle renderer.
export async function buildVenue(scene, renderer, track, mobile, sun, fill) {
  const night = !!venues[track.key].night;
  const dir = (night ? V(-0.397, 1, -0.28) : V(0.295, Math.tan((13 * Math.PI) / 180), -0.955)).normalize();
  U.sunD.value.copy(dir);
  const lamps = night ? lightsAtNight(scene, track) : null;
  const sky = new THREE.HemisphereLight(0xfffbff, 0xa1adba, 0.59);
  scene.add(sky);
  const [world] = await Promise.all([
    makeTrack(scene, track, { mobile }),
    evening(scene, renderer, night ? nightSky : true),
  ]);
  if (night) {
    U.sunC.value.set(0.31, 0.44, 0.69);
    sun.color.set(0xd0e3ff);
    sun.intensity = 2.61;
    sky.color.set(0x9caef8);
    sky.groundColor.set(0x765996);
    sky.intensity = 0.93;
    fill.color.set(0xecfaff);
    scene.fog.color.setRGB(0.043, 0.055, 0.126);
    scene.fog.density = 0.00254;
    scene.backgroundIntensity = 1.04;
    scene.environmentIntensity = 2.44;
  } else {
    sun.color.setRGB(1, 0.7, 0.46);
    sun.intensity = 10.4;
    U.sunC.value.set(9.44, 6.12, 3.45);
    scene.fog.color.setRGB(0.86, 0.89, 1.03);
    scene.fog.density = 0.00268;
  }
  return {
    dir,
    night,
    roadMaterial: world.roadMaterial,
    surfaces: world.surfaces,
    update(s, frustum, sun) {
      world.update(s, frustum, null, sun);
      lamps?.(s);
    },
  };
}
