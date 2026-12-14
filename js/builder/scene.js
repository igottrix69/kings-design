import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0e1a2e');

  // Soft gradient background via a large backdrop plane
  const bgGeom = new THREE.PlaneGeometry(30, 30);
  const bgMat = new THREE.ShaderMaterial({
    uniforms: {
      colorTop: { value: new THREE.Color('#1a2a40') },
      colorBot: { value: new THREE.Color('#0a1018') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform vec3 colorTop, colorBot;
      varying vec2 vUv;
      void main() { gl_FragColor = vec4(mix(colorBot, colorTop, vUv.y), 1.0); }
    `,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bgPlane = new THREE.Mesh(bgGeom, bgMat);
  bgPlane.position.z = -6;
  bgPlane.renderOrder = -1;
  scene.add(bgPlane);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  camera.position.set(0, 0.3, 5.0);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.5;
  controls.maxDistance = 12;
  controls.target.set(0, -0.1, 0);
  controls.maxPolarAngle = Math.PI * 0.85;

  // Floor for shadow catch
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(5, 64),
    new THREE.ShadowMaterial({ opacity: 0.25 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Light rigs — optimised for fabric rendering
  const rigs = {
    studio: makeRig([
      { type: 'dir', pos: [-2.5, 5, 5], intensity: 1.6, shadow: true, color: '#fff5ee' },
      { type: 'dir', pos: [3, 2, 3], intensity: 0.6, color: '#c8d8f0' },
      { type: 'dir', pos: [-1, 1, -4], intensity: 0.5, color: '#d0dce8' },
      { type: 'dir', pos: [0, -1, 2], intensity: 0.2, color: '#e0e8f0' },
      { type: 'hemi', skyColor: '#d0e0f8', groundColor: '#2a3a52', intensity: 0.8 },
    ]),
    softbox: makeRig([
      { type: 'dir', pos: [2, 4, 5], intensity: 1.2, shadow: true, color: '#ffffff' },
      { type: 'dir', pos: [-2, 4, 5], intensity: 1.2, color: '#ffffff' },
      { type: 'dir', pos: [0, 0, -3], intensity: 0.3, color: '#c0d0e8' },
      { type: 'hemi', skyColor: '#e0e8f8', groundColor: '#3a4a62', intensity: 0.9 },
    ]),
    dramatic: makeRig([
      { type: 'dir', pos: [5, 5, 3], intensity: 2.0, shadow: true, color: '#ffe8c8' },
      { type: 'dir', pos: [-4, 1, -3], intensity: 0.5, color: '#4a7ac8' },
      { type: 'hemi', skyColor: '#6080a0', groundColor: '#1a2d4e', intensity: 0.3 },
    ]),
  };

  let currentRig = null;
  function setLighting(name) {
    if (currentRig) currentRig.forEach(l => scene.remove(l));
    currentRig = rigs[name] || rigs.studio;
    currentRig.forEach(l => scene.add(l));
  }
  setLighting('studio');

  const garmentGroup = new THREE.Group();
  scene.add(garmentGroup);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();

  let turntable = false;
  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const dt = clock.getDelta();
    if (turntable) garmentGroup.rotation.y += dt * 0.6;
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return {
    scene, camera, renderer, controls, garmentGroup,
    setLighting,
    setBackground(hex) { scene.background = new THREE.Color(hex); },
    setTurntable(v) { turntable = v; },
    resize,
    resetView() {
      camera.position.set(0, 0.3, 5.0);
      controls.target.set(0, -0.1, 0);
      garmentGroup.rotation.set(0, 0, 0);
      controls.update();
    },
  };
}

function makeRig(specs) {
  const out = [];
  for (const s of specs) {
    let l;
    if (s.type === 'dir') {
      l = new THREE.DirectionalLight(s.color || '#fff', s.intensity);
      l.position.set(...s.pos);
      if (s.shadow) {
        l.castShadow = true;
        l.shadow.mapSize.set(2048, 2048);
        l.shadow.camera.left = -3; l.shadow.camera.right = 3;
        l.shadow.camera.top = 3; l.shadow.camera.bottom = -3;
        l.shadow.camera.near = 0.1; l.shadow.camera.far = 20;
        l.shadow.bias = -0.0003;
        l.shadow.radius = 4;
      }
    } else if (s.type === 'hemi') {
      l = new THREE.HemisphereLight(s.skyColor || '#ffffff', s.groundColor || '#444444', s.intensity);
    } else {
      l = new THREE.AmbientLight(s.color || '#fff', s.intensity);
    }
    out.push(l);
  }
  return out;
}
