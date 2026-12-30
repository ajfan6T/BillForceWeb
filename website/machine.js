/*
 * BILLFORCE claw machine: the interactive 3D hero of billforce.in.
 *
 * Built with three.js only. Every model (claw, coiled cable, feature cubes, balls, ₹ coins, the BillBot
 * mascot) is made here in code, and a small sphere physics loop keeps the pile alive without a physics
 * library. Move to aim, click or tap to grab; a grabbed cube shows one BILLFORCE feature.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';

const host = document.querySelector('[data-machine]');
const canvas = host && host.querySelector('canvas');

const FEATURES = [
  { label: 'OFFLINE', sub: 'NO INTERNET', bg: '#0b1220', fg: '#f0a726', title: 'Offline billing', text: 'Bill without internet. The Windows app keeps every bill on your own PC.' },
  { label: 'GST', sub: 'CGST · SGST · IGST', bg: '#2563eb', fg: '#ffffff', title: 'GST bills', text: 'GST is worked out on every bill: CGST, SGST and IGST, done for you.' },
  { label: 'POS', sub: 'FAST COUNTER', bg: '#f6f7f9', fg: '#0b1220', title: 'POS billing', text: 'Search an item, tap, print. A bill in seconds at the counter.' },
  { label: '₹0', sub: 'FREE OF COST', bg: '#f0a726', fg: '#0b1220', title: 'Free of cost', text: 'BILLFORCE is free. No card, no subscription, no hidden charges.' },
  { label: 'ONLINE', sub: 'ANY DEVICE', bg: '#ffffff', fg: '#2563eb', title: 'Online billing', text: 'Bill from any phone or computer at billit.billforce.in.' },
  { label: 'EASY', sub: 'LEARN IN MINUTES', bg: '#0b1220', fg: '#ffffff', title: 'Easy to learn', text: 'Simple screens and big buttons. Anyone at the counter learns it in minutes.' },
  { label: 'UPI', sub: 'QR ON BILLS', bg: '#2563eb', fg: '#f0a726', title: 'UPI QR on bills', text: 'Your UPI QR prints on the bill. Customers scan and pay the exact amount.' },
  { label: 'PRINT', sub: 'THERMAL · A4', bg: '#f6f7f9', fg: '#2563eb', title: 'Print or WhatsApp', text: 'Thermal receipts, A4 invoices, or send the bill on WhatsApp.' },
];
const PALETTE = ['#2563eb', '#2563eb', '#2563eb', '#f6f7f9', '#f6f7f9', '#f0a726', '#f0a726', '#93c5fd', '#0b1220', '#10b981'];

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

if (host && canvas) {
  if (webglAvailable()) {
    start().catch((err) => {
      console.error(err);
      host.classList.add('no-webgl');
    });
  } else {
    host.classList.add('no-webgl');
  }
}

async function start() {
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const ui = makeUi();

  // Labels on the cubes use the site font, so wait for it (briefly).
  try {
    await Promise.race([document.fonts.load('700 64px "Space Grotesk"', 'GST₹'), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* draw with the fallback font */
  }

  /* ---------- renderer, scene, camera ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const BG = new THREE.Color('#e9ebef');
  scene.background = BG;
  scene.fog = new THREE.Fog(BG, 22, 46);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 120);
  const camTarget = new THREE.Vector3(0, 1.5, 0);
  const camDir = new THREE.Vector3(0, 0.52, 1).normalize();
  const camBase = new THREE.Vector3();

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc3c9d4, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(-5, 13, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdbe7ff, 0.7);
  rim.position.set(6, 6, -8);
  scene.add(rim);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  /* ---------- materials ---------- */
  const chrome = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.1 });
  const gold = new THREE.MeshStandardMaterial({ color: '#f2b544', metalness: 1, roughness: 0.25 });
  const glossy = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
  const blueGloss = glossy('#2563eb');
  const inkGloss = glossy('#0b1220');

  /* ---------- floor and stage ---------- */
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.MeshStandardMaterial({ color: '#e9ebef', roughness: 0.95, map: gridTexture(maxAniso) }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const stageMat = new THREE.MeshPhysicalMaterial({ color: '#f7f8fa', roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const stage = new THREE.Mesh(new THREE.BufferGeometry(), stageMat);
  stage.receiveShadow = true;
  scene.add(stage);
  const edgeMat = new THREE.MeshBasicMaterial({ color: '#2563eb', toneMapped: false });
  const edge = new THREE.Mesh(new THREE.BufferGeometry(), edgeMat);
  scene.add(edge);

  /* ---------- bodies (sphere physics) ---------- */
  const bounds = { x: 4.3, z: 2.6 };
  const bodies = [];
  const UP = new THREE.Vector3(0, 1, 0);

  function addBody(kind, r, ground, mass, extra) {
    const b = { kind, r, ground, inv: 1 / mass, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), held: false, s: 1, ...extra };
    b.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    bodies.push(b);
    return b;
  }

  // Feature cubes.
  const CUBE = 1.12;
  const cubeGeo = boxUvs(new RoundedBoxGeometry(CUBE, CUBE, CUBE, 5, 0.17), CUBE);
  const cubes = FEATURES.map((f, i) => {
    const mat = new THREE.MeshPhysicalMaterial({ map: cubeTexture(f, i, maxAniso), roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06 });
    const mesh = new THREE.Mesh(cubeGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return addBody('cube', 0.6, CUBE / 2, 2.2, { mesh, feature: i });
  });

  // Glossy balls.
  const portraitStart = host.clientWidth / Math.max(1, host.clientHeight) < 0.9;
  const BALLS = portraitStart ? 22 : 44;
  const ballGeo = new THREE.SphereGeometry(1, coarse ? 24 : 32, coarse ? 16 : 24);
  const ballMesh = new THREE.InstancedMesh(ballGeo, new THREE.MeshPhysicalMaterial({ roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04 }), BALLS);
  ballMesh.castShadow = true;
  ballMesh.receiveShadow = true;
  ballMesh.frustumCulled = false;
  scene.add(ballMesh);
  const color = new THREE.Color();
  for (let i = 0; i < BALLS; i++) {
    const r = 0.32 + Math.random() * 0.17;
    addBody('ball', r, r, r * 2, { mesh: ballMesh, index: i, s: r });
    ballMesh.setColorAt(i, color.set(PALETTE[i % PALETTE.length]));
  }

  // ₹ coins (a pool: "Don't click" rains more of them).
  const COIN_BASE = portraitStart ? 6 : 12;
  const COIN_MAX = 44;
  const coinFace = coinTexture(maxAniso);
  const coinMats = [
    gold,
    new THREE.MeshStandardMaterial({ color: '#ffffff', map: coinFace, bumpMap: coinFace, bumpScale: 2, metalness: 1, roughness: 0.28 }),
  ];
  const coinGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.12, 40);
  coinGeo.groups.forEach((g, i) => (g.materialIndex = i === 0 ? 0 : 1));
  const coinMesh = new THREE.InstancedMesh(coinGeo, coinMats, COIN_MAX);
  coinMesh.castShadow = true;
  coinMesh.frustumCulled = false;
  coinMesh.count = 0;
  scene.add(coinMesh);
  const coins = [];
  function addCoin() {
    if (coins.length >= COIN_MAX) {
      // Pool is full: reuse the oldest coin.
      const old = coins.shift();
      coins.push(old);
      return old;
    }
    const b = addBody('coin', 0.24, 0.06, 0.4, { mesh: coinMesh, index: coins.length });
    coins.push(b);
    coinMesh.count = coins.length;
    return b;
  }
  for (let i = 0; i < COIN_BASE; i++) addCoin();

  /* ---------- claw ---------- */
  const CLAW_REST = 5.1;
  const TOP = 17;
  const claw = buildClaw();
  scene.add(claw.root);
  const clawState = {
    x: 0, z: 0, y: CLAW_REST, vx: 0, vz: 0,
    tx: 0, tz: 0, mode: 'idle', t: 0, open: 0.22, openTarget: 0.22,
    pick: null, closeAngle: -0.22, holdBody: null, targetY: 1.4,
  };
  // The claw head pushes the pile aside as it goes down.
  const clawBody = addBody('claw', 0.36, 0, 1, { held: true });
  clawBody.p.set(0, CLAW_REST + 0.1, 0);

  // Lock-on ring and aiming laser.
  const lock = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: lockTexture(), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
  );
  lock.rotation.x = -Math.PI / 2;
  lock.renderOrder = 10;
  scene.add(lock);
  const laser = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 1, 6),
    new THREE.MeshBasicMaterial({ color: '#2563eb', transparent: true, opacity: 0.55, toneMapped: false }),
  );
  scene.add(laser);

  /* ---------- BillBot ---------- */
  const bot = buildBot();
  scene.add(bot.root);

  /* ---------- layout ---------- */
  let portrait = false;
  let viewW = 1;
  let viewH = 1;
  function layout() {
    viewW = host.clientWidth || 1;
    viewH = host.clientHeight || 1;
    renderer.setSize(viewW, viewH, false);
    const aspect = viewW / viewH;
    portrait = aspect < 0.9;
    bounds.x = portrait ? 2.3 : aspect < 1.3 ? 3.3 : 3.9;
    bounds.z = portrait ? 2.0 : 2.6;
    camera.fov = portrait ? 40 : 30;
    camera.aspect = aspect;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // Same breakpoints as styles.css: side panels (wide), headline on the right (split), headline on top (stack).
    const mode = portrait ? 'portrait' : viewW >= 1240 ? 'wide' : viewW >= 1024 ? 'split' : 'stack';
    const needW = { portrait: bounds.x + 0.9, wide: bounds.x * 2.3, split: bounds.x * 2.1, stack: bounds.x + 2.2 }[mode];
    const dist = Math.max(portrait ? 15 : 14.5, needW / (tanV * aspect));
    camBase.copy(camTarget).addScaledVector(camDir, dist);
    const [ox, oy] = { portrait: [0, -0.05], wide: [0.08, -0.02], split: [0.17, -0.02], stack: [0, -0.1] }[mode];
    camera.setViewOffset(viewW, viewH, viewW * ox, viewH * oy, viewW, viewH);
    camera.updateProjectionMatrix();

    stage.geometry.dispose();
    stage.geometry = new RoundedBoxGeometry(bounds.x * 2 + 1.1, 0.24, bounds.z * 2 + 1.1, 4, 0.12);
    stage.position.y = -0.11;
    edge.geometry.dispose();
    edge.geometry = new RoundedBoxGeometry(bounds.x * 2 + 1.16, 0.05, bounds.z * 2 + 1.16, 2, 0.02);
    edge.position.y = -0.17;

    if (portrait) {
      bot.root.position.set(-1.25, 0, -bounds.z - 1.25);
      bot.root.scale.setScalar(0.8);
    } else {
      bot.root.position.set(bounds.x - 0.8, 0, bounds.z + 0.5);
      bot.root.scale.setScalar(0.9);
    }
    clawState.tx = THREE.MathUtils.clamp(clawState.tx, -bounds.x + 0.6, bounds.x - 0.6);
    clawState.tz = THREE.MathUtils.clamp(clawState.tz, -bounds.z + 0.5, bounds.z - 0.5);
    wake();
  }

  /* ---------- placing the pile ---------- */
  function scatter(b, yMin, ySpread) {
    b.p.set((Math.random() * 2 - 1) * (bounds.x - 0.6), yMin + Math.random() * ySpread, (Math.random() * 2 - 1) * (bounds.z - 0.5));
    b.v.set(0, 0, 0);
    b.held = false;
  }
  function settle(steps) {
    for (let i = 0; i < steps; i++) step(1 / 120);
  }
  function buildPile(intro) {
    for (const b of bodies) if (b.kind !== 'claw') scatter(b, 0.5, 4);
    // Cubes land last, on top, where they are easy to grab.
    for (const c of cubes) scatter(c, 6, 1);
    settle(intro ? 300 : 0);
    if (intro && !reduceMotion) {
      cubes.forEach((c, i) => {
        c.p.y = 9 + i * 1.4;
        c.p.x = (Math.random() * 2 - 1) * (bounds.x - 0.8);
        c.p.z = (Math.random() * 2 - 1) * (bounds.z - 0.6);
      });
    } else {
      settle(intro ? 260 : 0);
    }
  }

  /* ---------- physics ---------- */
  let sleeping = false;
  let calm = 0;
  function wake() {
    sleeping = false;
    calm = 0;
  }
  const dq = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const faces = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

  function step(dt) {
    const n = bodies.length;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.held) continue;
      b.v.y -= 22 * dt;
      b.p.addScaledVector(b.v, dt);
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < n; i++) {
        const a = bodies[i];
        const ia = a.held ? 0 : a.inv;
        for (let j = i + 1; j < n; j++) {
          const c = bodies[j];
          const ic = c.held ? 0 : c.inv;
          const sum = ia + ic;
          if (!sum) continue;
          const dx = c.p.x - a.p.x;
          const dy = c.p.y - a.p.y;
          const dz = c.p.z - a.p.z;
          const min = a.r + c.r;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= min * min || d2 < 1e-9) continue;
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          const nz = dz / d;
          const push = (min - d) / sum;
          a.p.x -= nx * push * ia; a.p.y -= ny * push * ia; a.p.z -= nz * push * ia;
          c.p.x += nx * push * ic; c.p.y += ny * push * ic; c.p.z += nz * push * ic;
          if (it === 0) {
            const rvx = c.v.x - a.v.x;
            const rvy = c.v.y - a.v.y;
            const rvz = c.v.z - a.v.z;
            const rv = rvx * nx + rvy * ny + rvz * nz;
            if (rv < 0) {
              const jn = (-(1.25) * rv) / sum;
              a.v.x -= nx * jn * ia; a.v.y -= ny * jn * ia; a.v.z -= nz * jn * ia;
              c.v.x += nx * jn * ic; c.v.y += ny * jn * ic; c.v.z += nz * jn * ic;
              // A little friction along the contact.
              const tx = rvx - rv * nx;
              const ty = rvy - rv * ny;
              const tz = rvz - rv * nz;
              const f = 0.12 / sum;
              a.v.x += tx * f * ia; a.v.y += ty * f * ia; a.v.z += tz * f * ia;
              c.v.x -= tx * f * ic; c.v.y -= ty * f * ic; c.v.z -= tz * f * ic;
            }
          }
        }
      }
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (b.held) continue;
        if (b.p.y < b.ground) {
          b.p.y = b.ground;
          if (it === 0) {
            if (b.v.y < 0) b.v.y *= -0.28;
            b.v.x *= 0.94;
            b.v.z *= 0.94;
          }
        }
        const lx = bounds.x - b.r * 0.55;
        const lz = bounds.z - b.r * 0.55;
        if (b.p.x > lx) { b.p.x = lx; if (b.v.x > 0) b.v.x *= -0.3; }
        if (b.p.x < -lx) { b.p.x = -lx; if (b.v.x < 0) b.v.x *= -0.3; }
        if (b.p.z > lz) { b.p.z = lz; if (b.v.z > 0) b.v.z *= -0.3; }
        if (b.p.z < -lz) { b.p.z = -lz; if (b.v.z < 0) b.v.z *= -0.3; }
      }
    }
    let fastest = 0;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.held) continue;
      b.v.multiplyScalar(0.997);
      const sp = b.v.lengthSq();
      if (sp < 0.004) b.v.multiplyScalar(0.6);
      if (sp > fastest) fastest = sp;
      // Rolling.
      const roll = b.kind === 'ball' ? 1 : 0.45;
      axis.set(b.v.z, 0, -b.v.x);
      const len = axis.length();
      if (len > 1e-4) {
        dq.setFromAxisAngle(axis.multiplyScalar(1 / len), (len / b.r) * dt * roll);
        b.q.premultiply(dq);
      }
      // Cubes come to rest flat; coins lie down.
      if ((b.kind === 'cube' || b.kind === 'coin') && sp < 1.5) {
        let best = faces[1];
        let bestDot = 0;
        if (b.kind === 'cube') {
          for (const f of faces) {
            const dot = tmp.copy(f).applyQuaternion(b.q).y;
            if (Math.abs(dot) > Math.abs(bestDot)) { bestDot = dot; best = f; }
          }
        } else {
          bestDot = tmp.copy(faces[1]).applyQuaternion(b.q).y || 1;
        }
        tmp.copy(best).applyQuaternion(b.q).multiplyScalar(Math.sign(bestDot) || 1);
        dq.setFromUnitVectors(tmp, UP);
        b.q.premultiply(q2.identity().slerp(dq, 0.08));
      }
      b.q.normalize();
    }
    if (fastest < 0.01 && !clawState.holdBody && clawState.mode === 'idle') {
      calm++;
      if (calm > 180) sleeping = true;
    } else calm = 0;
  }

  /* ---------- sound (off until switched on) ---------- */
  let audio = null;
  let soundOn = false;
  function tone(freq, dur, { type = 'sine', vol = 0.12, to = 0, delay = 0 } = {}) {
    if (!soundOn) return;
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audio.currentTime + delay;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  const sfx = {
    down: () => tone(220, 0.5, { type: 'sawtooth', vol: 0.03, to: 110 }),
    clamp: () => tone(900, 0.06, { type: 'square', vol: 0.05 }),
    win: () => { tone(1318, 0.14, { vol: 0.1 }); tone(1760, 0.3, { vol: 0.1, delay: 0.1 }); tone(2637, 0.25, { vol: 0.05, delay: 0.18, type: 'triangle' }); },
    miss: () => tone(300, 0.3, { type: 'triangle', vol: 0.08, to: 150 }),
    drop: () => tone(160, 0.18, { vol: 0.1, to: 60 }),
    shake: () => tone(90, 0.5, { type: 'sawtooth', vol: 0.04, to: 50 }),
    rain: () => { for (let i = 0; i < 9; i++) tone(1800 + Math.random() * 1600, 0.12, { vol: 0.035, delay: 0.25 + i * 0.09, type: 'triangle' }); },
  };
  ui.onSound((on) => {
    soundOn = on;
    if (on) tone(880, 0.12, { vol: 0.08 });
  });

  /* ---------- grabbing ---------- */
  const grabbed = new Set();
  function candidateAt(x, z) {
    let best = null;
    let bestScore = Infinity;
    for (const b of bodies) {
      if (b.kind === 'claw' || b.held) continue;
      const d = Math.hypot(b.p.x - x, b.p.z - z);
      const reach = b.kind === 'cube' ? 1.25 : 0.9;
      if (d > reach) continue;
      const score = d - (b.kind === 'cube' ? 0.55 : 0) - b.p.y * 0.25;
      if (score < bestScore) { bestScore = score; best = b; }
    }
    return best;
  }
  function grab(at) {
    if (clawState.mode !== 'idle') return;
    wake();
    if (at) {
      clawState.tx = THREE.MathUtils.clamp(at.x, -bounds.x + 0.6, bounds.x - 0.6);
      clawState.tz = THREE.MathUtils.clamp(at.z, -bounds.z + 0.5, bounds.z - 0.5);
    }
    clawState.mode = 'seek';
    clawState.t = 0;
  }
  function beginDescent() {
    const pick = candidateAt(clawState.x, clawState.z);
    clawState.pick = pick;
    clawState.targetY = pick ? Math.max(1.25, pick.p.y + 0.95) : 1.4;
    clawState.closeAngle = !pick ? -0.22 : pick.kind === 'cube' ? 0.1 : pick.kind === 'ball' ? -0.02 + (0.42 - pick.r) * -0.4 : -0.14;
    clawState.openTarget = 0.55;
    clawState.mode = 'down';
    sfx.down();
  }
  function randomAim() {
    if (clawState.mode !== 'idle') return;
    const left = cubes.filter((c) => !grabbed.has(c.feature) && !c.held);
    const pool = left.length ? left : cubes;
    const c = pool[Math.floor(Math.random() * pool.length)];
    grab({ x: c.p.x, z: c.p.z });
  }
  let shakeT = 0;
  function shake() {
    wake();
    shakeT = 0.6;
    for (const b of bodies) {
      if (b.held) continue;
      b.v.x += (Math.random() * 2 - 1) * 3.2;
      b.v.z += (Math.random() * 2 - 1) * 2.4;
      b.v.y += 5 + Math.random() * 5;
    }
    sfx.shake();
  }
  function rain() {
    wake();
    for (let i = 0; i < 16; i++) {
      const b = addCoin();
      if (!b) continue;
      if (b.held) continue;
      scatter(b, 8, 6);
      b.v.set((Math.random() - 0.5) * 2, -2, (Math.random() - 0.5) * 2);
    }
    coins.forEach((b, i) => (b.index = i));
    sfx.rain();
    bot.cheer(1.6);
  }
  function reset() {
    if (clawState.holdBody) clawState.holdBody.held = false;
    clawState.holdBody = null;
    clawState.pick = null;
    clawState.mode = 'idle';
    clawState.openTarget = 0.22;
    grabbed.clear();
    ui.setCount(0, FEATURES.length);
    ui.hideCard();
    // Back to the starting number of coins.
    while (coins.length > COIN_BASE) {
      const b = coins.pop();
      bodies.splice(bodies.indexOf(b), 1);
    }
    coinMesh.count = coins.length;
    for (const b of bodies) if (b.kind !== 'claw') scatter(b, 3, 7);
    for (const c of cubes) scatter(c, 10, 4);
    wake();
    sfx.drop();
  }
  ui.onAction({ aim: randomAim, grab: () => grab(), shake, rain, reset });
  ui.setCount(0, FEATURES.length);

  function onLifted(b) {
    if (!b) {
      ui.showCard({ tag: 'MISS', title: 'Missed!', text: 'Nothing under the claw. Aim at a cube and try again.' });
      sfx.miss();
      return;
    }
    if (b.kind === 'cube') {
      const f = FEATURES[b.feature];
      const first = !grabbed.has(b.feature);
      grabbed.add(b.feature);
      ui.setCount(grabbed.size, FEATURES.length);
      if (grabbed.size === FEATURES.length && first) {
        ui.showCard({ tag: `[00${b.feature + 1}] ${f.label}`, title: f.title, text: `${f.text} That is all ${FEATURES.length}! Start billing free.`, done: true });
      } else {
        ui.showCard({ tag: `[00${b.feature + 1}] FEATURE`, title: f.title, text: f.text });
      }
      sfx.win();
      bot.cheer(grabbed.size === FEATURES.length ? 2.4 : 1.2);
    } else if (b.kind === 'coin') {
      ui.showCard({ tag: '₹ COIN', title: 'Keep your coins', text: 'BILLFORCE is free of cost. Grab a cube to see a feature.' });
      sfx.clamp();
    } else {
      ui.showCard({ tag: 'BALL', title: 'Just a ball', text: 'Fun, but the features are in the cubes. Aim for one!' });
      sfx.clamp();
    }
  }

  /* ---------- pointer ---------- */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1);
  const hit = new THREE.Vector3();
  const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  function pointToPit(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(aimPlane, hit) ? hit : null;
  }
  canvas.addEventListener('pointermove', (ev) => {
    const r = canvas.getBoundingClientRect();
    parallax.tx = ((ev.clientX - r.left) / r.width) * 2 - 1;
    parallax.ty = ((ev.clientY - r.top) / r.height) * 2 - 1;
    if (ev.pointerType !== 'mouse' || clawState.mode !== 'idle') return;
    const p = pointToPit(ev);
    if (!p) return;
    clawState.tx = THREE.MathUtils.clamp(p.x, -bounds.x + 0.6, bounds.x - 0.6);
    clawState.tz = THREE.MathUtils.clamp(p.z, -bounds.z + 0.5, bounds.z - 0.5);
  });
  let downAt = null;
  canvas.addEventListener('pointerdown', (ev) => {
    downAt = { x: ev.clientX, y: ev.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', (ev) => {
    if (!downAt) return;
    const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
    const quick = performance.now() - downAt.t < 600;
    downAt = null;
    if (moved > 12 || !quick) return;
    const p = pointToPit(ev);
    grab(ev.pointerType === 'mouse' || !p ? null : { x: p.x, z: p.z });
  });
  canvas.addEventListener('pointercancel', () => (downAt = null));

  /* ---------- the loop ---------- */
  const dummy = new THREE.Object3D();
  let running = false;
  let raf = 0;
  let last = performance.now();
  let acc = 0;
  let clock = 0;
  let intro = reduceMotion ? 1 : 0;
  let coordsT = 0;

  function update(dt) {
    clock += dt;
    const cs = clawState;

    // Claw movement.
    const speed = cs.mode === 'seek' ? 7 : 5;
    const ax = (cs.tx - cs.x) * speed;
    const az = (cs.tz - cs.z) * speed;
    const lim = cs.mode === 'idle' || cs.mode === 'seek' ? 9 : 0;
    cs.vx = THREE.MathUtils.clamp(ax, -lim, lim);
    cs.vz = THREE.MathUtils.clamp(az, -lim, lim);
    if (cs.mode === 'idle' || cs.mode === 'seek' || cs.mode === 'up') {
      cs.x += cs.vx * dt;
      cs.z += cs.vz * dt;
    }
    cs.t += dt;
    switch (cs.mode) {
      case 'seek':
        if (Math.hypot(cs.tx - cs.x, cs.tz - cs.z) < 0.06 || cs.t > 2) beginDescent();
        break;
      case 'down': {
        if (cs.pick) {
          cs.x += (cs.pick.p.x - cs.x) * Math.min(1, dt * 6);
          cs.z += (cs.pick.p.z - cs.z) * Math.min(1, dt * 6);
          cs.targetY = Math.max(1.25, cs.pick.p.y + 0.95);
        }
        cs.y -= dt * 5.5;
        if (cs.y <= cs.targetY) {
          cs.y = cs.targetY;
          cs.mode = 'close';
          cs.t = 0;
          cs.openTarget = cs.closeAngle;
          sfx.clamp();
        }
        break;
      }
      case 'close':
        if (cs.t > 0.32) {
          if (cs.pick) {
            cs.holdBody = cs.pick;
            cs.pick.held = true;
            cs.pick.v.set(0, 0, 0);
          }
          cs.mode = 'up';
          cs.t = 0;
          cs.tx = cs.x;
          cs.tz = cs.z;
          setTimeout(() => onLifted(cs.holdBody), 380);
        }
        break;
      case 'up':
        cs.y += dt * 3.6;
        if (cs.y >= CLAW_REST) {
          cs.y = CLAW_REST;
          cs.mode = 'hold';
          cs.t = 0;
        }
        break;
      case 'hold':
        if (cs.t > (cs.holdBody ? 1.6 : 0.2)) {
          cs.mode = 'release';
          cs.t = 0;
          cs.openTarget = 0.5;
          if (cs.holdBody) {
            cs.holdBody.held = false;
            cs.holdBody.v.set((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5);
            cs.holdBody = null;
            sfx.drop();
          }
          wake();
        }
        break;
      case 'release':
        if (cs.t > 0.45) {
          cs.mode = 'idle';
          cs.openTarget = 0.22;
          cs.pick = null;
        }
        break;
      default:
        break;
    }
    cs.open += (cs.openTarget - cs.open) * Math.min(1, dt * 10);

    // Held body follows the claw (eased in so it does not jump).
    if (cs.holdBody) {
      const b = cs.holdBody;
      tmp.set(cs.x, cs.y - 0.95, cs.z);
      b.p.lerp(tmp, Math.min(1, dt * 14));
      dq.setFromAxisAngle(UP, dt * 1.4);
      b.q.premultiply(dq);
    }
    clawBody.p.set(cs.x, cs.y + 0.1, cs.z);
    if (cs.y < 3.2) wake();

    // Physics at a fixed rate.
    if (!sleeping) {
      acc += dt;
      let steps = 0;
      while (acc >= 1 / 120 && steps < 5) {
        step(1 / 120);
        acc -= 1 / 120;
        steps++;
      }
      if (steps === 5) acc = 0;
    }

    // Claw pose.
    const lean = reduceMotion ? 0 : 0.035;
    claw.head.rotation.z += (-cs.vx * lean - claw.head.rotation.z) * Math.min(1, dt * 6);
    claw.head.rotation.x += (cs.vz * lean - claw.head.rotation.x) * Math.min(1, dt * 6);
    claw.root.position.set(cs.x, cs.y, cs.z);
    claw.coil.scale.y = (TOP - (cs.y + 0.78)) / claw.coilLength;
    for (const h of claw.hinges) h.rotation.z = cs.open;

    // Lock-on ring and laser.
    const target = cs.mode === 'idle' || cs.mode === 'seek' ? candidateAt(cs.x, cs.z) : cs.pick && !cs.holdBody ? cs.pick : null;
    if (target) {
      lock.visible = true;
      lock.position.set(target.p.x, target.p.y, target.p.z);
      lock.scale.setScalar(target.r * 2.9 + Math.sin(clock * 6) * 0.05);
      lock.rotation.z += dt * 1.2;
    } else lock.visible = false;
    const laserTop = cs.y - 1.3;
    const laserBottom = target && !cs.holdBody ? target.p.y + target.r : 0;
    laser.visible = laserTop - laserBottom > 0.1 && !cs.holdBody;
    laser.scale.y = Math.max(0.01, laserTop - laserBottom);
    laser.position.set(cs.x, (laserTop + laserBottom) / 2, cs.z);

    // Write the pile into the meshes.
    for (const b of bodies) {
      if (b.kind === 'cube') {
        b.mesh.position.copy(b.p);
        b.mesh.quaternion.copy(b.q);
      } else if (b.kind === 'ball' || b.kind === 'coin') {
        dummy.position.copy(b.p);
        dummy.quaternion.copy(b.q);
        dummy.scale.setScalar(b.s);
        dummy.updateMatrix();
        b.mesh.setMatrixAt(b.index, dummy.matrix);
      }
    }
    ballMesh.instanceMatrix.needsUpdate = true;
    coinMesh.instanceMatrix.needsUpdate = true;

    // BillBot watches the claw.
    bot.update(dt, clock, cs, reduceMotion);

    // Camera: intro dolly, a little parallax, shake.
    intro = Math.min(1, intro + dt / 1.8);
    const e = 1 - Math.pow(1 - intro, 3);
    parallax.x += (parallax.tx - parallax.x) * Math.min(1, dt * 3);
    parallax.y += (parallax.ty - parallax.y) * Math.min(1, dt * 3);
    camera.position.copy(camBase).sub(camTarget).multiplyScalar(1 + (1 - e) * 0.35).add(camTarget);
    if (!reduceMotion) {
      camera.position.x += parallax.x * 0.7;
      camera.position.y -= parallax.y * 0.35;
    }
    if (shakeT > 0) {
      shakeT -= dt;
      camera.position.x += (Math.random() - 0.5) * 0.25 * shakeT;
      camera.position.y += (Math.random() - 0.5) * 0.25 * shakeT;
    }
    camera.lookAt(camTarget);

    coordsT -= dt;
    if (coordsT <= 0) {
      coordsT = 0.1;
      ui.setCoords(cs.x, cs.z, target && target.kind === 'cube' ? FEATURES[target.feature].label : target ? target.kind.toUpperCase() : '—');
    }
  }

  function frame(now) {
    raf = running ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    renderer.render(scene, camera);
  }
  function setRunning(on) {
    if (on === running) return;
    running = on;
    if (on) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  layout();
  buildPile(true);
  update(0);
  renderer.render(scene, camera);
  host.classList.add('is-ready');

  let visible = true;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    setRunning(visible && !document.hidden);
  }).observe(host);
  document.addEventListener('visibilitychange', () => setRunning(visible && !document.hidden));
  new ResizeObserver(() => layout()).observe(host);
  setRunning(true);

  // For automated checks of the page.
  window.__billforceMachine = { grab, randomAim, shake, rain, reset, state: () => ({ mode: clawState.mode, grabbed: grabbed.size, bodies: bodies.length }) };

  /* ======================================================================= */

  function buildClaw() {
    const root = new THREE.Group();
    // Coiled cable from the top of the screen down to the claw.
    class Helix extends THREE.Curve {
      constructor(turns, radius, length) {
        super();
        this.turns = turns;
        this.radius = radius;
        this.length = length;
      }
      getPoint(t, target = new THREE.Vector3()) {
        const a = t * this.turns * Math.PI * 2;
        return target.set(Math.cos(a) * this.radius, t * this.length, Math.sin(a) * this.radius);
      }
    }
    const coilLength = TOP - (CLAW_REST + 0.78);
    const coil = new THREE.Mesh(new THREE.TubeGeometry(new Helix(Math.round(coilLength * 4.2), 0.13, coilLength), Math.round(coilLength * 110), 0.034, 7, false), chrome);
    coil.position.y = 0.78;
    coil.castShadow = true;
    root.add(coil);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 8), inkGloss);
    core.scale.y = coilLength;
    core.position.y = coilLength / 2;
    coil.add(core);

    // The head swings from where the cable holds it.
    const head = new THREE.Group();
    head.position.y = 0.78;
    root.add(head);
    const add = (geo, mat, y) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y - 0.78;
      m.castShadow = true;
      head.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 24), chrome, 0.68);
    add(new THREE.CylinderGeometry(0.24, 0.34, 0.34, 40), chrome, 0.4);
    add(new THREE.CylinderGeometry(0.4, 0.4, 0.13, 48), blueGloss, 0.18);
    add(new THREE.TorusGeometry(0.4, 0.025, 10, 48), gold, 0.255).rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.37, 40, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), chrome, 0.12);
    add(new THREE.SphereGeometry(0.08, 16, 12), gold, -0.26);

    const fingerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.17, -0.12, 0),
      new THREE.Vector3(0.34, -0.42, 0),
      new THREE.Vector3(0.41, -0.82, 0),
      new THREE.Vector3(0.35, -1.13, 0),
      new THREE.Vector3(0.18, -1.36, 0),
    ]);
    const fingerGeo = new THREE.TubeGeometry(fingerCurve, 40, 0.065, 12, false);
    const knuckleGeo = new THREE.SphereGeometry(0.1, 20, 14);
    const tipGeo = new THREE.SphereGeometry(0.075, 16, 12);
    const hinges = [];
    for (let i = 0; i < 3; i++) {
      const spin = new THREE.Group();
      spin.rotation.y = (i / 3) * Math.PI * 2 + Math.PI / 6;
      spin.position.y = -0.1 - 0.78;
      head.add(spin);
      const hinge = new THREE.Group();
      hinge.position.x = 0.22;
      spin.add(hinge);
      const finger = new THREE.Mesh(fingerGeo, chrome);
      finger.castShadow = true;
      hinge.add(finger);
      const knuckle = new THREE.Mesh(knuckleGeo, blueGloss);
      hinge.add(knuckle);
      const tip = new THREE.Mesh(tipGeo, gold);
      tip.position.set(0.18, -1.36, 0);
      hinge.add(tip);
      hinges.push(hinge);
    }
    return { root, head, coil, coilLength, hinges };
  }

  function buildBot() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const mesh = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      body.add(m);
      return m;
    };
    // Sitting on the floor, legs out in front.
    mesh(new RoundedBoxGeometry(1.5, 1.25, 1.1, 5, 0.28), blueGloss, 0, 1.05, 0);
    mesh(new RoundedBoxGeometry(1.14, 0.64, 0.14, 4, 0.1), inkGloss, 0, 1.12, 0.52);
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#dff0ff', emissive: '#bfe1ff', emissiveIntensity: 1.4 });
    const eyes = [-0.22, 0.22].map((x) => {
      const e = mesh(new THREE.CapsuleGeometry(0.07, 0.13, 4, 12), eyeMat, x, 1.16, 0.6);
      e.castShadow = false;
      return e;
    });
    const smile = mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 24, Math.PI), gold, 0, 0.99, 0.6);
    smile.rotation.z = Math.PI;
    mesh(new RoundedBoxGeometry(0.92, 0.07, 0.24, 2, 0.03), inkGloss, 0, 1.68, 0.06);
    // A bill comes out of the top when you grab a feature.
    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 1.05),
      new THREE.MeshStandardMaterial({ map: receiptTexture(), roughness: 0.9, side: THREE.DoubleSide }),
    );
    paper.position.set(0, 1.2, 0.06);
    paper.castShadow = true;
    body.add(paper);
    mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 10), chrome, 0.5, 1.88, -0.25);
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#f0a726', emissive: '#f0a726', emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.3 });
    const bulb = mesh(new THREE.SphereGeometry(0.09, 20, 14), bulbMat, 0.5, 2.12, -0.25);
    const arms = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.78, 1.25, 0.05);
      body.add(pivot);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.42, 4, 12), chrome);
      arm.position.y = -0.3;
      arm.castShadow = true;
      pivot.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), gold);
      hand.position.y = -0.62;
      pivot.add(hand);
      pivot.rotation.z = side * 0.25;
      return { pivot, side };
    });
    for (const side of [-1, 1]) {
      const leg = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.55, 16), chrome, side * 0.38, 0.47, 0.62);
      leg.rotation.x = Math.PI / 2;
      mesh(new RoundedBoxGeometry(0.3, 0.26, 0.36, 3, 0.1), gold, side * 0.38, 0.43, 0.97);
    }
    let blink = 2;
    let cheer = 0;
    let printed = 0;
    let printTarget = 0;
    return {
      root,
      cheer(seconds) {
        cheer = Math.max(cheer, seconds);
        printTarget = Math.min(0.82, printTarget + 0.28);
      },
      update(dt, t, cs, still) {
        // Look toward the claw.
        const wp = root.position;
        const yaw = THREE.MathUtils.clamp(Math.atan2(cs.x - wp.x, 6) * 1.2, -0.7, 0.7);
        body.rotation.y += (yaw * 0.6 - Math.sign(wp.x) * 0.3 - body.rotation.y) * Math.min(1, dt * 4);
        const look = THREE.MathUtils.clamp((cs.x - wp.x) * 0.02, -0.06, 0.06);
        const lookY = THREE.MathUtils.clamp((cs.y - 3) * 0.02, -0.04, 0.06);
        blink -= dt;
        const closed = blink < 0.12 ? 0.15 : 1;
        if (blink < 0) blink = 2.5 + Math.random() * 3;
        eyes.forEach((e, i) => {
          e.position.x = (i ? 0.22 : -0.22) + look;
          e.position.y = 1.16 + lookY;
          e.scale.y = closed;
        });
        if (cheer > 0) cheer -= dt;
        const party = cheer > 0 && !still;
        body.position.y = -0.3 + (party ? Math.abs(Math.sin(t * 9)) * 0.22 : still ? 0 : Math.sin(t * 1.6) * 0.02);
        for (const a of arms) a.pivot.rotation.z = a.side * (party ? 1.6 + Math.sin(t * 14 + a.side) * 0.5 : 0.25 + Math.sin(t * 1.6) * 0.04);
        bulbMat.emissiveIntensity = party ? 1.5 + Math.sin(t * 20) : 0.6 + Math.sin(t * 2) * 0.2;
        printed += (printTarget - printed) * Math.min(1, dt * 2.5);
        if (cheer <= 0) printTarget = Math.max(0, printTarget - dt * 0.04);
        paper.position.y = 1.2 + printed;
        bulb.position.y = 2.12 + (party ? Math.sin(t * 18) * 0.03 : 0);
      },
    };
  }
}

