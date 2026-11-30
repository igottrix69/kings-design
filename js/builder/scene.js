import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050a14');

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0.9, 0.35, 5.6);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.5;
  controls.maxDistance = 12;
  controls.target.set(0, 0, 0);

  // Floor for shadow
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(4, 64),
    new THREE.ShadowMaterial({ opacity: 0.35 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.4;
  floor.receiveShadow = true;
  scene.add(floor);

  // Light rigs
  const rigs = {
    studio: makeRig([
      { type: 'dir', pos: [-3.5, 4.5, 4], intensity: 1.2, shadow: true, color: '#ffffff' },  // key, upper-left
      { type: 'dir', pos: [3, 1.5, 2], intensity: 0.3, color: '#a8c6ff' },                    // fill, right
      { type: 'dir', pos: [0, 2, -3], intensity: 0.35, color: '#c0d0e8' },                    // rim, from behind
      { type: 'hemi', skyColor: '#b0c8f0', groundColor: '#1a2240', intensity: 0.45 },
    ]),
    softbox: makeRig([
      { type: 'dir', pos: [2, 3, 4], intensity: 0.8, shadow: true, color: '#ffffff' },
      { type: 'dir', pos: [-2, 3, 4], intensity: 0.8, color: '#ffffff' },
      { type: 'amb', intensity: 0.55, color: '#ffffff' },
    ]),
    dramatic: makeRig([
      { type: 'dir', pos: [5, 4, 3], intensity: 1.4, shadow: true, color: '#ffe8c8' },
      { type: 'dir', pos: [-4, 1, -2], intensity: 0.5, color: '#4a7ac8' },
      { type: 'amb', intensity: 0.18, color: '#1a2d4e' },
    ]),
  };

  let currentRig = null;
  function setLighting(name) {
    if (currentRig) currentRig.forEach(l => scene.remove(l));
    currentRig = rigs[name] || rigs.studio;
    currentRig.forEach(l => scene.add(l));
  }
  setLighting('studio');

  // Garment holder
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
      camera.position.set(0.9, 0.35, 5.6);
      controls.target.set(0, 0, 0);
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
        l.shadow.mapSize.set(1024, 1024);
        l.shadow.camera.left = -3; l.shadow.camera.right = 3;
        l.shadow.camera.top = 3; l.shadow.camera.bottom = -3;
        l.shadow.camera.near = 0.1; l.shadow.camera.far = 20;
        l.shadow.bias = -0.0005;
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
