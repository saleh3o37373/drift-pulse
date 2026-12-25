// DRIFT PULSE 3D — Drift-to-Charge Floating Sky-Arena Combat Racer
// Fixed 60Hz physics loop, Three.js 0.180 + UnrealBloomPass, Web Audio SFX & Live D1 Global Leaderboard
(() => {
  const mount = document.getElementById('game-canvas-mount');
  if (!mount || typeof window.THREE === 'undefined') return;

  const THREE = window.THREE;
  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // DOM References
  const scoreEl = document.getElementById('hud-score');
  const waveEl = document.getElementById('hud-wave');
  const comboEl = document.getElementById('hud-combo');
  const kosEl = document.getElementById('hud-kos');
  const shieldsEl = document.getElementById('hud-shields');
  const calloutEl = document.getElementById('hud-callout');
  const tierLabelEl = document.getElementById('hud-tier-label');
  const chargePctEl = document.getElementById('hud-charge-pct');
  const chargeFillEl = document.getElementById('hud-charge-fill');

  const btnPlay = document.getElementById('btn-play');
  const btnPause = document.getElementById('btn-pause');
  const btnMute = document.getElementById('btn-mute');
  const btnLeaderboard = document.getElementById('btn-leaderboard');
  const btnOpenBoardOv = document.getElementById('btn-open-board-ov');
  const btnCloseBoard = document.getElementById('btn-close-board');
  const touchLeft = document.getElementById('touch-left');
  const touchRight = document.getElementById('touch-right');
  const touchDrift = document.getElementById('touch-drift');

  const overlayEl = document.getElementById('screen-overlay');
  const ovEyebrowEl = document.getElementById('ov-eyebrow');
  const ovTitleEl = document.getElementById('ov-title');
  const ovDescEl = document.getElementById('ov-desc');
  const ovFinishWrap = document.getElementById('ov-finish-picker');
  const ovGameOverBox = document.getElementById('ov-gameover-box');
  const goScoreEl = document.getElementById('go-score');
  const goWaveEl = document.getElementById('go-wave');
  const goKosEl = document.getElementById('go-kos');
  const goComboEl = document.getElementById('go-combo');
  const scoreForm = document.getElementById('score-submit-form');
  const callsignInput = document.getElementById('player-callsign');
  const btnSubmitScore = document.getElementById('btn-submit-score');
  const submitStatusEl = document.getElementById('score-submit-status');

  const lbModal = document.getElementById('leaderboard-modal');
  const lbMetaEl = document.getElementById('lb-meta');
  const lbTbody = document.getElementById('lb-tbody');

  // Car Livery Palettes
  const FINISHES = {
    solar: { body: 0xe64526, trim: 0xf8fafc, glow: 0xff6b4d, label: 'Solar Apex' },
    mint: { body: 0x0d9488, trim: 0x0f172a, glow: 0x2dd4bf, label: 'Cyber Mint' },
    cobalt: { body: 0x2563eb, trim: 0xe0f2fe, glow: 0x38bdf8, label: 'Cobalt Drift' },
    gold: { body: 0xd99b1e, trim: 0x18181b, glow: 0xfbbf24, label: 'Gold Rush' },
  };
  let selectedFinish = 'solar';

  // Restore saved callsign & car finish
  try {
    const savedName = window.localStorage.getItem('drift_pulse_callsign');
    if (savedName && callsignInput) callsignInput.value = savedName;
    const savedFin = window.localStorage.getItem('drift_pulse_finish');
    if (savedFin && FINISHES[savedFin]) selectedFinish = savedFin;
  } catch {
    // ignore storage errors
  }

  // =========================================================================
  // SYNTHESIZED WEB AUDIO ENGINE (Engine, Drift Screech, Plasma, EMP Boom)
  // =========================================================================
  let audioCtx = null;
  let muted = false;

  const ensureAudio = () => {
    if (muted) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  };

  const playTone = (freq, dur, type = 'triangle', vol = 0.12, endFreq = null, delay = 0) => {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  const playNoise = (dur = 0.16, vol = 0.14, cutoff = 1200) => {
    const ctx = ensureAudio();
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.34));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start();
  };

  const sfxFire = (tier) => {
    if (tier === 3) {
      playNoise(0.36, 0.24, 900);
      playTone(150, 0.42, 'sawtooth', 0.18, 36);
      playTone(440, 0.25, 'sine', 0.14, 880, 0.02);
      playTone(660, 0.28, 'triangle', 0.12, 1320, 0.05);
    } else if (tier === 2) {
      playTone(620, 0.18, 'sawtooth', 0.11, 220);
      playTone(880, 0.16, 'triangle', 0.1, 320, 0.03);
    } else {
      playTone(540, 0.14, 'triangle', 0.11, 210);
    }
  };

  const sfxExplosion = (ringOut) => {
    playNoise(0.24, 0.18, 1100);
    playTone(140, 0.2, 'sawtooth', 0.14, 48);
    if (ringOut) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        playTone(f, 0.22, 'sine', 0.1, null, i * 0.04)
      );
    }
  };

  const sfxDamage = () => {
    playNoise(0.3, 0.22, 650);
    playTone(180, 0.28, 'square', 0.14, 55);
  };

  const sfxPickup = () => {
    [440, 554.37, 659.25, 880].forEach((f, i) => playTone(f, 0.2, 'triangle', 0.1, null, i * 0.045));
  };

  const sfxWaveClear = () => {
    [330, 415.3, 493.88, 659.25].forEach((f, i) => playTone(f, 0.3, 'triangle', 0.12, null, i * 0.06));
  };

  // =========================================================================
  // THREE.JS SCENE, SKY ARENA, LIGHTING & BLOOM
  // =========================================================================
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'game-canvas';
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090d1c);
  scene.fog = new THREE.FogExp2(0x090d1c, 0.0085);

  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.2, 220);
  camera.position.set(0, 26, 26);

  const hemi = new THREE.HemisphereLight(0x88b4ff, 0x161229, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(22, 42, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -38;
  sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 38;
  sun.shadow.camera.bottom = -38;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 110;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0x38bdf8, 1.0);
  rim.position.set(-28, 18, -24);
  scene.add(rim);

  let composer = null;
  let bloomPass = null;
  const initComposer = (w, h) => {
    if (THREE.EffectComposer && THREE.RenderPass && THREE.UnrealBloomPass && THREE.OutputPass) {
      composer = new THREE.EffectComposer(renderer);
      composer.addPass(new THREE.RenderPass(scene, camera));
      bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.45, 0.78);
      composer.addPass(bloomPass);
      composer.addPass(new THREE.OutputPass());
    }
  };

  // =========================================================================
  // FLOATING OCTAGONAL SKY ARENA + SKYLINE PILLARS
  // =========================================================================
  const ARENA_RADIUS = 29;

  const createArenaTexture = () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext('2d');

    // Deep slate cyber asphalt
    ctx.fillStyle = '#141a2e';
    ctx.fillRect(0, 0, 1024, 1024);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 1024; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 1024);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(1024, i);
      ctx.stroke();
    }

    // Concentric arena rings + danger outer cliff ring
    const cx = 512;
    const cy = 512;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 180, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 10;
    ctx.setLineDash([28, 18]);
    ctx.beginPath();
    ctx.arc(cx, cy, 415, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, 488, 0, Math.PI * 2);
    ctx.stroke();

    // Center studio mark
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.font = '900 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DRIFT PULSE', cx, cy - 16);
    ctx.font = '700 22px sans-serif';
    ctx.fillText('SKY ARENA', cx, cy + 32);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const deckTex = createArenaTexture();
  const deckTopMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.72,
    metalness: 0.18,
  });
  const deckSideMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.7,
  });

  const arenaDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS - 1.6, 2.8, 32),
    [deckSideMat, deckTopMat, deckSideMat]
  );
  arenaDeck.position.y = -1.4;
  arenaDeck.receiveShadow = true;
  scene.add(arenaDeck);

  // Glowing neon rim ring around the floating cliff edge
  const rimEdgeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const rimEdge = new THREE.Mesh(new THREE.TorusGeometry(ARENA_RADIUS, 0.22, 12, 64), rimEdgeMat);
  rimEdge.rotation.x = Math.PI / 2;
  rimEdge.position.y = 0.05;
  scene.add(rimEdge);

  // 8 Floating perimeter beacons + distant skyline towers below
  const beaconRings = [];
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 });
  const beaconGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const r = ARENA_RADIUS + 1.4;
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 4.4, 8), pylonMat);
    pylon.position.set(Math.cos(a) * r, 0.8, Math.sin(a) * r);
    scene.add(pylon);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.08, 8, 20), beaconGlowMat);
    halo.position.set(Math.cos(a) * r, 3.2, Math.sin(a) * r);
    scene.add(halo);
    beaconRings.push(halo);
  }

  // Distant floating monolith towers for atmospheric sky-arena depth
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x0f162c, roughness: 0.6, metalness: 0.4 });
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * Math.PI * 2 + 0.15;
    const dist = 48 + (i % 3) * 18;
    const h = 24 + (i % 5) * 14;
    const w = 4 + (i % 3) * 2.5;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), towerMat);
    tower.position.set(Math.cos(a) * dist, -h * 0.55 - 4, Math.sin(a) * dist);
    scene.add(tower);
  }

  // Ambient drifting cyber stars
  const STAR_COUNT = 160;
  const starPos = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i += 1) {
    starPos[i * 3] = (Math.random() - 0.5) * 140;
    starPos[i * 3 + 1] = -20 + Math.random() * 65;
    starPos[i * 3 + 2] = (Math.random() - 0.5) * 140;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starPoints = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.32, transparent: true, opacity: 0.6 })
  );
  scene.add(starPoints);

  // =========================================================================
  // HERO 3D SCULPTED DRIFT CAR + ROOF PLASMA RING
  // =========================================================================
  const playerRoot = new THREE.Group();
  scene.add(playerRoot);

  const carBodyGroup = new THREE.Group();
  playerRoot.add(carBodyGroup);

  const carBodyMat = new THREE.MeshStandardMaterial({
    color: FINISHES[selectedFinish].body,
    roughness: 0.25,
    metalness: 0.72,
  });
  const carTrimMat = new THREE.MeshStandardMaterial({
    color: FINISHES[selectedFinish].trim,
    roughness: 0.35,
    metalness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1326,
    roughness: 0.1,
    metalness: 0.95,
  });
  const carGlowMat = new THREE.MeshStandardMaterial({
    color: FINISHES[selectedFinish].glow,
    emissive: FINISHES[selectedFinish].glow,
    emissiveIntensity: 1.5,
  });

  // Lower main chassis (forward = -Z)
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.52, 3.65), carBodyMat);
  chassis.position.y = 0.58;
  chassis.castShadow = true;
  carBodyGroup.add(chassis);

  // Sloped front nose splitter
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.28, 0.75), carTrimMat);
  nose.position.set(0, 0.42, -1.92);
  nose.rotation.x = 0.22;
  carBodyGroup.add(nose);

  // Cockpit cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.48, 1.55), glassMat);
  cabin.position.set(0, 1.0, -0.05);
  cabin.castShadow = true;
  carBodyGroup.add(cabin);

  // GT Rear Wing Spoiler
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.42), carTrimMat);
  wing.position.set(0, 1.18, 1.55);
  wing.rotation.x = 0.14;
  carBodyGroup.add(wing);

  [-0.65, 0.65].forEach((sx) => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.22), carTrimMat);
    strut.position.set(sx, 0.96, 1.5);
    carBodyGroup.add(strut);
  });

  // Glowing Headlights & Tail Light Strip
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  [-0.56, 0.56].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), headlightMat);
    hl.position.set(hx, 0.62, -1.86);
    carBodyGroup.add(hl);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.14, 0.08), carGlowMat);
  tailBar.position.set(0, 0.68, 1.84);
  carBodyGroup.add(tailBar);

  // 4 Wheels with glowing alloy rims
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 });
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);
  const wheels = [];
  [
    [-0.92, 0.42, -1.18],
    [0.92, 0.42, -1.18],
    [-0.94, 0.42, 1.15],
    [0.94, 0.42, 1.15],
  ].forEach(([wx, wy, wz]) => {
    const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
    wMesh.rotation.z = Math.PI / 2;
    wMesh.position.set(wx, wy, wz);
    wMesh.castShadow = true;
    carBodyGroup.add(wMesh);
    wheels.push(wMesh);
  });

  // Twin exhaust flame cones
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
  const flames = [-0.46, 0.46].map((fx) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 10), flameMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(fx, 0.44, 2.25);
    carBodyGroup.add(cone);
    return cone;
  });

  // Roof Plasma Charge Halo (grows & shifts color as you drift!)
  const chargeHaloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.25,
    side: THREE.DoubleSide,
  });
  const chargeHalo = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.1, 10, 40), chargeHaloMat);
  chargeHalo.rotation.x = Math.PI / 2;
  chargeHalo.position.y = 0.28;
  playerRoot.add(chargeHalo);

  const playerLight = new THREE.PointLight(0x38bdf8, 8, 14, 1.5);
  playerLight.position.set(0, 1.6, 0);
  playerRoot.add(playerLight);

  const applyCarFinish = (key) => {
    const f = FINISHES[key] || FINISHES.solar;
    selectedFinish = FINISHES[key] ? key : 'solar';
    carBodyMat.color.setHex(f.body);
    carTrimMat.color.setHex(f.trim);
    carGlowMat.color.setHex(f.glow);
    carGlowMat.emissive.setHex(f.glow);
    try {
      window.localStorage.setItem('drift_pulse_finish', selectedFinish);
    } catch {
      // ignore
    }
    document.querySelectorAll('[data-car-finish]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-car-finish') === selectedFinish);
    });
  };
  applyCarFinish(selectedFinish);

  // =========================================================================
  // SHARED ENEMY, PROJECTILE, SHOCKWAVE & PARTICLE POOLS
  // =========================================================================
  const scoutGeo = new THREE.ConeGeometry(1.05, 2.5, 4);
  const scoutMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.6,
  });
  const flankerGeo = new THREE.OctahedronGeometry(1.05, 0);
  const flankerMat = new THREE.MeshStandardMaterial({
    color: 0xa855f7,
    emissive: 0x6b21a8,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.7,
  });
  const heavyGeo = new THREE.BoxGeometry(2.3, 1.35, 3.2);
  const heavyMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0x9a3412,
    emissiveIntensity: 0.5,
    roughness: 0.4,
    metalness: 0.7,
  });

  const boltGeo = new THREE.SphereGeometry(0.36, 10, 10);
  const boltMatCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const boltMatAmber = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  const pickupGeo = new THREE.OctahedronGeometry(0.75, 0);
  const pickupMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.2,
    roughness: 0.2,
    metalness: 0.7,
  });
  const beaconBeamGeo = new THREE.CylinderGeometry(0.18, 0.5, 9, 12, 1, true);
  const beaconBeamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Expanding 3D Shockwave Ring (Tier 2 & Tier 3 EMP Blast!)
  const shockGeo = new THREE.RingGeometry(0.8, 1.5, 56);
  const shockMat = new THREE.MeshBasicMaterial({
    color: 0xe879f9,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.rotation.x = -Math.PI / 2;
  shockMesh.position.y = 0.24;
  scene.add(shockMesh);
  let shockLife = 0;
  let shockMaxScale = 16;

  // Reusable 3D Spark Particle System (200 sparks for explosions + drift trails)
  const SPARK_COUNT = 200;
  const sparkPos = new Float32Array(SPARK_COUNT * 3);
  const sparkCol = new Float32Array(SPARK_COUNT * 3);
  const sparkVel = Array.from({ length: SPARK_COUNT }, () => new THREE.Vector3());
  const sparkLife = new Float32Array(SPARK_COUNT);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparkPoints = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
  scene.add(sparkPoints);

  const tmpColor = new THREE.Color();
  const spawnSparks = (x, y, z, count, hexColor, speedScale = 1) => {
    tmpColor.setHex(hexColor);
    let spawned = 0;
    for (let i = 0; i < SPARK_COUNT && spawned < count; i += 1) {
      if (sparkLife[i] <= 0) {
        sparkPos[i * 3] = x + (Math.random() - 0.5) * 0.5;
        sparkPos[i * 3 + 1] = y + Math.random() * 0.4;
        sparkPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5;
        sparkCol[i * 3] = tmpColor.r;
        sparkCol[i * 3 + 1] = tmpColor.g;
        sparkCol[i * 3 + 2] = tmpColor.b;
        const a = Math.random() * Math.PI * 2;
        const spd = (3.5 + Math.random() * 11) * speedScale;
        sparkVel[i].set(Math.cos(a) * spd, (2.2 + Math.random() * 6.5) * speedScale, Math.sin(a) * spd);
        sparkLife[i] = 0.45 + Math.random() * 0.45;
        spawned += 1;
      }
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;
  };

  // =========================================================================
  // GAME STATE & RULES
  // =========================================================================
  let state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
  let score = 0;
  let wave = 1;
  let knockouts = 0;
  let combo = 1;
  let maxCombo = 1;
  let comboTimer = 0;
  let shields = 3;
  let invulnTimer = 0;
  let overdriveTimer = 0;
  let shakeMag = 0;
  let calloutTimer = 0;
  let scoreSubmitted = false;

  // Player Car Physics
  let px = 0;
  let pz = 8;
  let pHeading = 0; // 0 faces -Z
  let pVx = 0;
  let pVz = 0;
  let pDriftSlip = 0; // visual tail whip angle while drifting
  let isDrifting = false;
  let wasDrifting = false;
  let charge = 0; // 0..100

  let enemies = [];
  let bolts = [];
  let pickups = [];
  let waveRemainingToSpawn = 0;
  let spawnCooldown = 0;
  let pickupCooldown = 9;

  const keys = { up: false, down: false, left: false, right: false, drift: false };

  const showCallout = (text, kind = 'cyan') => {
    if (!calloutEl) return;
    calloutEl.textContent = text;
    calloutEl.className = `hud-callout is-showing is-${kind}`;
    calloutTimer = 1.3;
  };

  const updateHud = () => {
    if (scoreEl) scoreEl.textContent = score.toLocaleString('en-GB');
    if (waveEl) waveEl.textContent = String(wave);
    if (comboEl) comboEl.textContent = overdriveTimer > 0 ? `x${combo * 2}⚡` : `x${combo}`;
    if (kosEl) kosEl.textContent = String(knockouts);

    if (shieldsEl) {
      shieldsEl.querySelectorAll('.shield-pip').forEach((pip, idx) => {
        pip.classList.toggle('is-on', idx < shields);
      });
    }

    const pct = Math.round(charge);
    if (chargePctEl) chargePctEl.textContent = `${pct}%`;
    if (chargeFillEl) {
      chargeFillEl.style.width = `${pct}%`;
      chargeFillEl.className =
        pct >= 100
          ? 'charge-fill is-tier3'
          : pct >= 70
            ? 'charge-fill is-tier2'
            : pct >= 35
              ? 'charge-fill is-tier1'
              : 'charge-fill';
    }
    if (tierLabelEl) {
      if (pct >= 100) tierLabelEl.textContent = '100% OVERCHARGE — RELEASE FOR 360° EMP BLAST!';
      else if (pct >= 70) tierLabelEl.textContent = 'TIER 2 READY — RELEASE FOR QUAD RAILGUN!';
      else if (pct >= 35) tierLabelEl.textContent = 'TIER 1 READY — RELEASE FOR TWIN BOLTS!';
      else tierLabelEl.textContent = 'HOLD SPACE WHILE STEERING TO DRIFT & CHARGE';
    }
  };

  const clearEntities = () => {
    enemies.forEach((e) => scene.remove(e.mesh));
    bolts.forEach((b) => scene.remove(b.mesh));
    pickups.forEach((p) => scene.remove(p.mesh));
    enemies = [];
    bolts = [];
    pickups = [];
  };

  const beginWave = (waveNum) => {
    wave = waveNum;
    waveRemainingToSpawn = 4 + waveNum * 2;
    spawnCooldown = 0.65;
    if (waveNum > 1) {
      sfxWaveClear();
      score += waveNum * 150;
      showCallout(`WAVE ${waveNum} — INCOMING DRONES!`, 'amber');
    }
    updateHud();
  };

  const spawnEnemy = () => {
    const r = Math.random();
    let kind = 'scout';
    if (wave >= 2 && r > 0.68) kind = 'flanker';
    if (wave >= 3 && r > 0.82) kind = 'heavy';

    // Spawn near perimeter away from player so it's always fair
    let angle = Math.random() * Math.PI * 2;
    let sx = Math.cos(angle) * (ARENA_RADIUS - 3.5);
    let sz = Math.sin(angle) * (ARENA_RADIUS - 3.5);
    if (Math.hypot(sx - px, sz - pz) < 12) {
      angle += Math.PI;
      sx = Math.cos(angle) * (ARENA_RADIUS - 3.5);
      sz = Math.sin(angle) * (ARENA_RADIUS - 3.5);
    }

    let mesh;
    let hp = 1;
    let speed = 10.2 + Math.min(wave * 0.75, 7);
    let radius = 1.2;
    let points = 120;

    if (kind === 'scout') {
      mesh = new THREE.Mesh(scoutGeo, scoutMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.castShadow = true;
    } else if (kind === 'flanker') {
      mesh = new THREE.Mesh(flankerGeo, flankerMat);
      mesh.castShadow = true;
      speed *= 1.2;
      points = 180;
    } else {
      mesh = new THREE.Mesh(heavyGeo, heavyMat);
      mesh.castShadow = true;
      hp = 2;
      speed *= 0.82;
      radius = 1.75;
      points = 300;
    }

    mesh.position.set(sx, 0.9, sz);
    scene.add(mesh);
    spawnSparks(sx, 0.8, sz, 10, kind === 'heavy' ? 0xf97316 : 0xef4444, 0.5);

    enemies.push({
      kind,
      mesh,
      x: sx,
      y: 0.9,
      z: sz,
      vx: 0,
      vz: 0,
      vy: 0,
      hp,
      speed,
      radius,
      points,
      falling: false,
      knockTimer: 0,
    });
  };

  const spawnPickup = () => {
    if (pickups.length >= 2) return;
    const a = Math.random() * Math.PI * 2;
    const dist = 6 + Math.random() * (ARENA_RADIUS - 12);
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    const grp = new THREE.Group();
    const core = new THREE.Mesh(pickupGeo, pickupMat);
    const beam = new THREE.Mesh(beaconBeamGeo, beaconBeamMat);
    beam.position.y = 4.5;
    grp.add(core);
    grp.add(beam);
    grp.position.set(x, 1.1, z);
    scene.add(grp);
    pickups.push({ mesh: grp, core, x, z, life: 14 });
  };

  const awardKill = (enemy, ringOut = false) => {
    knockouts += 1;
    comboTimer = 4.5;
    const mult = combo * (overdriveTimer > 0 ? 2 : 1);
    const bonus = ringOut ? 250 : 0;
    const gained = (enemy.points + bonus) * mult;
    score += gained;
    combo += 1;
    if (combo > maxCombo) maxCombo = combo;
    sfxExplosion(ringOut);
    spawnSparks(enemy.x, Math.max(0.6, enemy.y), enemy.z, ringOut ? 34 : 22, ringOut ? 0xfbbf24 : 0x38bdf8);
    if (ringOut) {
      showCallout(`CLIFF RING-OUT! +${gained.toLocaleString('en-GB')}`, 'gold');
    } else if (combo >= 4) {
      showCallout(`COMBO x${combo}! +${gained.toLocaleString('en-GB')}`, 'cyan');
    }
    updateHud();
  };

  const releaseDriftBlast = () => {
    if (charge < 35) {
      charge = Math.max(0, charge - 10);
      return;
    }

    const tier = charge >= 100 ? 3 : charge >= 70 ? 2 : 1;
    charge = 0;
    sfxFire(tier);

    // Tier 3: MASSIVE 360° EMP SHOCKWAVE BLAST!
    if (tier === 3) {
      shockMesh.position.set(px, 0.28, pz);
      shockMat.color.setHex(0xe879f9);
      shockMaxScale = 19;
      shockLife = 1.0;
      shakeMag = 0.9;
      spawnSparks(px, 1.0, pz, 60, 0xe879f9, 1.35);
      showCallout('360° EMP OVERCHARGE BLAST!', 'magenta');

      for (let i = enemies.length - 1; i >= 0; i -= 1) {
        const e = enemies[i];
        if (e.falling) continue;
        const dx = e.x - px;
        const dz = e.z - pz;
        const d = Math.hypot(dx, dz);
        if (d < 18.5) {
          const nx = d > 0.01 ? dx / d : 1;
          const nz = d > 0.01 ? dz / d : 0;
          if (e.kind === 'heavy' && e.hp > 1) {
            e.hp -= 1;
            e.vx = nx * 36;
            e.vz = nz * 36;
            e.knockTimer = 0.65;
          } else {
            // Launch them outward or vaporize!
            e.vx = nx * 42;
            e.vz = nz * 42;
            e.knockTimer = 0.8;
            if (d < 11) {
              awardKill(e, false);
              scene.remove(e.mesh);
              enemies.splice(i, 1);
            }
          }
        }
      }
      updateHud();
      return;
    }

    // Tier 1 (2 bolts) or Tier 2 (4 bolts + mini push wave)
    const boltCount = tier === 2 ? 4 : 2;
    if (tier === 2) {
      shockMesh.position.set(px, 0.25, pz);
      shockMat.color.setHex(0xfbbf24);
      shockMaxScale = 9.5;
      shockLife = 0.75;
      shakeMag = 0.45;
      showCallout('QUAD RAILGUN SALVO!', 'amber');
    } else {
      shakeMag = 0.22;
    }

    // Sort active enemies by nearest to player
    const targets = enemies
      .filter((e) => !e.falling)
      .sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));

    for (let i = 0; i < boltCount; i += 1) {
      const target = targets[i % Math.max(1, targets.length)] || null;
      const spread = (i - (boltCount - 1) / 2) * 0.28;
      const angle = pHeading + spread;
      const mesh = new THREE.Mesh(boltGeo, tier === 2 ? boltMatAmber : boltMatCyan);
      mesh.position.set(px, 1.0, pz);
      scene.add(mesh);
      bolts.push({
        mesh,
        x: px,
        z: pz,
        vx: -Math.sin(angle) * 34,
        vz: -Math.cos(angle) * 34,
        target,
        tier,
        life: 1.6,
      });
    }
    spawnSparks(px, 1.0, pz, 16, tier === 2 ? 0xfbbf24 : 0x38bdf8, 0.8);
    updateHud();
  };

  const takePlayerHit = (reasonText) => {
    if (invulnTimer > 0) return;
    shields -= 1;
    combo = 1;
    invulnTimer = 1.65;
    shakeMag = 0.75;
    sfxDamage();
    spawnSparks(px, 1.0, pz, 30, 0xef4444, 1.1);
    showCallout(reasonText, 'danger');

    if (shields <= 0) {
      endGame();
    } else {
      updateHud();
    }
  };

  // =========================================================================
  // OVERLAY & LEADERBOARD MODAL CONTROLS
  // =========================================================================
  const showOverlay = (mode) => {
    if (!overlayEl) return;
    overlayEl.classList.add('is-visible');
    if (mode === 'title') {
      if (ovEyebrowEl) ovEyebrowEl.textContent = 'UNIQUE 3D ARENA COMBAT RACER';
      if (ovTitleEl) ovTitleEl.innerHTML = 'DRIFT <span>PULSE</span>';
      if (ovDescEl) {
        ovDescEl.innerHTML =
          'Your car has <strong>zero normal ammo</strong>. Hold <strong>Space</strong> while steering to powerslide and charge your roof plasma core — then <strong>release</strong> to fire homing bolts or unleash a <strong>360° EMP shockwave</strong>!';
      }
      if (ovFinishWrap) ovFinishWrap.hidden = false;
      if (ovGameOverBox) ovGameOverBox.hidden = true;
      if (btnPlay) btnPlay.textContent = 'Launch Arena →';
    } else if (mode === 'paused') {
      if (ovEyebrowEl) ovEyebrowEl.textContent = 'RUN PAUSED';
      if (ovTitleEl) ovTitleEl.innerHTML = 'ENGINES <span>IDLING</span>';
      if (ovDescEl) ovDescEl.textContent = 'Press Esc, P, or Resume to jump straight back into the drift.';
      if (ovFinishWrap) ovFinishWrap.hidden = true;
      if (ovGameOverBox) ovGameOverBox.hidden = true;
      if (btnPlay) btnPlay.textContent = 'Resume Drift →';
    } else if (mode === 'gameover') {
      if (ovEyebrowEl) ovEyebrowEl.textContent = 'HULL DESTROYED · RUN COMPLETE';
      if (ovTitleEl) ovTitleEl.innerHTML = 'RUN <span>FINISHED</span>';
      if (ovDescEl) ovDescEl.textContent = 'Submit your callsign below to lock your run onto the live Cloudflare D1 Global Leaderboard!';
      if (ovFinishWrap) ovFinishWrap.hidden = false;
      if (ovGameOverBox) ovGameOverBox.hidden = false;
      if (goScoreEl) goScoreEl.textContent = score.toLocaleString('en-GB');
      if (goWaveEl) goWaveEl.textContent = String(wave);
      if (goKosEl) goKosEl.textContent = String(knockouts);
      if (goComboEl) goComboEl.textContent = `x${maxCombo}`;
      if (btnSubmitScore) btnSubmitScore.disabled = false;
      if (submitStatusEl) {
        submitStatusEl.textContent = '';
        submitStatusEl.className = 'submit-status';
      }
      if (btnPlay) btnPlay.textContent = 'Drift Again →';
    }
  };

  const hideOverlay = () => {
    if (overlayEl) overlayEl.classList.remove('is-visible');
  };

  const renderLeaderboardRows = (entries, highlightId = null) => {
    if (!lbTbody) return;
    lbTbody.replaceChildren();
    if (!entries || entries.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = 'No runs recorded yet — be the first #1!';
      tr.appendChild(td);
      lbTbody.appendChild(tr);
      return;
    }
    entries.forEach((entry, idx) => {
      const tr = document.createElement('tr');
      if (highlightId && entry.id === highlightId) tr.className = 'is-you';
      const cells = [
        `#${idx + 1}`,
        entry.player_name,
        Number(entry.score).toLocaleString('en-GB'),
        `W${entry.wave}`,
        String(entry.knockouts),
        `x${entry.max_combo}`,
      ];
      cells.forEach((txt, cIdx) => {
        const td = document.createElement('td');
        if (cIdx === 1 || cIdx === 2) {
          const strong = document.createElement('strong');
          strong.textContent = txt;
          td.appendChild(strong);
        } else {
          td.textContent = txt;
        }
        tr.appendChild(td);
      });
      lbTbody.appendChild(tr);
    });
  };

  const fetchLeaderboard = async (highlightId = null) => {
    try {
      const res = await fetch('/api/leaderboard');
      if (!res.ok) throw new Error('HTTP error');
      const data = await res.json();
      if (lbMetaEl) {
        lbMetaEl.textContent = `${Number(data.totalRuns || 0).toLocaleString('en-GB')} total runs recorded worldwide on Cloudflare D1`;
      }
      renderLeaderboardRows(data.entries || [], highlightId);
    } catch {
      if (lbMetaEl) lbMetaEl.textContent = 'Could not load global rankings right now.';
    }
  };

  const openLeaderboardModal = (highlightId = null) => {
    if (lbModal) lbModal.hidden = false;
    fetchLeaderboard(highlightId);
  };

  const closeLeaderboardModal = () => {
    if (lbModal) lbModal.hidden = true;
  };

  const startNewRun = () => {
    ensureAudio();
    clearEntities();
    score = 0;
    wave = 1;
    knockouts = 0;
    combo = 1;
    maxCombo = 1;
    comboTimer = 0;
    shields = 3;
    invulnTimer = 0.8;
    overdriveTimer = 0;
    scoreSubmitted = false;
    px = 0;
    pz = 8;
    pHeading = 0;
    pVx = 0;
    pVz = -12;
    pDriftSlip = 0;
    charge = 0;
    isDrifting = false;
    wasDrifting = false;
    pickupCooldown = 8;
    state = 'playing';
    hideOverlay();
    closeLeaderboardModal();
    if (btnPause) {
      btnPause.textContent = 'Pause';
      btnPause.setAttribute('aria-pressed', 'false');
    }
    beginWave(1);
    showCallout('HOLD SPACE TO DRIFT & CHARGE!', 'cyan');
  };

  const togglePause = () => {
    if (state === 'playing') {
      state = 'paused';
      if (btnPause) {
        btnPause.textContent = 'Resume';
        btnPause.setAttribute('aria-pressed', 'true');
      }
      showOverlay('paused');
    } else if (state === 'paused') {
      state = 'playing';
      if (btnPause) {
        btnPause.textContent = 'Pause';
        btnPause.setAttribute('aria-pressed', 'false');
      }
      hideOverlay();
    }
  };

  const endGame = () => {
    state = 'gameover';
    updateHud();
    showOverlay('gameover');
    if (callsignInput) {
      window.setTimeout(() => callsignInput.focus(), 120);
    }
  };

  // =========================================================================
  // FIXED-TIMESTEP PHYSICS UPDATE (60Hz)
  // =========================================================================
  const updatePhysics = (dt) => {
    if (state !== 'playing') return;

    if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
    if (overdriveTimer > 0) overdriveTimer = Math.max(0, overdriveTimer - dt);
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0 && combo > 1) {
        combo = 1;
        updateHud();
      }
    }
    if (calloutTimer > 0) {
      calloutTimer -= dt;
      if (calloutTimer <= 0 && calloutEl) calloutEl.classList.remove('is-showing');
    }

    // 1. Player Arcade Drift Car Physics
    const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    isDrifting = keys.drift;

    // Release drift -> FIRE!
    if (wasDrifting && !isDrifting) {
      releaseDriftBlast();
    }
    wasDrifting = isDrifting;

    // Turn rate increases dramatically while drifting!
    const turnRate = isDrifting ? 3.55 : 2.35;
    pHeading += steerInput * turnRate * dt;

    // Forward vector
    const fwdX = -Math.sin(pHeading);
    const fwdZ = -Math.cos(pHeading);

    // Smooth auto-cruise so players never stall, plus W boost / S brake
    let targetSpeed = keys.up ? 24.5 : keys.down ? 7.0 : 17.5;
    if (isDrifting) targetSpeed *= 0.92;
    if (overdriveTimer > 0) targetSpeed *= 1.15;

    // Arcade grip vs drift slide blend
    const grip = isDrifting ? 2.6 : 7.8;
    pVx = THREE.MathUtils.damp(pVx, fwdX * targetSpeed, grip, dt);
    pVz = THREE.MathUtils.damp(pVz, fwdZ * targetSpeed, grip, dt);

    px += pVx * dt;
    pz += pVz * dt;

    // Visual tail whip angle while drifting
    const targetSlip = isDrifting ? steerInput * 0.42 : 0;
    pDriftSlip = THREE.MathUtils.damp(pDriftSlip, targetSlip, 10, dt);

    // Charge Plasma Ring while drifting!
    if (isDrifting) {
      const chargeRate = (Math.abs(steerInput) > 0 ? 58 : 34) * (overdriveTimer > 0 ? 1.45 : 1);
      charge = Math.min(100, charge + chargeRate * dt);
      // Emit glowing rear-tire drift sparks
      if (Math.random() < 0.72) {
        const sparkHex = charge >= 100 ? 0xe879f9 : charge >= 70 ? 0xfbbf24 : 0x38bdf8;
        spawnSparks(px - fwdX * 1.4, 0.25, pz - fwdZ * 1.4, 2, sparkHex, 0.45);
      }
      updateHud();
    } else if (charge > 0) {
      charge = Math.max(0, charge - 12 * dt);
      updateHud();
    }

    // One-Way Perimeter Energy Barrier for Player (enemies still fly off the cliff for Ring-Outs!)
    const distCenter = Math.hypot(px, pz);
    if (distCenter > ARENA_RADIUS - 1.35) {
      const nx = px / distCenter;
      const nz = pz / distCenter;
      px = nx * (ARENA_RADIUS - 1.35);
      pz = nz * (ARENA_RADIUS - 1.35);
      // Reflect outward velocity smoothly inward along the glowing barrier
      const outward = pVx * nx + pVz * nz;
      if (outward > 0) {
        pVx -= nx * outward * 1.65;
        pVz -= nz * outward * 1.65;
        spawnSparks(px + nx * 1.0, 0.7, pz + nz * 1.0, 12, 0x38bdf8, 0.7);
        shakeMag = Math.max(shakeMag, 0.16);
      }
    }

    // 2. Wave & Pickup Spawning
    if (waveRemainingToSpawn > 0) {
      spawnCooldown -= dt;
      if (spawnCooldown <= 0 && enemies.length < 14) {
        spawnEnemy();
        waveRemainingToSpawn -= 1;
        spawnCooldown = Math.max(0.45, 1.35 - wave * 0.08);
      }
    } else if (enemies.length === 0) {
      beginWave(wave + 1);
    }

    pickupCooldown -= dt;
    if (pickupCooldown <= 0) {
      spawnPickup();
      pickupCooldown = 11 + Math.random() * 5;
    }

    // 3. Update Pickups
    for (let i = pickups.length - 1; i >= 0; i -= 1) {
      const p = pickups[i];
      p.life -= dt;
      p.core.rotation.y += dt * 2.8;
      p.core.position.y = Math.sin(p.life * 4) * 0.28;
      if (Math.hypot(p.x - px, p.z - pz) < 2.6) {
        if (shields < 3) shields += 1;
        overdriveTimer = 8.0;
        score += 300 * combo;
        sfxPickup();
        spawnSparks(p.x, 1.0, p.z, 26, 0xfbbf24);
        showCallout('TURBO CORE · +SHIELD & 2× OVERDRIVE!', 'gold');
        scene.remove(p.mesh);
        pickups.splice(i, 1);
        updateHud();
        continue;
      }
      if (p.life <= 0) {
        scene.remove(p.mesh);
        pickups.splice(i, 1);
      }
    }

    // 4. Update Homing Plasma Bolts
    for (let i = bolts.length - 1; i >= 0; i -= 1) {
      const b = bolts[i];
      b.life -= dt;
      if (b.target && !b.target.falling && enemies.includes(b.target)) {
        const dx = b.target.x - b.x;
        const dz = b.target.z - b.z;
        const d = Math.hypot(dx, dz) || 1;
        b.vx = THREE.MathUtils.damp(b.vx, (dx / d) * 42, 9, dt);
        b.vz = THREE.MathUtils.damp(b.vz, (dz / d) * 42, 9, dt);
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, 1.0, b.z);

      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j -= 1) {
        const e = enemies[j];
        if (e.falling) continue;
        if (Math.hypot(e.x - b.x, e.z - b.z) < e.radius + 0.9) {
          e.hp -= 1;
          const spd = Math.hypot(b.vx, b.vz) || 1;
          e.vx = (b.vx / spd) * (b.tier === 2 ? 32 : 22);
          e.vz = (b.vz / spd) * (b.tier === 2 ? 32 : 22);
          e.knockTimer = 0.5;
          hit = true;
          if (e.hp <= 0) {
            awardKill(e, false);
            scene.remove(e.mesh);
            enemies.splice(j, 1);
          } else {
            sfxExplosion(false);
            spawnSparks(e.x, 1.0, e.z, 14, 0xf97316);
          }
          break;
        }
      }

      if (hit || b.life <= 0 || Math.hypot(b.x, b.z) > ARENA_RADIUS + 14) {
        scene.remove(b.mesh);
        bolts.splice(i, 1);
      }
    }

    // 5. Update Pursuing Enemy Drones & Cliff Ring-Outs!
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];

      if (e.falling) {
        e.vy -= 36 * dt;
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.y += e.vy * dt;
        e.mesh.position.set(e.x, e.y, e.z);
        e.mesh.rotation.x += 5 * dt;
        e.mesh.rotation.z += 4 * dt;
        if (e.y < -22) {
          scene.remove(e.mesh);
          enemies.splice(i, 1);
        }
        continue;
      }

      if (e.knockTimer > 0) {
        e.knockTimer -= dt;
        e.vx *= Math.exp(-2.2 * dt);
        e.vz *= Math.exp(-2.2 * dt);
      } else {
        // Flankers lead slightly ahead of player; scouts/heavies chase direct
        const aimX = e.kind === 'flanker' ? px + pVx * 0.45 : px;
        const aimZ = e.kind === 'flanker' ? pz + pVz * 0.45 : pz;
        const dx = aimX - e.x;
        const dz = aimZ - e.z;
        const d = Math.hypot(dx, dz) || 1;
        e.vx = THREE.MathUtils.damp(e.vx, (dx / d) * e.speed, 4.5, dt);
        e.vz = THREE.MathUtils.damp(e.vz, (dz / d) * e.speed, 4.5, dt);
      }

      e.x += e.vx * dt;
      e.z += e.vz * dt;
      e.mesh.position.set(e.x, e.y, e.z);
      e.mesh.rotation.y = Math.atan2(-e.vx, -e.vz);

      // Cliff Ring-Out!
      if (Math.hypot(e.x, e.z) > ARENA_RADIUS + 0.2) {
        e.falling = true;
        awardKill(e, true);
        continue;
      }

      // Collision with player car
      if (Math.hypot(e.x - px, e.z - pz) < e.radius + 1.15) {
        const dx = e.x - px;
        const dz = e.z - pz;
        const d = Math.hypot(dx, dz) || 1;
        e.vx = (dx / d) * 26;
        e.vz = (dz / d) * 26;
        e.knockTimer = 0.45;
        takePlayerHit('DRONE IMPACT! -1 SHIELD');
      }
    }
  };

  // =========================================================================
  // VISUAL DRAW LOOP (60-120fps smooth visuals even on title / gameover)
  // =========================================================================
  const drawFrame = (dt, nowSec) => {
    if (state === 'title') {
      // Smooth showcase drift circle on title screen
      const a = nowSec * 0.65;
      px = Math.cos(a) * 11;
      pz = Math.sin(a) * 11;
      pHeading = -a;
      pDriftSlip = 0.32;
      charge = 50 + Math.sin(nowSec * 1.8) * 48;
    }

    playerRoot.position.set(px, 0, pz);
    carBodyGroup.rotation.y = pHeading + pDriftSlip;
    carBodyGroup.visible = invulnTimer <= 0 || Math.floor(nowSec * 18) % 2 === 0;

    // Spin wheels & flicker exhaust flames
    const speedMag = Math.hypot(pVx, pVz);
    wheels.forEach((w) => {
      w.rotation.x -= (speedMag + 4) * dt * 0.9;
    });
    const flameScale = (isDrifting || keys.up ? 1.35 : 0.75) + Math.sin(nowSec * 36) * 0.22;
    flames.forEach((f) => f.scale.set(1, flameScale, 1));

    // Roof plasma charge halo scales & glows hotter with charge
    const haloScale = 1.0 + (charge / 100) * 1.15;
    chargeHalo.scale.setScalar(haloScale);
    chargeHalo.rotation.z = nowSec * (2 + charge * 0.08);
    const haloHex =
      charge >= 100 ? 0xe879f9 : charge >= 70 ? 0xfbbf24 : charge >= 35 ? 0x38bdf8 : 0x64748b;
    chargeHaloMat.color.setHex(haloHex);
    chargeHaloMat.opacity = 0.22 + (charge / 100) * 0.72;
    playerLight.color.setHex(haloHex);
    playerLight.intensity = 6 + (charge / 100) * 20;

    // Edge danger glow on arena rim when player nears cliff
    const edgeProx = THREE.MathUtils.clamp((Math.hypot(px, pz) - 18) / 11, 0, 1);
    rimEdgeMat.color.setHex(edgeProx > 0.55 ? 0xef4444 : 0x38bdf8);

    // Beacon ring idle rotation
    beaconRings.forEach((h, i) => {
      h.rotation.y = nowSec * 1.4 + i;
      h.rotation.x = Math.sin(nowSec * 1.1 + i) * 0.5;
    });

    // Shockwave expansion
    if (shockLife > 0) {
      shockLife = Math.max(0, shockLife - dt * 2.4);
      const s = 1 + (1 - shockLife) * shockMaxScale;
      shockMesh.scale.setScalar(s);
      shockMat.opacity = shockLife * 0.85;
    } else {
      shockMat.opacity = 0;
    }

    // 3D Spark particle update
    let dirtySparks = false;
    for (let i = 0; i < SPARK_COUNT; i += 1) {
      if (sparkLife[i] > 0) {
        sparkLife[i] = Math.max(0, sparkLife[i] - dt * 1.45);
        sparkVel[i].y -= 18 * dt;
        sparkPos[i * 3] += sparkVel[i].x * dt;
        sparkPos[i * 3 + 1] += sparkVel[i].y * dt;
        sparkPos[i * 3 + 2] += sparkVel[i].z * dt;
        dirtySparks = true;
      } else {
        sparkPos[i * 3 + 1] = -999;
      }
    }
    if (dirtySparks) sparkGeo.attributes.position.needsUpdate = true;

    // Smooth camera follow + impact shake
    shakeMag = Math.max(0, shakeMag - dt * 2.5);
    const sx = shakeMag > 0 && !prefersReduced ? (Math.random() - 0.5) * shakeMag * 1.2 : 0;
    const sy = shakeMag > 0 && !prefersReduced ? (Math.random() - 0.5) * shakeMag * 1.2 : 0;

    const camDistY = window.innerWidth < 700 ? 31 : 25;
    const camDistZ = window.innerWidth < 700 ? 27 : 22;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, px * 0.55, 5.5, dt) + sx;
    camera.position.y = THREE.MathUtils.damp(camera.position.y, camDistY, 5, dt) + sy;
    camera.position.z = THREE.MathUtils.damp(camera.position.z, pz * 0.55 + camDistZ, 5.5, dt);
    camera.lookAt(px * 0.45, 0.4, pz * 0.45);

    if (composer) composer.render();
    else renderer.render(scene, camera);
  };

  // =========================================================================
  // RESIZE, INPUTS & SCORE SUBMISSION
  // =========================================================================
  const onResize = () => {
    const w = Math.max(300, mount.clientWidth || window.innerWidth);
    const h = Math.max(400, mount.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (!composer) initComposer(w, h);
    else composer.setSize(w, h);
  };
  onResize();
  window.addEventListener('resize', onResize, { passive: true });

  window.addEventListener('keydown', (ev) => {
    // Do not hijack typing inside the callsign input!
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

    if (ev.code === 'ArrowUp' || ev.code === 'KeyW') keys.up = true;
    else if (ev.code === 'ArrowDown' || ev.code === 'KeyS') keys.down = true;
    else if (ev.code === 'ArrowLeft' || ev.code === 'KeyA') keys.left = true;
    else if (ev.code === 'ArrowRight' || ev.code === 'KeyD') keys.right = true;
    else if (ev.code === 'Space' || ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
      ev.preventDefault();
      if (state === 'title') startNewRun();
      else if (state === 'playing') keys.drift = true;
    } else if (ev.code === 'Escape' || ev.code === 'KeyP') {
      if (lbModal && !lbModal.hidden) {
        closeLeaderboardModal();
      } else if (state === 'playing' || state === 'paused') {
        ev.preventDefault();
        togglePause();
      }
    } else if (ev.code === 'KeyM') {
      muted = !muted;
      if (btnMute) {
        btnMute.textContent = muted ? 'Muted' : 'Sound On';
        btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
      }
    }
  });

  window.addEventListener('keyup', (ev) => {
    if (ev.code === 'ArrowUp' || ev.code === 'KeyW') keys.up = false;
    else if (ev.code === 'ArrowDown' || ev.code === 'KeyS') keys.down = false;
    else if (ev.code === 'ArrowLeft' || ev.code === 'KeyA') keys.left = false;
    else if (ev.code === 'ArrowRight' || ev.code === 'KeyD') keys.right = false;
    else if (ev.code === 'Space' || ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
      keys.drift = false;
    }
  });

  const bindHold = (el, keyName) => {
    if (!el) return;
    el.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      keys[keyName] = true;
    });
    const stop = () => {
      keys[keyName] = false;
    };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointerleave', stop);
    el.addEventListener('pointercancel', stop);
  };
  bindHold(touchLeft, 'left');
  bindHold(touchRight, 'right');
  bindHold(touchDrift, 'drift');

  document.querySelectorAll('[data-car-finish]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCarFinish(btn.getAttribute('data-car-finish') || 'solar');
    });
  });

  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      if (state === 'paused') togglePause();
      else startNewRun();
    });
  }
  if (btnPause) btnPause.addEventListener('click', togglePause);
  if (btnMute) {
    btnMute.addEventListener('click', () => {
      muted = !muted;
      btnMute.textContent = muted ? 'Muted' : 'Sound On';
      btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    });
  }
  if (btnLeaderboard) btnLeaderboard.addEventListener('click', () => openLeaderboardModal());
  if (btnOpenBoardOv) btnOpenBoardOv.addEventListener('click', () => openLeaderboardModal());
  if (btnCloseBoard) btnCloseBoard.addEventListener('click', closeLeaderboardModal);

  if (scoreForm) {
    scoreForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (scoreSubmitted || score < 1) return;
      const name = String(callsignInput ? callsignInput.value : '').trim();
      if (name.length < 2) {
        if (submitStatusEl) {
          submitStatusEl.textContent = 'Enter at least 2 characters for your callsign.';
          submitStatusEl.className = 'submit-status is-err';
        }
        return;
      }

      if (btnSubmitScore) btnSubmitScore.disabled = true;
      if (submitStatusEl) {
        submitStatusEl.textContent = 'Saving to global Cloudflare D1 leaderboard...';
        submitStatusEl.className = 'submit-status';
      }

      try {
        window.localStorage.setItem('drift_pulse_callsign', name);
      } catch {
        // ignore
      }

      try {
        const res = await fetch('/api/scores', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playerName: name,
            score,
            wave,
            knockouts,
            maxCombo,
            carFinish: selectedFinish,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not save score.');
        }
        scoreSubmitted = true;
        if (submitStatusEl) {
          submitStatusEl.textContent = `SAVED! You ranked #${data.rank} worldwide!`;
          submitStatusEl.className = 'submit-status is-ok';
        }
        renderLeaderboardRows(data.entries || [], data.id);
        openLeaderboardModal(data.id);
      } catch (err) {
        if (btnSubmitScore) btnSubmitScore.disabled = false;
        if (submitStatusEl) {
          submitStatusEl.textContent = err instanceof Error ? err.message : 'Failed to save score.';
          submitStatusEl.className = 'submit-status is-err';
        }
      }
    });
  }

  // =========================================================================
  // MAIN FIXED-TIMESTEP LOOP
  // =========================================================================
  const FIXED_DT = 1 / 60;
  let acc = 0;
  let lastTs = performance.now();

  updateHud();
  showOverlay('title');
  fetchLeaderboard();

  const loop = (now) => {
    const rawDt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    if (!document.hidden) {
      acc += rawDt;
      while (acc >= FIXED_DT) {
        updatePhysics(FIXED_DT);
        acc -= FIXED_DT;
      }
      drawFrame(rawDt, now * 0.001);
    }
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
})();