/* Every face of a rounded cube reads the right way round from outside (the stock UVs mirror some faces). */
function boxUvs(geo, size) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const map = [
    (x, y, z) => [0.5 - z, 0.5 + y],
    (x, y, z) => [0.5 + z, 0.5 + y],
    (x, y, z) => [0.5 + x, 0.5 - z],
    (x, y, z) => [0.5 + x, 0.5 + z],
    (x, y, z) => [0.5 + x, 0.5 + y],
    (x, y, z) => [0.5 - x, 0.5 + y],
  ];
  for (const g of geo.groups) {
    const f = map[g.materialIndex];
    for (let i = g.start; i < g.start + g.count; i++) {
      const [u, v] = f(pos.getX(i) / size, pos.getY(i) / size, pos.getZ(i) / size);
      uv.setXY(i, u, v);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/* ---------- textures drawn on a canvas ---------- */

function canvasTexture(w, h, draw, aniso = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

function gridTexture(aniso) {
  const t = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#e9ebef';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#cfd4dc';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 256, 256);
    g.fillStyle = '#b9c0cb';
    g.fillRect(0, 0, 8, 8);
  }, aniso);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(100, 100);
  return t;
}

function cubeTexture(f, i, aniso) {
  return canvasTexture(512, 512, (g) => {
    g.fillStyle = f.bg;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = f.fg;
    g.globalAlpha = 0.35;
    g.lineWidth = 4;
    g.strokeRect(70, 70, 372, 372);
    g.globalAlpha = 1;
    g.fillStyle = f.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 190;
    g.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`;
    const w = g.measureText(f.label).width;
    if (w > 330) {
      size = Math.floor((size * 330) / w);
      g.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`;
    }
    g.fillText(f.label, 256, 262);
    g.font = '600 30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    g.fillText(`[00${i + 1}]`, 256, 118);
    g.font = '600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    g.fillText(f.sub, 256, 398);
  }, aniso);
}

