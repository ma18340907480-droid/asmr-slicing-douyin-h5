import * as THREE from 'three';
import { sliceGeometry } from './slicingGeometry.js';
import { getOBB, intersectOBB, projectedRadius } from './fragmentPhysics.js';

const host = document.querySelector('#canvasHost');
const stage = document.querySelector('#stage');
const ui = {
  coins: document.querySelector('#coins'), level: document.querySelector('#levelLabel'), objective: document.querySelector('#objective'),
  progress: document.querySelector('#progress'), progressText: document.querySelector('#progressText'), material: document.querySelector('#materialLabel'),
  hint: document.querySelector('#hint'), next: document.querySelector('#nextBtn'), reset: document.querySelector('#resetBtn'),
  sound: document.querySelector('#soundBtn'), modal: document.querySelector('#resultModal'), continue: document.querySelector('#continueBtn'),
  resultCopy: document.querySelector('#resultCopy'), combo: document.querySelector('#comboHud'), score: document.querySelector('#scoreHud'), flash: document.querySelector('#sliceFlash'), toast: document.querySelector('#toast')
};

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x171c29, 6, 15);
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
camera.position.set(0, 0.25, 7.4);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
const testMode = new URLSearchParams(location.search).has('test');
renderer.setPixelRatio(testMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.7)); // SwiftShader bottleneck: software raster at 1.7x DPR dominated 100-cycle test (5.2m local); production unchanged
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
host.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe5f3ff, 0x463c51, 2.0));
const key = new THREE.DirectionalLight(0xffe8d2, 3.0); key.position.set(-3, 5, 5); scene.add(key);
const rim = new THREE.PointLight(0x8ce8d0, 28, 12); rim.position.set(3, 1, -2); scene.add(rim);
const pinkLight = new THREE.PointLight(0xff9fbe, 18, 10); pinkLight.position.set(-3, -1, 2); scene.add(pinkLight);

const ground = new THREE.Mesh(new THREE.CircleGeometry(2.2, 64), new THREE.MeshBasicMaterial({ color: 0x8ea0b7, transparent: true, opacity: 0.055 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -1.48; ground.position.z = -0.2; scene.add(ground);
const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.008, 8, 100), new THREE.MeshBasicMaterial({ color: 0x9ef0cf, transparent: true, opacity: .24 }));
ring.rotation.x = Math.PI / 2; ring.position.y = -1.43; scene.add(ring);

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const cuttable = new THREE.Group(); scene.add(cuttable);
const palette = [
  { name: 'KINETIC SAND · PEACH', color: 0xf5a47f, rough: .83, target: 3, label: '切成 3 块', shape: 'sand' },
  { name: 'JELLY · MINT', color: 0x75d9bd, rough: .24, target: 4, label: '切成 4 块', shape: 'jelly' },
  { name: 'SOAP · LAVENDER', color: 0xb8a0ed, rough: .38, target: 3, label: '切成 3 块', shape: 'soap' },
  { name: 'FOAM · STRAWBERRY', color: 0xf27f9c, rough: .7, target: 5, label: '切成 5 块', shape: 'foam' }
];
let level = 0, coins = 120, pieces = 1, soundOn = true, audioCtx = null, active = null, dragging = false, swipeStart = null, lastCutAt = 0, complete = false;
let idleTime = 0, combo = 0, score = 0, lastSuccessfulCutAt = 0, swipeAudio = null, swipeAudioLastPoint = null, swipeAudioLastAt = 0;
let disposed = false, animationFrameId = 0, activePointerId = null;

function materialFor(color, roughness, cap = false) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: cap ? Math.min(.95, roughness + .08) : roughness, metalness: 0.02, clearcoat: cap ? 0.03 : .22, clearcoatRoughness: .32, side: THREE.DoubleSide });
}
function createShapeGeometry(shape) {
  let g;
  if (shape === 'soap') g = new THREE.IcosahedronGeometry(1, 2);
  else if (shape === 'foam') g = new THREE.DodecahedronGeometry(1, 3);
  else if (shape === 'jelly') g = new THREE.SphereGeometry(1, 36, 28);
  else g = new THREE.SphereGeometry(1, 32, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const wobble = 1 + 0.035 * Math.sin(x * 8 + z * 3) * Math.cos(y * 7) + 0.018 * Math.sin(z * 11 + y * 4);
    p.setXYZ(i, x * wobble * 1.02, y * wobble * .92, z * wobble * .88);
  }
  g.computeVertexNormals();
  return g.toNonIndexed();
}
function disposeGroup(group) {
  while (group.children.length) {
    const child = group.children[0]; group.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (Array.isArray(child.material)) child.material.forEach(m => m.dispose()); else child.material?.dispose();
  }
}
function makeTarget() {
  disposeGroup(cuttable); active = null; complete = false; pieces = 1; combo = 0; lastSuccessfulCutAt = 0; ui.combo.textContent = 'COMBO ×0'; ui.score.textContent = `SCORE ${score}`;
  const cfg = palette[level % palette.length];
  const geo = createShapeGeometry(cfg.shape);
  const mat = materialFor(cfg.color, cfg.rough);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, .05, 0); mesh.rotation.set(.14, .25, -.08); mesh.userData.cuttable = true;
  cuttable.add(mesh); active = mesh;
  ui.level.textContent = `LEVEL ${String(level + 1).padStart(2, '0')}`;
  ui.objective.textContent = cfg.label; ui.material.textContent = cfg.name;
  ui.progress.style.width = '0%'; ui.progressText.textContent = `0 / ${cfg.target}`;
  ui.next.disabled = true; ui.next.querySelector('span').textContent = '完成本关';
  ui.hint.style.opacity = '1';
  ui.modal.classList.add('hidden');
}

