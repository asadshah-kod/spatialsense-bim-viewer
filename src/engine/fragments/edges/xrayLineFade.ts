import * as THREE from 'three';

const FULL_UNTIL_METRES_PER_PIXEL = '0.015';
const FADED_FROM_METRES_PER_PIXEL = '0.08';
const FADED_ALPHA = '0.3';

const viewportSize = new THREE.Vector2();

export function fadeLinesWithPixelSize(material: THREE.Material) {
  const viewportHeight = { value: 1 };
  material.onBeforeRender = (renderer) => {
    viewportHeight.value = renderer.getSize(viewportSize).y || 1;
  };
  return (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    shader.uniforms.xrayViewportHeight = viewportHeight;
    shader.vertexShader =
      `uniform float xrayViewportHeight;\nvarying float vXrayFade;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
float xrayDepth = isPerspectiveMatrix( projectionMatrix ) ? -mvPosition.z : 1.0;
float metresPerPixel = 2.0 * xrayDepth / ( projectionMatrix[ 1 ][ 1 ] * xrayViewportHeight );
vXrayFade = mix( 1.0, ${FADED_ALPHA}, smoothstep( ${FULL_UNTIL_METRES_PER_PIXEL}, ${FADED_FROM_METRES_PER_PIXEL}, metresPerPixel ) );`,
      );
    shader.fragmentShader = `varying float vXrayFade;\n${shader.fragmentShader}`.replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      'vec4 diffuseColor = vec4( diffuse, opacity * vXrayFade );',
    );
  };
}