function coinTexture(aniso) {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = '#f2b544';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#a8731a';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(128, 128, 104, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#8a5a10';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 150px "Space Grotesk", system-ui, sans-serif';
    g.fillText('₹', 128, 136);
  }, aniso);
}

function lockTexture() {
  return canvasTexture(256, 256, (g) => {
    g.strokeStyle = '#2563eb';
    g.lineCap = 'round';
    g.lineWidth = 12;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(128, 128, 104, i * (Math.PI / 2) + 0.25, (i + 1) * (Math.PI / 2) - 0.25);
      g.stroke();
    }
    g.lineWidth = 4;
    g.globalAlpha = 0.6;
    g.beginPath();
    g.arc(128, 128, 84, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = '#f0a726';
    for (const [x, y] of [[128, 8], [248, 128], [128, 248], [8, 128]]) g.fillRect(x - 6, y - 6, 12, 12);
  });
}

function receiptTexture() {
  return canvasTexture(256, 344, (g, w, h) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0b1220';
    g.textAlign = 'center';
    g.font = '700 28px "Space Grotesk", system-ui, sans-serif';
    g.fillText('BILLFORCE', w / 2, 46);
    g.font = '500 16px ui-monospace, Menlo, Consolas, monospace';
    g.fillText('TAX INVOICE', w / 2, 72);
    g.fillText('- - - - - - - - - - - -', w / 2, 96);
    g.textAlign = 'left';
    const rows = [['Masala tea x2', '40'], ['Samosa x3', '45'], ['CGST 2.5%', '2'], ['SGST 2.5%', '2']];
    rows.forEach(([a, b], i) => {
      g.fillText(a, 22, 126 + i * 26);
      g.textAlign = 'right';
      g.fillText(b, w - 22, 126 + i * 26);
      g.textAlign = 'left';
    });
    g.textAlign = 'center';
    g.fillText('- - - - - - - - - - - -', w / 2, 236);
    g.font = '700 24px "Space Grotesk", system-ui, sans-serif';
    g.fillText('TOTAL ₹89', w / 2, 270);
    g.font = '500 15px ui-monospace, Menlo, Consolas, monospace';
    g.fillText('THANK YOU · VISIT AGAIN', w / 2, 306);
  });
}