function worldSwipePlane(start, end, mesh) {
  const drag = end.clone().sub(start); if (drag.length() < .035) return null;
  const viewDir = new THREE.Vector3(); camera.getWorldDirection(viewDir);
  const normal = new THREE.Vector3().crossVectors(drag, viewDir).normalize();
  if (normal.lengthSq() < .5) return null;
  const worldPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, start.clone().add(end).multiplyScalar(.5));
  mesh.updateMatrixWorld(true);
  return worldPlane.applyMatrix4(new THREE.Matrix4().copy(mesh.matrixWorld).invert());
}
function performCut(start, end, mesh = active) {
  if (!mesh || complete || Date.now() - lastCutAt < 130) return;
  lastCutAt = Date.now();
  const planeLocal = worldSwipePlane(start, end, mesh); if (!planeLocal) return;
  const sliceDiagnostics = {};
  const result = sliceGeometry(mesh.geometry, planeLocal, sliceDiagnostics);
  if (!result) {
    // Keep a machine-readable rejection reason for browser regression tests;
    // the player-facing hint remains concise and does not expose internals.
    renderer.domElement.dataset.sliceFailure = sliceDiagnostics.reason || 'unknown';
    showToast('再划深一点试试');
    return;
  }
  delete renderer.domElement.dataset.sliceFailure;

  const parent = mesh.parent;
  const oldPos = mesh.position.clone();
  const oldQuat = mesh.quaternion.clone();
  const oldScale = mesh.scale.clone();
  const oldMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const surfaceMaterial = oldMaterials[0];
  const makePiece = (geometry, sign) => {
    const cap = materialFor(surfaceMaterial.color, surfaceMaterial.roughness + .08, true);
    const piece = new THREE.Mesh(geometry, [surfaceMaterial, cap]);
    piece.position.copy(oldPos);
    piece.quaternion.copy(oldQuat);
    piece.scale.copy(oldScale);
    piece.position.add(result.normal.clone().multiplyScalar(sign * .014).applyQuaternion(oldQuat));
    piece.userData.cuttable = true;
    piece.userData.velocity = new THREE.Vector3((Math.random() - .5) * .34, .12 + Math.random() * .12, (Math.random() - .5) * .18);
    piece.userData.angular = new THREE.Vector3((Math.random() - .5) * .45, (Math.random() - .5) * .55, (Math.random() - .5) * .35);
    piece.userData.bounces = 0;
    geometry.computeBoundingSphere();
    piece.userData.baseScale = oldScale.clone();
    piece.userData.jellyPulse = currentConfig().shape === 'jelly' ? .32 : 0;
    piece.userData.jellyPulseAge = 0;
    return piece;
  };
  const positive = makePiece(result.positive, 1);
  const negative = makePiece(result.negative, -1);
  parent.remove(mesh);
  mesh.geometry.dispose();
  // The shared surface material stays alive on both halves; the replaced cap material does not.
  oldMaterials.slice(1).forEach(material => material.dispose());
  // The two real halves remain in the cuttable group and can each be selected again.
  parent.add(positive, negative);
  active = null;

  pieces += 1;
  const now = Date.now();
  combo = now - lastSuccessfulCutAt <= 1800 ? combo + 1 : 1;
  lastSuccessfulCutAt = now;
  score += 100 * combo;
  ui.combo.textContent = `COMBO ×${combo}`;
  ui.score.textContent = `SCORE ${score}`;
  const cfg = currentConfig();
  ui.progress.style.width = `${Math.min(100, (pieces - 1) / cfg.target * 100)}%`;
  ui.progressText.textContent = `${pieces - 1} / ${cfg.target}`;
  ui.hint.style.opacity = '0';
  ui.flash.classList.remove('active'); void ui.flash.offsetWidth; ui.flash.classList.add('active');
  playCutSound(start.distanceTo(end), cfg.shape, combo);
  if (pieces >= cfg.target) {
    complete = true;
    ui.next.disabled = false;
    ui.next.querySelector('span').textContent = '领取奖励';
    showToast('目标完成！');
  } else {
    showToast(combo > 1 ? `连击 ×${combo}！` : '切开了！继续切任意碎块');
  }
}
function currentConfig() { return palette[level % palette.length]; }
function pointerToObjectPlane(event, mesh) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const viewDir = new THREE.Vector3(); camera.getWorldDirection(viewDir);
  const center = mesh.getWorldPosition(new THREE.Vector3());
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(viewDir, center);
  const hit = new THREE.Vector3();
  return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
}
renderer.domElement.addEventListener('pointerdown', e => {
  if (dragging) return; // ignore extra fingers while a swipe is in progress
  if (complete || !ui.modal.classList.contains('hidden')) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const candidates = cuttable.children.filter(child => child.userData.cuttable);
  const hit = raycaster.intersectObjects(candidates, false)[0];
  if (!hit) return;
  active = hit.object;
  const p = pointerToObjectPlane(e, active); if (!p) return;
  dragging = true; activePointerId = e.pointerId; swipeStart = p; swipeAudioLastPoint = p.clone(); swipeAudioLastAt = performance.now();
  startSwipeAudio(currentConfig().shape);
  renderer.domElement.setPointerCapture?.(e.pointerId);
  ui.hint.style.opacity = '0';
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!dragging || !active || e.pointerId !== activePointerId) return;
  const p = pointerToObjectPlane(e, active);
  if (!p || !swipeAudioLastPoint) return;
  const distance = p.distanceTo(swipeAudioLastPoint);
  const now = performance.now();
  updateSwipeAudio(distance, Math.max(.008, (now - swipeAudioLastAt) / 1000), currentConfig().shape);
  swipeAudioLastAt = now; swipeAudioLastPoint.copy(p);
});
renderer.domElement.addEventListener('pointerup', e => {
  if (!dragging || e.pointerId !== activePointerId) return;
  dragging = false; activePointerId = null;
  const selected = active;
  const p = selected ? pointerToObjectPlane(e, selected) : null;
  stopSwipeAudio();
  if (p && swipeStart && selected) performCut(swipeStart, p, selected);
  swipeStart = null; swipeAudioLastPoint = null;
});
renderer.domElement.addEventListener('pointercancel', e => { if (e.pointerId === activePointerId) cancelActiveSwipe(); });

