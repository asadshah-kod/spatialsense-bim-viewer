import * as THREE from 'three';

const SKY_COLOR = 0xffffff;
const GROUND_COLOR = 0x969696;
const HEMISPHERE_INTENSITY = 1.2;
const HEADLIGHT_INTENSITY = 0.6;

export function addFragmentsLights(scene: THREE.Scene): THREE.DirectionalLight {
  scene.add(new THREE.HemisphereLight(SKY_COLOR, GROUND_COLOR, HEMISPHERE_INTENSITY));
  const headlight = new THREE.DirectionalLight(0xffffff, HEADLIGHT_INTENSITY);
  scene.add(headlight);
  return headlight;
}

export function aimHeadlight(headlight: THREE.DirectionalLight, camera: THREE.Camera): void {
  camera.getWorldDirection(headlight.position).negate();
}