/* ---------- the page around the canvas ---------- */

function makeUi() {
  const q = (s) => document.querySelector(s);
  const card = q('[data-card]');
  const count = q('[data-count]');
  const total = q('[data-count-total]');
  const coords = q('[data-coords]');
  const soundBtn = q('[data-sound]');
  let hideTimer = 0;
  return {
    onAction(map) {
      document.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fn = map[btn.dataset.act];
          if (fn) fn();
        });
      });
    },
    onSound(fn) {
      if (!soundBtn) return;
      soundBtn.addEventListener('click', () => {
        const on = soundBtn.getAttribute('aria-pressed') !== 'true';
        soundBtn.setAttribute('aria-pressed', String(on));
        soundBtn.querySelector('[data-sound-label]').textContent = on ? 'SOUND ON' : 'SOUND OFF';
        fn(on);
      });
    },
    setCount(n, of) {
      if (count) count.textContent = String(n).padStart(2, '0');
      if (total) total.textContent = String(of).padStart(2, '0');
      document.querySelectorAll('[data-feature-dot]').forEach((d, i) => d.classList.toggle('on', i < n));
    },
    setCoords(x, z, what) {
      if (coords) coords.textContent = `X ${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} · Z ${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(2)} · ${what}`;
    },
    showCard({ tag, title, text, done }) {
      if (!card) return;
      card.querySelector('[data-card-tag]').textContent = tag;
      card.querySelector('[data-card-title]').textContent = title;
      card.querySelector('[data-card-text]').textContent = text;
      card.classList.toggle('done', !!done);
      card.hidden = false;
      card.classList.remove('show');
      void card.offsetWidth;
      card.classList.add('show');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => this.hideCard(), done ? 9000 : 5200);
    },
    hideCard() {
      if (!card) return;
      card.classList.remove('show');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => (card.hidden = true), 300);
    },
  };
}