function ensureAudio() { if (!audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); } if (audioCtx?.state === 'suspended') audioCtx.resume(); }
function noiseBuffer(duration) { const length = Math.floor(audioCtx.sampleRate * duration); const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate); const data = buffer.getChannelData(0); for (let i=0;i<length;i++) data[i] = (Math.random()*2-1) * (1-i/length); return buffer; }
function playCutSound(distance, shape, comboCount = 1) {
  if (!soundOn) return; ensureAudio(); if (!audioCtx) return;
  const now = audioCtx.currentTime; const speed = THREE.MathUtils.clamp(distance * 2.4, .3, 1.8);
  const src = audioCtx.createBufferSource(); src.buffer = noiseBuffer(.22); const filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = shape === 'jelly' ? 1050 : shape === 'sand' ? 1650 : shape === 'soap' ? 3100 : 2200;
  const gain = audioCtx.createGain(); gain.gain.setValueAtTime(.0001, now); gain.gain.exponentialRampToValueAtTime(Math.min(.24, .17 * speed * (1 + Math.min(comboCount - 1, 4) * .08)), now + .018); gain.gain.exponentialRampToValueAtTime(.0001, now + .2);
  src.connect(filter).connect(gain).connect(audioCtx.destination); src.start(now); src.stop(now + .23);
  const osc = audioCtx.createOscillator(); const og = audioCtx.createGain(); osc.type = 'sine'; osc.frequency.setValueAtTime(shape === 'jelly' ? 390 : shape === 'soap' ? 260 : 180, now); osc.frequency.exponentialRampToValueAtTime(80, now + .12); og.gain.setValueAtTime(.0001, now); og.gain.exponentialRampToValueAtTime(.045, now + .012); og.gain.exponentialRampToValueAtTime(.0001, now + .15); osc.connect(og).connect(audioCtx.destination); osc.start(now); osc.stop(now + .16);
}
function startSwipeAudio(shape) {
  if (!soundOn) return;
  ensureAudio(); if (!audioCtx || swipeAudio) return;
  const length = Math.floor(audioCtx.sampleRate * .55);
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * .62;
  const source = audioCtx.createBufferSource(); source.buffer = buffer; source.loop = true;
  const filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass';
  filter.frequency.value = shape === 'jelly' ? 850 : shape === 'sand' ? 1450 : shape === 'soap' ? 2600 : 1900;
  filter.Q.value = .7;
  const gain = audioCtx.createGain(); const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(.0001, now); gain.gain.linearRampToValueAtTime(.018, now + .045);
  source.connect(filter).connect(gain).connect(audioCtx.destination); source.start(now);
  swipeAudio = { source, filter, gain, shape };
}
function updateSwipeAudio(distance, elapsed, shape) {
  if (!soundOn || !swipeAudio || !audioCtx) return;
  const speed = THREE.MathUtils.clamp(distance / Math.max(.008, elapsed), 0, 2.8);
  const now = audioCtx.currentTime;
  const targetGain = .009 + speed * .012;
  const baseFrequency = shape === 'jelly' ? 850 : shape === 'sand' ? 1450 : shape === 'soap' ? 2600 : 1900;
  swipeAudio.gain.gain.setTargetAtTime(Math.min(.043, targetGain), now, .025);
  swipeAudio.filter.frequency.setTargetAtTime(baseFrequency * (1 + speed * .38), now, .035);
}
function cancelActiveSwipe() {
  dragging = false; activePointerId = null;
  swipeStart = null;
  swipeAudioLastPoint = null;
  swipeAudioLastAt = 0;
  active = null;
  stopSwipeAudio();
}
function stopSwipeAudio() {
  if (!swipeAudio || !audioCtx) return;
  const activeSwipe = swipeAudio; swipeAudio = null;
  const now = audioCtx.currentTime;
  activeSwipe.gain.gain.cancelScheduledValues(now);
  activeSwipe.gain.gain.setTargetAtTime(.0001, now, .025);
  activeSwipe.source.stop(now + .12);
  activeSwipe.source.onended = () => {
    activeSwipe.source.disconnect(); activeSwipe.filter.disconnect(); activeSwipe.gain.disconnect();
  };
}
function showToast(text) { ui.toast.textContent = text; ui.toast.classList.add('show'); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => ui.toast.classList.remove('show'), 1500); }

