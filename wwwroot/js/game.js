// ============================================================
//  South Park: Snowball Fight! — Three.js game renderer
//  All rendering lives here. All game logic lives in C#.
// ============================================================

/* global THREE */

window.SouthPark = (() => {
  // ── Internal state ────────────────────────────────────────────────────────
  let renderer, scene, camera;
  let dotNetRef;
  let gameState = 'menu';  // menu | playing | paused | gameover
  let lastTime  = 0;
  let animFrame = null;
  let pointerLocked = false;

  // Input
  const keys  = {};
  let   yaw   = 0,  pitch = 0;
  let   threw       = false;   // normal snowball (left-click)
  let   threwGolden = false;   // golden snowball (Q key)
  let   reloadReq   = false;   // reload request (R key)
  let   throwDir = { x: 0, y: 0, z: 0 };
  let   shootCooldown  = 0;
  let   goldenCooldown = 0;

  // Scene objects
  const enemyMeshes  = {};   // id → THREE.Group
  const playerBalls  = {};   // id → THREE.Mesh
  const enemyBalls   = {};   // id → THREE.Mesh
  const goldenBalls  = {};   // id → THREE.Mesh  (yellow special snowballs)

  // Screen shake
  let shakeAmount = 0;

  // ── Audio (Web Audio API — procedural, no audio files needed) ─────────────
  let _audioCtx = null;
  let _windNode = null;

  function audioCtx() {
    if (!_audioCtx) _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return _audioCtx;
  }

  function playThrowWhoosh() {
    const ctx = audioCtx();
    const dur = 0.18;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const flt = ctx.createBiquadFilter(); flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1200, ctx.currentTime);
    flt.frequency.linearRampToValueAtTime(600, ctx.currentTime + dur);
    flt.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(flt); flt.connect(gain); gain.connect(ctx.destination);
    src.start();
  }

  function playSnowballSplat() {
    const ctx = audioCtx();
    const dur = 0.18;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(flt); flt.connect(gain); gain.connect(ctx.destination);
    src.start();
  }

  function playGoldenSparkle() {
    const ctx = audioCtx(); const t = ctx.currentTime;
    [0, 0.06, 0.12].forEach((offset, i) => {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(600 + i * 200, t + offset);
      osc.frequency.linearRampToValueAtTime(1200 + i * 200, t + offset + 0.2);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.25);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t + offset); osc.stop(t + offset + 0.3);
    });
  }

  function playGoldenBoom() {
    const ctx = audioCtx(); const t = ctx.currentTime;
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.5);
    const gOsc = ctx.createGain();
    gOsc.gain.setValueAtTime(0.5, t);
    gOsc.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc.connect(gOsc); gOsc.connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.5);

    const dur = 0.4;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const nSrc = ctx.createBufferSource(); nSrc.buffer = buf;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 300;
    const gN = ctx.createGain();
    gN.gain.setValueAtTime(0.4, t);
    gN.gain.exponentialRampToValueAtTime(0.001, t + dur);
    nSrc.connect(flt); flt.connect(gN); gN.connect(ctx.destination);
    nSrc.start(t);
  }

  function playPlayerHurt() {
    const ctx = audioCtx(); const t = ctx.currentTime;
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(300, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.22);
  }

  function playReloadClick() {
    const ctx = audioCtx(); const t = ctx.currentTime;
    [0, 0.07, 0.14].forEach(offset => {
      const dur = 0.04;
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const flt = ctx.createBiquadFilter(); flt.type = 'highpass'; flt.frequency.value = 2000;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.15, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + dur);
      src.connect(flt); flt.connect(gain); gain.connect(ctx.destination);
      src.start(t + offset);
    });
  }

  function playWaveFanfare() {
    const ctx = audioCtx(); const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((freq, i) => {
      const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t + i * 0.12);
      gain.gain.linearRampToValueAtTime(0.1, t + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.12 + 0.22);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t + i * 0.12); osc.stop(t + i * 0.12 + 0.25);
    });
  }

  function startWindAmbience() {
    if (_windNode) return;
    const ctx = audioCtx();
    const bufSize = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) d[i] = Math.random() * 2 - 1;
    _windNode = ctx.createBufferSource();
    _windNode.buffer = buf; _windNode.loop = true;
    const flt = ctx.createBiquadFilter(); flt.type = 'bandpass';
    flt.frequency.value = 200; flt.Q.value = 0.5;
    const gain = ctx.createGain(); gain.gain.value = 0.04;
    _windNode.connect(flt); flt.connect(gain); gain.connect(ctx.destination);
    _windNode.start();
  }

  function stopWindAmbience() {
    if (_windNode) { try { _windNode.stop(); } catch(e) {} _windNode = null; }
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  // Kyle's arm — attached to camera so it's always visible in first-person
  let kyleArm;
  let armThrowTimer = 0;  // counts down when throwing, drives animation

  function init(ref) {
    dotNetRef = ref;
    buildScene();
    buildTown();
    buildSkybox();
    buildKyleArm();
    wireInputs();
    wireUI();
    renderer.setAnimationLoop(null); // we drive manually
  }

  function destroy() {
    cancelAnimationFrame(animFrame);
    renderer?.dispose();
  }

  // ── Scene setup ───────────────────────────────────────────────────────────
  function buildScene() {
    renderer = new THREE.WebGLRenderer({
      canvas: document.getElementById('game-canvas'),
      antialias: true,
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type    = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc8d8e8);
    scene.fog = new THREE.Fog(0xc8d8e8, 22, 48);

    camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.08, 120);
    camera.position.set(0, 1.7, 0);

    // Lighting — overcast winter day
    scene.add(new THREE.AmbientLight(0xddeeff, 1.2));

    const sun = new THREE.DirectionalLight(0xfff8e8, 1.6);
    sun.position.set(8, 18, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far  = 80;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -25;
    sun.shadow.camera.right = sun.shadow.camera.top   =  25;
    scene.add(sun);

    // Fill light (bounce from snow)
    const fill = new THREE.HemisphereLight(0xffffff, 0xaaccdd, 0.7);
    scene.add(fill);

    window.addEventListener('resize', () => {
      renderer.setSize(innerWidth, innerHeight);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    });
  }

  function buildKyleArm() {
    // Kyle's arm visible in the bottom-right of the screen (first-person view)
    // All parts are children of the camera so they move with the view
    kyleArm = new THREE.Group();

    const green     = new THREE.MeshLambertMaterial({ color: 0x3a8a3a }); // Kyle's jacket
    const skin      = new THREE.MeshLambertMaterial({ color: 0xffd5a8 });
    const snowWhite = new THREE.MeshLambertMaterial({ color: 0xeef4ff });

    // Sleeve / upper arm
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.38), green);
    kyleArm.add(sleeve);

    // Forearm (skin)
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.22), skin);
    forearm.position.set(0, 0, -0.29);
    kyleArm.add(forearm);

    // Fist / hand holding snowball
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.10), skin);
    fist.position.set(0, 0, -0.42);
    kyleArm.add(fist);

    // Snowball in hand
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07, 7, 6), snowWhite);
    ball.position.set(0, 0.1, -0.46);
    kyleArm.add(ball);

    // Position: bottom-right of view, angled naturally
    kyleArm.position.set(0.28, -0.26, -0.42);
    kyleArm.rotation.x = 0.25;  // tilt toward camera
    kyleArm.rotation.z = -0.15; // slight natural lean

    camera.add(kyleArm);
    // camera is already added to scene in buildScene via scene.add(camera) — but
    // we need the camera in the scene for children to render. Add it now:
    scene.add(camera);
  }

  function buildSkybox() {
    // Cloud-streaked sky (simple gradient dome)
    const skyGeo = new THREE.SphereGeometry(90, 16, 8);
    const skyMat = new THREE.MeshBasicMaterial({
      color: 0xaec8dc,
      side: THREE.BackSide,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Distant mountains
    const mtns = [
      { x: 0,   z: -55, w: 40, h: 18, d: 6 },
      { x: -40, z: -45, w: 30, h: 13, d: 5 },
      { x:  40, z: -45, w: 30, h: 13, d: 5 },
      { x:  0,  z:  55, w: 50, h: 15, d: 6 },
    ];
    mtns.forEach(m => {
      const geo = new THREE.ConeGeometry(m.w / 2, m.h, 5);
      const mat = new THREE.MeshLambertMaterial({ color: 0x8899aa });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(m.x, m.h / 2 - 1, m.z);
      scene.add(mesh);
      // Snow cap
      const capGeo = new THREE.ConeGeometry(m.w / 5, m.h * 0.35, 5);
      const capMat = new THREE.MeshLambertMaterial({ color: 0xeef4f8 });
      const cap    = new THREE.Mesh(capGeo, capMat);
      cap.position.set(m.x, m.h - 1, m.z);
      scene.add(cap);
    });
  }

  // ── Town construction ─────────────────────────────────────────────────────
  function buildTown() {
    // Snow ground
    const groundGeo = new THREE.PlaneGeometry(80, 80, 1, 1);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0xe8f0f4 });
    const ground    = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Road grid (grey strips)
    const roadMat = new THREE.MeshLambertMaterial({ color: 0x888899 });
    [[0, 80, 5, 80], [80, 5, 0, 80]].forEach(([w, d, x, z]) => {
      const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), roadMat);
      scene.add(r);
    });

    // ── Buildings ─────────────────────────────────────────────────────────
    const buildings = [
      // Cartman's house — big yellow
      { x: 10,   z:  7.5, w: 6,  d: 7, h: 4.5, wallCol: 0xf5c842, roofCol: 0xcc2222, label: "CARTMAN'S" },
      // Stan's house — red/cream
      { x: -10,  z:  7.5, w: 6,  d: 6, h: 4.0, wallCol: 0xe8dcc8, roofCol: 0xaa3322, label: "STAN'S" },
      // Kyle's house — dark green
      { x:  10,  z: -7.5, w: 5,  d: 6, h: 4.2, wallCol: 0x5b8a5b, roofCol: 0x3a5c3a, label: "KYLE'S" },
      // Kenny's trailer — rusty orange, small
      { x: -10,  z: -7.5, w: 7,  d: 4, h: 2.8, wallCol: 0xcc7733, roofCol: 0x885522, label: "KENNY'S" },
      // Butters' house — baby blue
      { x:  0,   z:  16,  w: 5,  d: 6, h: 3.8, wallCol: 0x88aacc, roofCol: 0x4466aa, label: "BUTTERS'" },
      // South Park Elementary — large brick
      { x:  0,   z: -15.5,w: 14, d: 7, h: 5.0, wallCol: 0xbb8866, roofCol: 0x665544, label: "ELEMENTARY" },
    ];

    buildings.forEach(b => buildHouse(b));

    // Street lamp posts
    [[-5,5],[5,5],[-5,-5],[5,-5]].forEach(([x,z]) => buildLamp(x, z));

    // Snow piles / decorations
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const r     = 7 + Math.random() * 3;
      buildSnowPile(Math.cos(angle) * r, Math.sin(angle) * r);
    }

    // Fence along roads
    buildFence();

    // South Park sign in centre
    buildSign();
  }

  function buildHouse({ x, z, w, d, h, wallCol, roofCol, label }) {
    const wallMat = new THREE.MeshLambertMaterial({ color: wallCol });
    const roofMat = new THREE.MeshLambertMaterial({ color: roofCol });

    // Walls
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    walls.position.set(x, h / 2, z);
    walls.castShadow = walls.receiveShadow = true;
    scene.add(walls);

    // Gabled roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.72, h * 0.55, 4), roofMat);
    roof.position.set(x, h + h * 0.55 / 2, z);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    scene.add(roof);

    // Snow on roof
    const snowMat = new THREE.MeshLambertMaterial({ color: 0xeef4f8 });
    const snow = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.68, h * 0.18, 4), snowMat);
    snow.position.set(x, h + h * 0.55 + h * 0.09 - 0.05, z);
    snow.rotation.y = Math.PI / 4;
    scene.add(snow);

    // Door
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 1.5, 0.05),
      new THREE.MeshLambertMaterial({ color: 0x553311 })
    );
    door.position.set(x, 0.75, z - d / 2 - 0.01);
    scene.add(door);

    // Windows
    const winMat = new THREE.MeshLambertMaterial({ color: 0xaaddff, emissive: 0x334455, emissiveIntensity: 0.4 });
    [[-w * 0.28, h * 0.6], [w * 0.28, h * 0.6]].forEach(([wx, wy]) => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 0.05), winMat);
      win.position.set(x + wx, wy, z - d / 2 - 0.01);
      scene.add(win);
    });
  }

  function buildLamp(x, z) {
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.5, 6), poleMat);
    pole.position.set(x, 1.75, z);
    scene.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.35),
      new THREE.MeshLambertMaterial({ color: 0x333333 }));
    head.position.set(x, 3.6, z);
    scene.add(head);

    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffcc }));
    glow.position.set(x, 3.48, z);
    scene.add(glow);

    const light = new THREE.PointLight(0xfff8cc, 1.2, 8);
    light.position.set(x, 3.4, z);
    scene.add(light);
  }

  function buildSnowPile(x, z) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xe8f0f4 });
    const pile = new THREE.Mesh(new THREE.SphereGeometry(0.5 + Math.random() * 0.4, 7, 5), mat);
    pile.position.set(x, 0.25, z);
    pile.scale.y = 0.4;
    pile.castShadow = true;
    scene.add(pile);
  }

  function buildFence() {
    const fenceMat = new THREE.MeshLambertMaterial({ color: 0xddcfbb });
    // Horizontal rail
    const rail = new THREE.Mesh(new THREE.BoxGeometry(38, 0.1, 0.08), fenceMat);
    rail.position.set(0, 1, -2.5);
    scene.add(rail);
    // Pickets
    for (let i = -18; i <= 18; i += 1.2) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.08), fenceMat);
      p.position.set(i, 0.55, -2.5);
      scene.add(p);
    }
  }

  function buildSign() {
    const postMat = new THREE.MeshLambertMaterial({ color: 0x8B6914 });
    [-0.35, 0.35].forEach(ox => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.1), postMat);
      post.position.set(ox, 1.1, -2);
      scene.add(post);
    });

    const signMat = new THREE.MeshLambertMaterial({ color: 0xf5e688 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.08), signMat);
    sign.position.set(0, 2.1, -2);
    scene.add(sign);
  }

  // ── Enemy character builder ───────────────────────────────────────────────
  const CHARACTER_DEFS = {
    Cartman:  { coat: 0xe63b2e, hat: 0xdd1111, pants: 0x2244aa, skin: 0xffd5a8, scaleX: 1.35 },
    Kyle:     { coat: 0x3a8a3a, hat: 0xcc8800, pants: 0x222266, skin: 0xffd5a8, scaleX: 1.00 },
    Stan:     { coat: 0x3366bb, hat: 0x1a3377, pants: 0x333366, skin: 0xffd5a8, scaleX: 1.00 },
    Kenny:    { coat: 0xff8c00, hat: 0xff6600, pants: 0x8b4513, skin: 0xffaa66, scaleX: 1.00 },
    Butters:  { coat: 0x6699dd, hat: 0x4477bb, pants: 0x223388, skin: 0xffd5a8, scaleX: 0.95 },
    // Wave-2+ clones get a tint modifier applied below
    Cartman2: { coat: 0xcc2222, hat: 0xaa0000, pants: 0x112288, skin: 0xffd5a8, scaleX: 1.35 },
    Kyle2:    { coat: 0x226622, hat: 0xaa6600, pants: 0x111144, skin: 0xffd5a8, scaleX: 1.00 },
    Stan2:    { coat: 0x224499, hat: 0x0a2255, pants: 0x222244, skin: 0xffd5a8, scaleX: 1.00 },
    Kenny2:   { coat: 0xcc6a00, hat: 0xcc4400, pants: 0x6b2f0b, skin: 0xffaa66, scaleX: 1.00 },
    Butters2: { coat: 0x4477bb, hat: 0x225599, pants: 0x112266, skin: 0xffd5a8, scaleX: 0.95 },
  };

  function mat(color) {
    return new THREE.MeshToonMaterial({ color });
  }

  function createCharacterMesh(name) {
    const def = CHARACTER_DEFS[name] ?? CHARACTER_DEFS.Stan;
    const g   = new THREE.Group();
    const sx  = def.scaleX;

    // Legs
    [-0.18 * sx, 0.18 * sx].forEach(lx => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22 * sx, 0.55, 0.24), mat(def.pants));
      leg.position.set(lx, 0.275, 0);
      leg.castShadow = true;
      g.add(leg);
    });

    // Body / coat
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6 * sx, 0.7, 0.32), mat(def.coat));
    body.position.set(0, 0.9, 0);
    body.castShadow = true;
    g.add(body);

    // Arms
    [-0.44 * sx, 0.44 * sx].forEach((ax, i) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2 * sx, 0.55, 0.22), mat(def.coat));
      arm.position.set(ax, 0.88, 0);
      arm.rotation.z = i === 0 ? 0.22 : -0.22;
      arm.castShadow = true;
      g.add(arm);
    });

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.48 * sx, 0.48, 0.44), mat(def.skin));
    head.position.set(0, 1.47, 0);
    head.castShadow = true;
    g.add(head);

    // Hat brim
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.64 * sx, 0.07, 0.6), mat(def.hat));
    brim.position.set(0, 1.73, 0);
    g.add(brim);

    // Hat crown
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.46 * sx, 0.28, 0.42), mat(def.hat));
    crown.position.set(0, 1.88, 0);
    g.add(crown);

    // Eyes (white + pupil)
    const eyeGeo   = new THREE.SphereGeometry(0.07, 6, 6);
    const pupilGeo = new THREE.SphereGeometry(0.04, 5, 5);
    [[-0.14 * sx, 0.14 * sx]].flat().forEach(ex => {
      const eyeW = new THREE.Mesh(eyeGeo, mat(0xffffff));
      eyeW.position.set(ex, 1.5, 0.215);
      g.add(eyeW);
      const pupil = new THREE.Mesh(pupilGeo, mat(0x111111));
      pupil.position.set(ex, 1.5, 0.268);
      g.add(pupil);
    });

    // Kenny special — scarf/hood covering face
    if (name.startsWith('Kenny')) {
      const scarf = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.22, 0.46),
        mat(0xdd7700)
      );
      scarf.position.set(0, 1.42, 0);
      g.add(scarf);
    }

    return g;
  }

  // ── Snowball mesh ─────────────────────────────────────────────────────────
  const _snowGeo    = new THREE.SphereGeometry(0.13, 7, 6);
  const _goldenGeo  = new THREE.SphereGeometry(0.22, 8, 7);  // bigger!
  const _snowMat    = new THREE.MeshLambertMaterial({ color: 0xf0f6ff });
  const _enSnowMat  = new THREE.MeshLambertMaterial({ color: 0xaaddff });
  const _goldenMat  = new THREE.MeshBasicMaterial({ color: 0xffdd00 }); // emissive look

  function makeBall(type) {
    if (type === 'golden') return new THREE.Mesh(_goldenGeo, _goldenMat);
    if (type === 'enemy')  return new THREE.Mesh(_snowGeo,   _enSnowMat);
    return new THREE.Mesh(_snowGeo, _snowMat);
  }

  // ── Game loop ─────────────────────────────────────────────────────────────
  async function gameLoop(ts) {
    animFrame = requestAnimationFrame(gameLoop);

    const dt = Math.min((ts - lastTime) / 1000, 0.05);
    lastTime = ts;

    if (gameState !== 'playing') {
      renderer.render(scene, camera);
      return;
    }

    // Build input for C#
    const fwd  = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const rgt  = new THREE.Vector3( Math.cos(yaw), 0, -Math.sin(yaw));
    const move = new THREE.Vector3();
    if (keys['KeyW'] || keys['ArrowUp'])    move.addScaledVector(fwd,  1);
    if (keys['KeyS'] || keys['ArrowDown'])  move.addScaledVector(fwd, -1);
    if (keys['KeyA'] || keys['ArrowLeft'])  move.addScaledVector(rgt, -1);
    if (keys['KeyD'] || keys['ArrowRight']) move.addScaledVector(rgt,  1);

    // Move camera locally (no C# round-trip needed for player movement)
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(5.5 * dt);
      const np = camera.position.clone().add(move);
      if (!isInBuilding(np.x, np.z)) {
        np.x = Math.max(-19, Math.min(19, np.x));
        np.z = Math.max(-19, Math.min(19, np.z));
        camera.position.copy(np);
      }
      // Head bob
      camera.position.y = 1.7 + Math.sin(ts * 0.009) * 0.038;
    } else {
      camera.position.y = 1.7;
    }

    // Apply yaw/pitch to camera
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;

    // Screen shake
    if (shakeAmount > 0) {
      camera.position.x += (Math.random() - 0.5) * shakeAmount * 0.04;
      camera.position.y += (Math.random() - 0.5) * shakeAmount * 0.04;
      shakeAmount -= dt * 5;
    }

    // ── Call C# game engine ──────────────────────────────────────────────
    shootCooldown  -= dt;
    goldenCooldown -= dt;

    const canShoot  = threw       && shootCooldown  <= 0;
    const canGolden = threwGolden && goldenCooldown <= 0;

    const input = {
      dt,
      px:  camera.position.x,
      pz:  camera.position.z,
      yaw,
      sb:  canShoot,
      gb:  canGolden,
      rl:  reloadReq,
      tdx: throwDir.x,
      tdy: throwDir.y,
      tdz: throwDir.z,
    };

    if (canShoot)  { shootCooldown  = 0.35; armThrowTimer = 0.35; playThrowWhoosh(); }
    if (canGolden) { goldenCooldown = 0.5;  armThrowTimer = 0.5;  playGoldenSparkle(); }
    threw = false; threwGolden = false; reloadReq = false;

    // ── Animate Kyle's arm ────────────────────────────────────────────────
    if (kyleArm) {
      if (armThrowTimer > 0) {
        armThrowTimer -= dt;
        // Swing arm forward (z goes negative = toward scene) then back
        const t = 1 - armThrowTimer / 0.35;
        const swing = Math.sin(t * Math.PI) * 0.14; // peak at midpoint
        kyleArm.position.z   = -0.42 - swing;
        kyleArm.rotation.x   =  0.25 - swing * 1.2;
      } else {
        // Idle bob — subtle breathing motion
        kyleArm.position.set(0.28, -0.26 + Math.sin(performance.now() * 0.002) * 0.005, -0.42);
        kyleArm.rotation.x = 0.25;
      }
    }

    let update;
    try {
      const json = await dotNetRef.invokeMethodAsync('Tick', JSON.stringify(input));
      update = JSON.parse(json);
    } catch {
      return; // component disposed
    }

    // ── Apply C# state to Three.js scene ─────────────────────────────────
    applyUpdate(update);

    renderer.render(scene, camera);
  }

  function applyUpdate(u) {
    if (!u) return;

    // Enemies
    const seenIds = new Set();
    u.en.forEach(e => {
      seenIds.add(e.id);
      let mesh = enemyMeshes[e.id];

      if (!mesh) {
        mesh = createCharacterMesh(e.name);
        scene.add(mesh);
        enemyMeshes[e.id] = mesh;
      }

      mesh.visible = e.alive;
      if (!e.alive) return;

      mesh.position.set(e.x, 0, e.z);
      mesh.rotation.y = e.rot;

      // Walk bob
      const walkAmt = performance.now() * 0.007;
      mesh.children.forEach((c, i) => {
        if (i < 2) c.position.y = (i === 0 ? 0.275 : 0.275) + Math.sin(walkAmt + i * Math.PI) * 0.05;
      });

      // Throw animation — lean forward
      if (e.throw) {
        mesh.rotation.x = 0.3;
      } else {
        mesh.rotation.x = 0;
      }

      // Stun flash (golden snowball hit) — pulse yellow
      const stunColor  = new THREE.Color(0xffdd00);
      const fleeColor  = new THREE.Color(0x330000);
      const clearColor = new THREE.Color(0x000000);
      mesh.children.forEach(c => {
        if (!c.material) return;
        if (e.stun) {
          c.material.emissive = stunColor;
          c.material.emissiveIntensity = 0.6 + Math.sin(performance.now() * 0.015) * 0.4;
        } else if (e.run) {
          c.material.emissive = fleeColor;
          c.material.emissiveIntensity = 0.3;
        } else {
          c.material.emissive = clearColor;
          c.material.emissiveIntensity = 0;
        }
      });
    });

    // Sync snowballs
    syncBalls(u.pb, playerBalls, 'white');
    syncBalls(u.eb, enemyBalls,  'enemy');
    syncBalls(u.yb, goldenBalls, 'golden');

    // HUD
    updateHUD(u);

    // Hit effects
    u.fx?.forEach(fx => {
      if (fx.dmg) {
        shakeAmount = 0.6;
        flashDamage();
        playPlayerHurt();
      } else if (fx.gold) {
        playGoldenBoom();
        spawnHitPop(fx.x, fx.y, fx.z, fx.who);
      } else {
        playSnowballSplat();
        spawnHitPop(fx.x, fx.y, fx.z, fx.who);
      }
    });

    // Wave banner
    if (u.wclr) { showBanner('❄️  WAVE ' + u.wave + ' CLEAR!  +300 BONUS  ❄️', '#4af'); playWaveFanfare(); }

    // Game over
    if (u.over) triggerGameOver(u.sc, u.wave);
  }

  function syncBalls(dtos, pool, type) {
    const seenIds = new Set(dtos.map(b => b.id));
    Object.keys(pool).forEach(id => {
      if (!seenIds.has(parseInt(id))) { scene.remove(pool[id]); delete pool[id]; }
    });
    dtos.forEach(b => {
      if (!pool[b.id]) {
        const mesh = makeBall(type);
        scene.add(mesh);
        pool[b.id] = mesh;
      }
      pool[b.id].position.set(b.x, b.y, b.z);
      // Golden balls spin for visual flair
      if (type === 'golden') pool[b.id].rotation.y += 0.15;
    });
  }

  // ── HUD ───────────────────────────────────────────────────────────────────
  function updateHUD(u) {
    // Score & wave
    document.getElementById('score-val').textContent = u.sc;
    document.getElementById('wave-val').textContent  = u.wave;

    // Health bar — max HP is 200 so scale to percentage of bar width
    const hp    = Math.max(0, u.hp);
    const hpPct = hp / 2;   // 200 max → 100% bar width
    document.getElementById('hp-bar').style.width = hpPct + '%';
    document.getElementById('hp-num').textContent  = Math.ceil(hp) + ' HP';
    document.getElementById('hp-bar').style.background =
      hpPct > 50 ? '#44cc44' : hpPct > 25 ? '#ffaa22' : '#cc2222';

    // Normal snowball icons
    const icons = document.getElementById('ammo-icons');
    let html = '';
    for (let i = 0; i < u.ammo; i++) html += '❄';
    icons.textContent = html || u.rlg ? '' : '(empty — press R!)';

    // Reload bar
    const reloadWrap = document.getElementById('reload-wrap');
    const reloadBar  = document.getElementById('reload-bar');
    if (u.rlg) {
      reloadWrap.style.display = 'block';
      reloadBar.style.width    = (u.rlp * 100) + '%';
    } else {
      reloadWrap.style.display = 'none';
    }

    // Golden snowball icons
    const gicons = document.getElementById('golden-icons');
    let ghtml = '';
    for (let i = 0; i < u.gc; i++) ghtml += '⭐';
    gicons.textContent = ghtml || '(none left)';
  }

  function flashDamage() {
    const el = document.getElementById('dmg-flash');
    el.style.background = 'rgba(220,20,20,0.35)';
    setTimeout(() => el.style.background = '', 140);
  }

  function showBanner(text, color = '#fff') {
    const el = document.getElementById('wave-banner');
    el.textContent = text;
    el.style.color   = color;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => el.style.opacity = '0', 2800);
  }

  function spawnHitPop(x, y, z, who) {
    // Project 3D → 2D to show a hit label
    const pos  = new THREE.Vector3(x, y + 0.5, z);
    const ndc  = pos.project(camera);
    const sx   = ( ndc.x * 0.5 + 0.5) * innerWidth;
    const sy   = (-ndc.y * 0.5 + 0.5) * innerHeight;

    // Only show if in front
    if (ndc.z > 1) return;

    const msgs = {
      // Cartman especially HATES Kyle — give him the most lines
      Cartman:  ['Oh my god, Kyle, you son of a bitch!', 'I HATE YOU, KYLE!',
                 'RESPECT MY AUTHORITY, Kyle!', "You're dead, Kyle!",
                 "Goddammit Kyle, I'll get you for this!", "I HATE YOU I HATE YOU I HATE YOU!"],
      Cartman2: ['Oh my god, Kyle, you son of a bitch!', 'I HATE YOU, KYLE!',
                 'RESPECT MY AUTHORITY, Kyle!', "You're dead, Kyle!"],
      Stan:     ["Dude, Kyle, why are you doing this?!", "Oh man, Kyle...",
                 "Kyle, we're supposed to be friends!", "Dude, seriously Kyle?",
                 "Kyle, that really hurt!"],
      Stan2:    ["Dude, Kyle, why?!", "Kyle, come on man!", "Seriously Kyle?!"],
      Kenny:    ['(muffled Kyle-related screaming)', '(muffled angry Kyle noises)',
                 '(muffled cursing at Kyle)', '(sounds like he said Kyle)'],
      Kenny2:   ['(very muffled Kyle rant)', '(muffled Kyle cursing)'],
      Butters:  ["Oh hamburgers, Kyle!", "Ow, my face, Kyle!",
                 "That's not very nice, Kyle!", "Gee whiz, Kyle!",
                 "I'm telling on you, Kyle!"],
      Butters2: ["Oh hamburgers, Kyle!", "That's not very nice, Kyle!"],
    };
    const baseName = who.replace(/\d+$/, '');
    const pool  = msgs[baseName] ?? ['Got ya!'];
    const label = pool[Math.floor(Math.random() * pool.length)];

    const div = document.createElement('div');
    div.className = 'hit-pop';
    div.textContent = `${who}: "${label}"`;
    div.style.cssText = `left:${sx}px;top:${sy}px;`;
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 2000);
  }

  // ── Building collision (mirrors C# building list) ─────────────────────────
  const BLDG_BOXES = [
    { minX:  7, maxX: 13, minZ:  4, maxZ: 11 },
    { minX:-13, maxX: -7, minZ:  4, maxZ: 10 },
    { minX:  7, maxX: 12, minZ:-11, maxZ: -4 },
    { minX:-13, maxX: -7, minZ:-10, maxZ: -4 },
    { minX: -3, maxX:  3, minZ: 13, maxZ: 19 },
    { minX: -7, maxX:  7, minZ:-19, maxZ:-12 },
  ];

  function isInBuilding(x, z) {
    const PR = 0.4;
    return BLDG_BOXES.some(b =>
      x + PR > b.minX && x - PR < b.maxX &&
      z + PR > b.minZ && z - PR < b.maxZ
    );
  }

  // ── Game flow ─────────────────────────────────────────────────────────────
  async function startGame() {
    await dotNetRef.invokeMethodAsync('StartGame');

    // Clear any existing scene objects
    Object.values(enemyMeshes).forEach(m => scene.remove(m));
    Object.keys(enemyMeshes).forEach(k => delete enemyMeshes[k]);
    Object.values(playerBalls).forEach(m => scene.remove(m));
    Object.keys(playerBalls).forEach(k => delete playerBalls[k]);
    Object.values(enemyBalls).forEach(m => scene.remove(m));
    Object.keys(enemyBalls).forEach(k => delete enemyBalls[k]);
    Object.values(goldenBalls).forEach(m => scene.remove(m));
    Object.keys(goldenBalls).forEach(k => delete goldenBalls[k]);

    camera.position.set(0, 1.7, 0);
    yaw = 0; pitch = 0;

    document.getElementById('start-screen').style.display   = 'none';
    document.getElementById('pause-screen').style.display   = 'none';
    document.getElementById('gameover-screen').style.display = 'none';
    document.getElementById('hud').style.display = 'block';

    gameState = 'playing';
    if (kyleArm) kyleArm.visible = true;
    startWindAmbience();
    showBanner("❄️  WAVE 1  —  GET 'EM, KYLE!  ❄️", '#4af');

    canvas().requestPointerLock();
  }

  function pauseGame() {
    gameState = 'paused';
    document.getElementById('pause-screen').style.display = 'flex';
    document.exitPointerLock();
  }

  function resumeGame() {
    gameState = 'playing';
    document.getElementById('pause-screen').style.display = 'none';
    canvas().requestPointerLock();
  }

  function triggerGameOver(score, wave) {
    gameState = 'gameover';
    stopWindAmbience();
    document.getElementById('hud').style.display          = 'none';
    document.getElementById('gameover-screen').style.display = 'flex';
    document.getElementById('go-score').textContent       = 'SCORE: ' + score;
    document.getElementById('go-wave').textContent        = 'Reached Wave ' + wave;
    document.exitPointerLock();
  }

  // ── Input wiring ──────────────────────────────────────────────────────────
  function wireInputs() {
    document.addEventListener('keydown', e => {
      keys[e.code] = true;
      if (e.code === 'Escape') {
        if (gameState === 'playing') pauseGame();
        else if (gameState === 'paused') resumeGame();
      }
      if (e.code === 'KeyR' && gameState === 'playing') { reloadReq = true; playReloadClick(); }
      if (e.code === 'KeyQ' && gameState === 'playing') {
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
        throwDir     = { x: dir.x, y: dir.y, z: dir.z };
        threwGolden  = true;
      }
    });
    document.addEventListener('keyup', e => { keys[e.code] = false; });

    document.addEventListener('mousemove', e => {
      if (gameState !== 'playing' || !document.pointerLockElement) return;
      yaw   -= e.movementX * 0.002;
      pitch -= e.movementY * 0.002;
      pitch  = Math.max(-1.1, Math.min(1.1, pitch));
    });

    document.addEventListener('mousedown', e => {
      if (e.button !== 0 || gameState !== 'playing') return;
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      throwDir = { x: dir.x, y: dir.y, z: dir.z };
      threw = true;
    });

    document.addEventListener('pointerlockchange', () => {
      pointerLocked = !!document.pointerLockElement;
      if (!pointerLocked && gameState === 'playing') pauseGame();
    });

    canvas().addEventListener('click', () => {
      if (gameState === 'playing') canvas().requestPointerLock();
    });

    // Start animation loop immediately (shows the town before game starts)
    animFrame = requestAnimationFrame(gameLoop);
  }

  function wireUI() {
    document.getElementById('start-btn').addEventListener('click',   startGame);
    document.getElementById('resume-btn').addEventListener('click',  resumeGame);
    document.getElementById('restart-btn').addEventListener('click', startGame);
  }

  function canvas() { return document.getElementById('game-canvas'); }

  return { init, destroy };
})();
