import * as THREE from 'three';

// These buffers only store positive light without alpha. R11F_G11F_B10F
// uses 4 bytes instead of 8. EXT_color_buffer_half_float alone is not
// sufficient for this colour attachment, so retain RGBA16F there.
export function lightFormat(renderer) {
  return renderer.extensions.has('EXT_color_buffer_float')
    ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type }
    : { format: THREE.RGBAFormat, type: THREE.HalfFloatType };
}