ui.sound.addEventListener('click', () => { soundOn = !soundOn; if (!soundOn) stopSwipeAudio(); ui.sound.textContent = soundOn ? '♫' : '♪̸'; ui.sound.style.opacity = soundOn ? '1' : '.55'; if (soundOn) ensureAudio(); });
ui.reset.addEventListener('click', () => { cancelActiveSwipe(); makeTarget(); showToast('物体已重置'); });
ui.next.addEventListener('click', () => { if (!complete) return; coins += 35; ui.coins.textContent = coins; ui.resultCopy.textContent = `完成 ${currentConfig().label}，获得 35 枚金币` ; ui.modal.classList.remove('hidden'); });
ui.continue.addEventListener('click', () => { level++; makeTarget(); });

function resize() { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; camera.aspect = w/h; camera.fov = w < 500 ? 36 : 34; camera.updateProjectionMatrix(); renderer.setSize(w,h,false); }
const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host); resize();
makeTarget();

const clock = new THREE.Clock();
function animate() {
  if (disposed) return;
  animationFrameId = requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .033); idleTime += dt;
  for (const piece of cuttable.children) {
    if (!piece.userData.cuttable) continue;
    if (piece === active && !dragging) {
      piece.rotation.y += dt * .12;
      piece.rotation.z += (Math.sin(idleTime * .8) * .018 - (piece.rotation.z - .0)) * dt * .15;
    }
    const pulse = piece.userData.jellyPulse;
    if (pulse > 0 && piece.userData.baseScale) {
      piece.userData.jellyPulseAge += dt;
      const t = Math.min(1, piece.userData.jellyPulseAge / pulse);
      const envelope = Math.sin(Math.PI * t) * (1 - t * .25);
      const squash = Math.sin(piece.userData.jellyPulseAge * 28) * envelope;
      const base = piece.userData.baseScale;
      piece.scale.set(base.x * (1 + squash * .12), base.y * (1 - squash * .17), base.z * (1 + squash * .12));
      if (t >= 1) { piece.scale.copy(base); piece.userData.jellyPulse = 0; }
    }
    const velocity = piece.userData.velocity;
    if (velocity) {
      velocity.y -= 1.05 * dt;
      piece.position.addScaledVector(velocity, dt);
      const angular = piece.userData.angular;
      piece.rotation.x += angular.x * dt;
      piece.rotation.y += angular.y * dt;
      piece.rotation.z += angular.z * dt;
      piece.updateMatrixWorld(true);
      const floorY = -1.22;
      const floorBounds = getOBB(piece);
      const bottom = floorBounds.center.y - projectedRadius(floorBounds, new THREE.Vector3(0, 1, 0));
      if (bottom < floorY) {
        piece.position.y += floorY - bottom;
        if (Math.abs(velocity.y) > .055) velocity.y *= -.24;
        else velocity.y = 0;
        velocity.x *= .78;
        velocity.z *= .78;
        angular.multiplyScalar(.68);
        piece.userData.bounces++;
      }
      velocity.x *= Math.max(0, 1 - dt * 1.15);
      velocity.z *= Math.max(0, 1 - dt * 1.15);
      angular.multiplyScalar(Math.max(0, 1 - dt * .85));
      if (piece.userData.bounces > 2 && velocity.length() < .09) {
        piece.userData.velocity = null;
        piece.userData.angular.set(0, 0, 0);
      }
    }
  }
  // Oriented-box SAT contacts: unlike bounding spheres, these follow each fragment's
  // actual rotated bounds, avoiding large false collisions between thin pieces.
  const fragments = cuttable.children.filter(piece => piece.userData.cuttable);
  const bounds = fragments.map(piece => {
    piece.updateMatrixWorld(true);
    return { piece, box: getOBB(piece) };
  });
  for (let i = 0; i < bounds.length; i++) {
    for (let j = i + 1; j < bounds.length; j++) {
      const a = bounds[i], b = bounds[j];
      const contact = intersectOBB(a.box, b.box);
      if (!contact) continue;
      const va = a.piece.userData.velocity;
      const vb = b.piece.userData.velocity;
      // Settled fragments are static until struck; never wake both bodies just because
      // their conservative boxes overlap.
      const invMassA = va ? 1 / Math.max(.08, a.box.half.x * a.box.half.y * a.box.half.z) : 0;
      const invMassB = vb ? 1 / Math.max(.08, b.box.half.x * b.box.half.y * b.box.half.z) : 0;
      const invMassSum = invMassA + invMassB;
      if (invMassSum <= 0) continue;
      const correction = Math.max(0, contact.depth - .001);
      a.piece.position.addScaledVector(contact.normal, -correction * invMassA / invMassSum);
      b.piece.position.addScaledVector(contact.normal, correction * invMassB / invMassSum);
      const velocityA = va || new THREE.Vector3();
      const velocityB = vb || new THREE.Vector3();
      const relativeNormalSpeed = velocityB.clone().sub(velocityA).dot(contact.normal);
      if (relativeNormalSpeed < 0) {
        const impulse = -(1 + .22) * relativeNormalSpeed / invMassSum;
        if (va) va.addScaledVector(contact.normal, -impulse * invMassA);
        if (vb) vb.addScaledVector(contact.normal, impulse * invMassB);
        if (va) a.piece.userData.bounces = (a.piece.userData.bounces || 0) + 1;
        if (vb) b.piece.userData.bounces = (b.piece.userData.bounces || 0) + 1;
      }
    }
  }
  renderer.render(scene, camera);
}
animate();
function disposeRuntime() {
  if (disposed) return;
  disposed = true;
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  cancelActiveSwipe();
  resizeObserver.disconnect();

  // Dispose every GPU-backed resource once. Fragment meshes may share a surface material.
  const geometries = new Set();
  const materials = new Set();
  scene.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (Array.isArray(object.material)) object.material.forEach(material => materials.add(material));
    else if (object.material) materials.add(object.material);
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  renderer.renderLists.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  if (audioCtx && audioCtx.state !== 'closed') audioCtx.close();
}
// Test-only diagnostics are deliberately absent from normal player sessions.
if (new URLSearchParams(window.location.search).has('test')) {
  window.__gameDiagnostics = () => ({
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    sceneObjects: scene.children.length,
    fragments: cuttable.children.filter(piece => piece.userData.cuttable).map(piece => {
      piece.updateMatrixWorld(true);
      const bounds = getOBB(piece);
      const bottom = bounds.center.y - projectedRadius(bounds, new THREE.Vector3(0, 1, 0));
      const velocity = piece.userData.velocity;
      return { position: piece.position.toArray(), velocity: velocity ? velocity.toArray() : [0, 0, 0], bottom, bounces: piece.userData.bounces || 0, moving: !!velocity };
    }),
    animationFramePending: animationFrameId !== 0,
    disposed
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelActiveSwipe(); if (audioCtx?.state === 'running') audioCtx.suspend(); }
  else if (soundOn && audioCtx?.state === 'suspended') audioCtx.resume();
});
window.addEventListener('pagehide', disposeRuntime, { once: true });
