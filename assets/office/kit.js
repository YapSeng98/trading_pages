/* The AI Office's scene kit (robots, break spots and games, terraces and lift, robot life, hover hologram, static bake),
   ported from the live Agent Office/public modules by tools/port-aio.mjs for the Investment Office v4 mock. Do not edit by hand:
   change the port script and run it again. Sets window.AIO_KIT. Needs window.THREE and window.THREE_ADDONS (three.js r180). */
(function () {
'use strict';
const THREE = window.THREE, __k = {};
// ---- robot.js (Agent Office/public/robot.js, ported)
__k['robot.js'] = (() => {
// TRANSFORA AI Office: the robots. Each is a small rig with a body, a head, two arms and two legs.
// Nothing here moves a robot directly: callers set pose targets (robot.tgt) and the rig
// eases towards them every frame, so one movement always blends into the next.

const { RoundedBoxGeometry } = window.THREE_ADDONS;
const { mergeGeometries } = window.THREE_ADDONS;

const UP = new THREE.Vector3(0, 1, 0);
const L = (n) => Math.max(3, Math.round(n * (window.AIO_LOD || 1))), L1 = (n) => Math.max(1, Math.round(n * (window.AIO_LOD || 1)));
const HIP = 0.74;                        // hip height when standing
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// Hand positions are in the body's own space: x across, y up from the hip, z forward.
const HANDS = {
  rest: [V(-0.63, 0.2, 0.06), V(0.63, 0.2, 0.06)],
  type: [V(-0.44, 0.32, 0.62), V(0.44, 0.32, 0.62)],
};
const NUM = ['body', 'lean', 'sway', 'twist', 'legA', 'legB', 'yaw', 'pitch', 'roll', 'eye', 'talk'];
const blank = () => ({ a: HANDS.rest[0].clone(), b: HANDS.rest[1].clone(), body: 0, lean: 0, sway: 0, twist: 0, legA: 0, legB: 0, yaw: 0, pitch: 0, roll: 0, eye: 1, talk: 0 });

function limb(mesh, from, to) {
  const dir = to.clone().sub(from); const len = Math.max(0.05, dir.length());
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.scale.set(1, len / 1.15, 1);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
}

// Every robot is drawn with the same few instanced meshes: one draw call for all the heads, one
// for all the arms, and so on. A robot itself is a rig of empty nodes (hip, head, hands, legs);
// sync() copies where they are into the instances once a frame. Colours that differ from robot
// to robot (team colour, status bulb) are instance colours.
function robotKit({ scene, glow, contactShadow, idleHex }) {
  const C = { shell: 0xc9c6e2, body: 0x3a34d2, ceoBody: 0x29136e, panel: 0x5b55f2, joint: 0x221f48, visor: 0x06051a, gold: 0xd9a92c, white: 0xffffff };
  const coat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2, clearcoat: 0.78, clearcoatRoughness: 0.26 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.82 });
  const lit = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const G = {
    torso: new RoundedBoxGeometry(0.98, 0.95, 0.64, L1(5), 0.27),
    chestPanel: new RoundedBoxGeometry(0.58, 0.42, 0.06, L1(3), 0.09),
    waist: new THREE.TorusGeometry(0.37, 0.055, L(10), L(36)),
    neck: new THREE.CylinderGeometry(0.13, 0.15, 0.14, L(18)),
    head: new RoundedBoxGeometry(1.06, 0.84, 0.88, L1(6), 0.32),
    visor: new RoundedBoxGeometry(0.88, 0.54, 0.08, L1(5), 0.16),
    eye: new THREE.CircleGeometry(0.088, L(24)).scale(1, 1.25, 1),
    mouth: new RoundedBoxGeometry(0.16, 0.025, 0.01, L1(1), 0.01),
    ear: new THREE.CylinderGeometry(0.13, 0.13, 0.13, L(24)),
    earRing: new THREE.TorusGeometry(0.1, 0.02, L(8), L(24)),
    shoulder: new THREE.SphereGeometry(0.155, L(20), L(14)),
    arm: new THREE.CapsuleGeometry(0.075, 1, L(6), L(12)),
    hand: new THREE.SphereGeometry(0.135, L(20), L(14)),
    bulb: new THREE.SphereGeometry(0.075, L(16), L(12)),
    stalk: new THREE.CylinderGeometry(0.022, 0.022, 0.3, L(8)),
    chest: new THREE.CircleGeometry(0.075, L(24)),
    badge: new RoundedBoxGeometry(0.13, 0.13, 0.03, L1(2), 0.03),
    tie: new THREE.ConeGeometry(0.08, 0.3, 4),
    crown: new THREE.TorusGeometry(0.3, 0.035, L(8), L(40)),
    leg: new THREE.CapsuleGeometry(0.105, 0.4, L(6), L(12)),
    foot: new RoundedBoxGeometry(0.25, 0.14, 0.4, L1(3), 0.06),
  };
  // One piece of a part: a shape, painted and put in place. join() makes a part of its pieces.
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e3 = new THREE.Euler(), p3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const at = (geo, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.applyMatrix4(m4.compose(p3.set(x, y, z), q4.setFromEuler(e3.set(rx, ry, rz)), one));
  };
  const join = (...parts) => mergeGeometries(parts);
  const all = [];
  const inst = (geo, mat, cap, cast = false) => {
    const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = cast;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); all.push(m); return m;
  };
  const N = 48, H = Math.PI / 2;
  const shoulders = [at(G.shoulder, C.shell, -0.58, 0.76, 0.02), at(G.shoulder, C.shell, 0.58, 0.76, 0.02)];
  const hipMetal = [at(G.waist, C.joint, 0, 0.02, 0, H), at(G.neck, C.joint, 0, 0.98, 0)];
  const headMetal = [at(G.ear, C.joint, -0.56, 0, 0, 0, 0, H), at(G.ear, C.joint, 0.56, 0, 0, 0, 0, H), at(G.stalk, C.joint, 0, 0.57, 0)];
  const shadowGeo = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-H), shadowMat = contactShadow(1.9, 1.9, 0.5).material;
  const P = {
    hipCoat: [inst(join(at(G.torso, C.body, 0, 0.46, 0), at(G.chestPanel, C.panel, 0, 0.5, 0.31), ...shoulders), coat, N, true), inst(join(at(G.torso, C.ceoBody, 0, 0.46, 0), ...shoulders), coat, 8, true)],
    hipMetal: [inst(join(...hipMetal), metal, N), inst(join(...hipMetal, at(G.chestPanel, C.gold, 0, 0.5, 0.31), at(G.tie, C.gold, 0, 0.78, 0.33, Math.PI)), metal, 8)],
    headCoat: inst(join(at(G.head, C.shell), at(G.visor, C.visor, 0, 0, 0.42)), coat, N, true),
    headMetal: [inst(join(...headMetal), metal, N), inst(join(...headMetal, at(G.crown, C.gold, 0, 0.44, 0, H)), metal, 8)],
    chest: inst(at(G.chest, C.white, -0.1, 0.5, 0.345), lit, N), badge: inst(at(G.badge, C.white, 0.13, 0.5, 0.345), lit, N),
    ears: inst(join(at(G.earRing, C.white, -0.627, 0, 0, 0, H), at(G.earRing, C.white, 0.627, 0, 0, 0, H)), lit, N),
    eyes: inst(join(at(G.eye, C.white, -0.18), at(G.eye, C.white, 0.18)), lit, N), mouth: inst(at(G.mouth, C.white), lit, N), bulb: inst(at(G.bulb, C.white), lit, N),
    arm: inst(at(G.arm, C.white), coat, N * 2), hand: inst(at(G.hand, C.shell), coat, N * 2),
    leg: inst(at(G.leg, C.joint, 0, -0.3, 0), metal, N * 2), foot: inst(at(G.foot, C.shell, 0, -0.655, 0.07), coat, N * 2),
    shadow: inst(shadowGeo, shadowMat, N),
  };
  P.shadow.renderOrder = -1;
  const robots = [], ZERO = new THREE.Matrix4().makeScale(0, 0, 0), col = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
  const hit = new THREE.BoxGeometry(1.5, 2.9, 1.15), hitMat = new THREE.MeshBasicMaterial();

  // Copy every robot's rig into the instances. Call once a frame, after the rigs have moved.
  function sync() {
    for (const r of robots) {
      const on = r.g.visible; if (on) r.g.updateMatrixWorld(true);
      for (const [mesh, i, node, colour] of r.parts) { mesh.setMatrixAt(i, on && node.visible ? node.matrixWorld : ZERO); if (colour) mesh.setColorAt(i, colour); }
    }
    for (const m of all) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  function makeRobot(hex, ceo = false) {
    const g = new THREE.Group(), hip = new THREE.Group();
    hip.position.y = HIP; g.add(hip);
    const node = (x, y, z, to = hip) => { const o = new THREE.Object3D(); o.position.set(x, y, z); to.add(o); return o; };
    const head = node(0, 1.36, 0), eyes = node(0, 0.04, 0.465, head), mouth = node(0, -0.14, 0.466, head), bulb = node(0, 0.76, 0, head);
    const shoulders = [-0.58, 0.58].map((x) => ({ position: new THREE.Vector3(x, 0.76, 0.02) }));
    const hands = HANDS.rest.map((p) => node(p.x, p.y, p.z)), arms = [0, 1].map(() => node(0, 0, 0));
    const legs = [-0.21, 0.21].map((x) => node(x, HIP, 0, g));
    const shadow = node(0, 0.02, 0, g);
    const proxy = new THREE.Mesh(hit, hitMat); proxy.position.y = 1.45; proxy.visible = false; g.add(proxy);   // what the pointer hits
    if (ceo) g.scale.setScalar(1.22);
    // Colours other code may change: the eyes (and mouth) and the status bulb.
    const eyeMat = { color: col(hex, 2.1) }, bulbMat = { color: col(idleHex, 1.8) }, chestMat = { color: col(ceo ? 0xfbbf24 : 0xe9e5ff, 1.5) };
    const v = ceo ? 1 : 0, parts = [];
    const use = (mesh, n, colour, fixed) => { const i = mesh.count++; if (fixed) mesh.setColorAt(i, fixed); parts.push([mesh, i, n, colour]); };
    use(P.hipCoat[v], hip); use(P.hipMetal[v], hip); use(P.chest, hip, chestMat.color); use(P.badge, hip, null, col(hex, 1.6));
    use(P.headCoat, head); use(P.headMetal[v], head); use(P.ears, head, null, col(hex, 1.1));
    use(P.eyes, eyes, eyeMat.color); use(P.mouth, mouth, eyeMat.color); use(P.bulb, bulb, bulbMat.color);
    for (const a of arms) use(P.arm, a, null, new THREE.Color(ceo ? C.ceoBody : C.body));
    for (const h of hands) use(P.hand, h);
    for (const l of legs) { use(P.leg, l); use(P.foot, l); }
    use(P.shadow, shadow);

    const pose = blank(), tgt = blank(), off = blank();
    const ha = new THREE.Vector3(), hb = new THREE.Vector3();
    const robot = {
      g, hip, head, eyes, eyeMat, mouth, hands, arms, shoulders, legs, bulb, bulbMat, chestMat, shadow, parts, pose, tgt, off,
      k: 12, blinkAt: Math.random() * 4,
      // Fast movements (typing, walking, dribbling) go in `off`: added on top, never eased.
      clearOff() { off.a.set(0, 0, 0); off.b.set(0, 0, 0); for (const key of NUM) off[key] = 0; },
      // Ease every part towards its target. dt in seconds; t is the clock, for blinking.
      tick(dt, t) {
        const e = 1 - Math.exp(-dt * this.k);
        pose.a.lerp(tgt.a, e); pose.b.lerp(tgt.b, e);
        for (const key of NUM) pose[key] += (tgt[key] - pose[key]) * e;
        const body = pose.body + off.body;
        hip.position.y = HIP + body; hip.rotation.set(pose.lean + off.lean, pose.twist + off.twist, pose.sway + off.sway);
        legs[0].position.y = legs[1].position.y = HIP + Math.min(0, body);   // hips sink when sitting or crouching
        legs[0].rotation.x = pose.legA + off.legA; legs[1].rotation.x = pose.legB + off.legB;
        head.rotation.set(pose.pitch + off.pitch, pose.yaw + off.yaw, pose.roll + off.roll);
        ha.copy(pose.a).add(off.a); hb.copy(pose.b).add(off.b);
        hands[0].position.copy(ha); hands[1].position.copy(hb);
        limb(arms[0], shoulders[0].position, ha); limb(arms[1], shoulders[1].position, hb);
        const blink = ((t + this.blinkAt) % 4.2) < 0.13 ? 0.12 : 1;
        eyes.scale.y = Math.min(blink, pose.eye);
        const talk = Math.max(0, pose.talk + off.talk);
        mouth.scale.set(1 + talk * 0.5 * Math.abs(Math.sin(t * 13)), 1 + talk * 5 * Math.abs(Math.sin(t * 9)), 1);
      },
      // Back to standing straight with arms down. Callers then change what they need.
      rest() {
        tgt.a.copy(HANDS.rest[0]); tgt.b.copy(HANDS.rest[1]);
        for (const key of NUM) tgt[key] = key === 'eye' ? 1 : 0;
      },
      snap() { pose.a.copy(tgt.a); pose.b.copy(tgt.b); for (const key of NUM) pose[key] = tgt[key]; this.tick(0, 0); },
    };
    robot.tick(0, 0);
    robots.push(robot);
    return robot;
  }
  return { makeRobot, sync };
}

return { HIP, HANDS, robotKit };
})();
// ---- lounge.js (Agent Office/public/lounge.js, ported)
__k['lounge.js'] = (() => {
// TRANSFORA AI Office: where free robots take a break. The lounge (basketball, ping-pong,
// coffee, sofa, stretching), the Health department's smoothie bar and the window walk.
// Each "spot" is a place one robot can stand or sit, with the route in from a walkway.

const { RoundedBoxGeometry } = window.THREE_ADDONS;

const ACTS = {
  hoops: { icon: '🏀', text: 'Shooting hoops', w: 3, min: 40, max: 95 },
  pingpong: { icon: '🏓', text: 'Playing ping-pong', w: 3, min: 40, max: 90 },
  coffee: { icon: '☕', text: 'Getting a coffee', w: 2.4, min: 25, max: 60 },
  sofa: { icon: '🛋️', text: 'Relaxing on the sofa', w: 2, min: 30, max: 80 },
  stretch: { icon: '🧘', text: 'Stretching', w: 1.2, min: 20, max: 45 },
  window: { icon: '🌃', text: 'Looking out at the city', w: 1.3, min: 20, max: 50 },
  pool: { icon: '🎱', text: 'Playing pool', w: 2.6, min: 35, max: 80 },
  arcade: { icon: '🕹️', text: 'On the arcade machine', w: 2.2, min: 25, max: 60 },
  juice: { icon: '🥤', text: 'Having a smoothie', w: 1.6, min: 25, max: 55 },
  // the CEO's own, in its office (ceo-office.js)
  seat: { icon: '🪑', text: 'Taking a break on the bench', w: 1.6, min: 30, max: 80 },
  meet: { icon: '📋', text: 'Reading plans at the meeting table', w: 1.5, min: 25, max: 60 },
  run: { icon: '👟', text: 'Running on the treadmill', w: 2, min: 30, max: 70 },
  curl: { icon: '💪', text: 'Lifting dumbbells', w: 2, min: 25, max: 55 },
  punch: { icon: '🥊', text: 'Boxing with the punching bag', w: 2, min: 25, max: 55 },
};
const RIM_H = 3.3;          // rim height above the lounge floor
const PLAT = 0.42;          // the usual platform height; every builder takes its own base

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o });
function box(w, h, d, m, x, y, z, parent, r = 0.04) {
  const b = new THREE.Mesh(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; parent.add(b); return b;
}
function cyl(rt, rb, h, m, x, y, z, parent, seg = 18) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  c.position.set(x, y, z); c.castShadow = true; parent.add(c); return c;
}
function label(text, css, w, h) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  g.fillStyle = '#0d0a25'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = css; g.lineWidth = 8; g.strokeRect(6, 6, c.width - 12, c.height - 12);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, g, t, draw(lines) {
    g.fillStyle = '#0d0a25'; g.fillRect(12, 12, c.width - 24, c.height - 24);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach(([txt, size, color], i) => { g.font = `800 ${size}px Inter, -apple-system, sans-serif`; g.fillStyle = color; g.fillText(txt, c.width / 2, c.height * (i + 1) / (lines.length + 1)); });
    t.needsUpdate = true;
  } };
}
function courtTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  for (let i = 0; i < 32; i++) { g.fillStyle = ['#b9763f', '#c4834a', '#b06d38'][i % 3]; g.fillRect(0, i * 32, 1024, 32); }
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 32; i++) g.fillRect(((i * 397) % 900), i * 32, 3, 32);
  const px = (x) => (x - 1.4) / 10.2 * 1024, pz = (z) => (z + 8.4) / 9.8 * 1024;
  g.fillStyle = 'rgba(251,146,60,0.45)'; g.fillRect(px(5.3), pz(-8.4), px(7.7) - px(5.3), pz(-3.8) - pz(-8.4));
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 9;
  g.strokeRect(6, 6, 1012, 1012);
  g.strokeRect(px(5.3), pz(-8.4), px(7.7) - px(5.3), pz(-3.8) - pz(-8.4));
  g.beginPath(); g.arc(px(6.5), pz(-3.8), 1.2 / 10.2 * 1024, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(px(6.5), pz(-7.45), 4.6 / 10.2 * 1024, 0.12, Math.PI - 0.12); g.stroke();
  g.font = '900 120px Inter, -apple-system, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillText('INVEST', 512, 960);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// The lounge sits on L1: open at the front (+z), entered from the promenade. Z gives its
// centre, its floor height (y) and the walkway node robots come in from (entrance).
function buildLounge({ scene, glow, contactShadow }, Z) {
  const BASE = Z.y ?? PLAT;
  const root = new THREE.Group(); root.position.set(Z.cx, BASE, Z.cz); scene.add(root);
  const W = (x, y, z) => new THREE.Vector3(Z.cx + x, BASE + y, Z.cz + z);
  const steel = mat(0x30343c, { roughness: 0.28, metalness: 0.85 }), white = mat(0xeeeae2, { roughness: 0.35 });
  // basketball half-court
  const court = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 9.8), new THREE.MeshStandardMaterial({ map: courtTexture(), roughness: 0.42, metalness: 0.05 }));
  court.rotation.x = -Math.PI / 2; court.position.set(6.5, 0.009, -3.5); court.receiveShadow = true; root.add(court);
  cyl(0.09, 0.11, RIM_H + 0.7, steel, 6.5, (RIM_H + 0.7) / 2, -8.35, root);
  box(0.12, 0.12, 0.6, steel, 6.5, RIM_H + 0.45, -8.05, root, 0);
  const board = box(1.9, 1.15, 0.06, new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, roughness: 0.05 }), 6.5, RIM_H + 0.5, -7.78, root, 0.02);
  board.castShadow = false;
  const sq = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.46), glow(0xfb923c, 1.6)); sq.position.set(6.5, RIM_H + 0.3, -7.745); root.add(sq);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.025, 8, 28), glow(0xfb923c, 2)); rim.rotation.x = Math.PI / 2; rim.position.set(6.5, RIM_H, -7.45); root.add(rim);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.17, 0.45, 14, 3, true), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 }));
  net.position.set(6.5, RIM_H - 0.23, -7.45); root.add(net);
  const score = label('', '#fb923c', 2.2, 0.8);
  const sb = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: score.t, toneMapped: false }));
  sb.position.set(6.5, RIM_H + 1.55, -7.76); root.add(sb);
  score.draw([['OFFICE HOOPS', 44, '#fdba74'], ['0', 92, '#ffffff']]);
  // sofa for spectators, facing the hoop
  const fabric = mat(0x3b4a6b, { roughness: 0.92 }), cushion = mat(0x52648f, { roughness: 0.95 });
  box(6.4, 0.42, 1.2, fabric, 6.5, 0.21, 5.25, root, 0.1);
  box(6.4, 0.9, 0.36, fabric, 6.5, 0.72, 5.95, root, 0.1);
  for (const x of [3.15, 9.85]) box(0.32, 0.66, 1.4, fabric, x, 0.33, 5.3, root, 0.1);
  for (const x of [4.45, 6.5, 8.55]) box(1.95, 0.12, 1.0, cushion, x, 0.47, 5.15, root, 0.05);
  const under = contactShadow(7.2, 2.4, 0.5); under.position.set(6.5, 0.012, 5.4); root.add(under);
  // coffee bar along the back
  box(6.6, 1.06, 1.0, mat(0x24272e, { roughness: 0.4, metalness: 0.5 }), -7.5, 0.53, -7.85, root, 0.05);
  box(6.8, 0.08, 1.1, white, -7.5, 1.1, -7.85, root, 0.03);
  for (const x of [-9.6, -5.4]) {
    box(0.7, 0.75, 0.55, mat(0x1b1d22, { roughness: 0.3, metalness: 0.8 }), x, 1.52, -8.0, root, 0.08);
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.1), glow(0x34d399, 1.6)); lamp.position.set(x, 1.7, -7.72); root.add(lamp);
  }
  for (let i = 0; i < 5; i++) cyl(0.07, 0.06, 0.16, white, -8.4 + i * 0.4, 1.22, -7.65, root, 12);
  const menu = label('', '#fb923c', 2.4, 0.9); menu.draw([['BAR · COFFEE', 52, '#fdba74'], ['mocktails, tea and coffee', 30, '#d6d3f0']]);
  const mb = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshBasicMaterial({ map: menu.t, toneMapped: false })); mb.position.set(-7.5, 2.75, -8.28); root.add(mb);
  const steam = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, transparent: true, opacity: 0.35, depthWrite: false }));
  const sp = new Float32Array(24 * 3); for (let i = 0; i < 24; i++) { sp[i * 3] = (i % 2 ? -5.4 : -9.6) + (Math.random() - 0.5) * 0.2; sp[i * 3 + 1] = 1.9 + Math.random() * 0.9; sp[i * 3 + 2] = -7.9; }
  steam.geometry.setAttribute('position', new THREE.BufferAttribute(sp, 3)); root.add(steam);
  // ping-pong table
  const blue = mat(0x1e4fae, { roughness: 0.45 });
  box(3.0, 0.07, 1.6, blue, -7.0, 0.8, 1.6, root, 0.01);
  const line = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const [w, d, x, z] of [[3.0, 0.03, -7.0, 0.82], [3.0, 0.03, -7.0, 2.38], [0.03, 1.6, -8.48, 1.6], [0.03, 1.6, -5.52, 1.6], [3.0, 0.015, -7.0, 1.6]]) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d), line); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.837, z); root.add(l);
  }
  box(0.03, 0.17, 1.78, new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.75 }), -7.0, 0.92, 1.6, root, 0);
  for (const [x, z] of [[-8.3, 1.0], [-8.3, 2.2], [-5.7, 1.0], [-5.7, 2.2]]) cyl(0.05, 0.05, 0.78, steel, x, 0.39, z, root, 8);
  const pshadow = contactShadow(3.8, 2.4, 0.45); pshadow.position.set(-7.0, 0.012, 1.6); root.add(pshadow);
  // stretching mats
  for (const [x, c] of [[-4.6, 0x7c3aed], [-8.6, 0x0d9488]]) {
    const m = new THREE.Mesh(new RoundedBoxGeometry(1.4, 0.04, 2.3, 2, 0.02), mat(c, { roughness: 0.9 })); m.position.set(x, 0.03, 6.3); m.receiveShadow = true; root.add(m);
  }

  // Spots. Each route starts at the entrance on the promenade (local x 0), then follows `via`.
  const spots = [];
  const spot = (kind, x, z, heading, via) => spots.push({ kind, x: Z.cx + x, y: BASE, z: Z.cz + z, heading, entrance: Z.entrance, via: [[0, 8.0], ...via].map(([vx, vz]) => ({ x: Z.cx + vx, z: Z.cz + vz })), bot: null });
  spot('hoops', 4.4, -3.4, Math.PI, [[0, -3.4]]);
  spot('hoops', 6.5, -2.0, Math.PI, [[0, -2.0]]);
  spot('hoops', 8.6, -3.4, Math.PI, [[0, -1.0], [8.6, -1.0]]);
  for (const x of [4.45, 6.5, 8.55]) spot('sofa', x, 5.0, Math.PI, [[0, 4.0], [x, 4.0]]);
  for (const x of [-9.4, -7.5, -5.6]) spot('coffee', x, -6.65, Math.PI, [[0, -5.6], [x, -5.6]]);
  spot('pingpong', -9.5, 1.6, Math.PI / 2, [[0, 3.8], [-9.5, 3.8]]);
  spot('pingpong', -4.5, 1.6, -Math.PI / 2, [[0, 1.6]]);
  for (const x of [-4.6, -8.6]) spot('stretch', x, 6.3, 0, [[0, 7.6], [x, 7.6]]);
  spots.forEach((s, i) => { s.group = s.kind; s.i = spots.filter((o) => o.kind === s.kind).indexOf(s); });

  let made = 0;
  return {
    spots,
    rim: W(6.5, RIM_H, -7.45), ballRest: W(10.9, 0.17, -7.9), court: { x0: Z.cx + 2, x1: Z.cx + 11, z0: Z.cz - 6.5, z1: Z.cz - 0.5, y: BASE },
    table: { c: W(-7.0, 0.84, 1.6), half: 1.5 },
    scored() { made++; score.draw([['OFFICE HOOPS', 44, '#fdba74'], [String(made), 92, '#ffffff']]); },
    update(dt) {
      const a = steam.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        let y = a.getY(i) + dt * (0.35 + (i % 4) * 0.08);
        if (y > 2.9) y = 1.9;
        a.setY(i, y);
      }
      a.needsUpdate = true;
    },
  };
}

// The Health department's smoothie bar, in a free desk slot. y is the platform's height and
// entrance the walkway node in front of it.
function buildJuiceBar({ scene, glow, contactShadow }, x, z, y = PLAT, entrance) {
  const root = new THREE.Group(); root.position.set(x, y, z); scene.add(root);
  box(2.8, 1.04, 0.95, mat(0xf7f5ef, { roughness: 0.4 }), 0, 0.52, 0, root, 0.06);
  const lime = glow(0xa3e635, 1.5);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 0.02), lime); strip.position.set(0, 0.85, 0.49); root.add(strip);
  const bowl = cyl(0.42, 0.25, 0.2, mat(0xffffff, { roughness: 0.3 }), -0.7, 1.15, 0, root, 20); bowl.castShadow = false;
  const fruit = [0xef4444, 0xf59e0b, 0x84cc16, 0xfb923c, 0xfacc15, 0x22c55e];
  fruit.forEach((c, i) => { const f = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), mat(c, { roughness: 0.45 })); f.position.set(-0.7 + Math.cos(i) * 0.2, 1.3 + (i % 2) * 0.06, Math.sin(i) * 0.2); root.add(f); });
  for (let i = 0; i < 3; i++) cyl(0.09, 0.09, 0.38, mat([0x84cc16, 0xfb923c, 0xf472b6][i], { roughness: 0.25, transparent: true, opacity: 0.85 }), 0.4 + i * 0.3, 1.23, -0.15, root, 12);
  const menu = label('', '#a3e635', 2.4, 0.8); menu.draw([['SMOOTHIE BAR', 52, '#d9f99d'], ['fresh · healthy · free', 30, '#d6d3f0']]);
  const mb = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.8), new THREE.MeshBasicMaterial({ map: menu.t, toneMapped: false })); mb.position.set(0, 2.25, -0.45); root.add(mb);
  const under = contactShadow(3.6, 1.9, 0.45); under.position.y = 0.012; root.add(under);
  const spots = [-0.7, 0.7].map((dx, i) => ({ kind: 'juice', group: 'juice', i, x: x + dx, y, z: z + 1.25, heading: Math.PI,
    entrance, via: [{ x, z: z + 2.7 }, { x: x + dx, z: z + 2.7 }], bot: null }));
  return { spots };
}

// Window spots: places to stand and look out at the city. Each of `list` gives x, z, the
// floor height y, the heading towards the glass and the walkway node (entrance).
function windowSpots(list) {
  return list.map((w, i) => ({ kind: 'window', group: 'window', i, x: w.x, y: w.y ?? 0, z: w.z, heading: w.heading, entrance: w.entrance, via: w.via || [], bot: null }));
}

return { ACTS, RIM_H, PLAT, buildLounge, buildJuiceBar, windowSpots };
})();
// ---- acts.js (Agent Office/public/acts.js, ported)
__k['acts.js'] = (() => {
// TRANSFORA AI Office: what a robot does at each break spot, and the two shared games.
// pose() runs every frame for a robot that has arrived at its spot: it sets pose targets
// (eased) and offsets (instant). The games move their ball after every robot has moved.


const V = (x, y, z) => new THREE.Vector3(x, y, z);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
// The head turn (relative to the body) that looks at a world point, kept within a natural range.
function lookYaw(bot, x, z) {
  let d = Math.atan2(x - bot.pos.x, z - bot.pos.z) - bot.heading;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.max(-1.1, Math.min(1.1, d));
}
// A ball flight: from a point to a point (or a moving target), over `dur` seconds, with a lob.
function flight(from, to, dur, arc, then) { return { from: from.clone(), to, dur, arc, t: 0, then }; }
function stepFlight(f, ball, dt) {
  f.t += dt; const s = Math.min(1, f.t / f.dur);
  const end = typeof f.to === 'function' ? f.to(tmp2) : f.to;
  ball.position.copy(f.from).lerp(end, s); ball.position.y += 4 * f.arc * s * (1 - s);
  return s >= 1;
}

function createActs({ scene, lounge, office, find }) {
  let bagKick = 0, bagAng = 0, bagVel = 0;                    // the CEO's punching bag swings when hit
  const props = {
    ball: new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), new THREE.MeshStandardMaterial({ color: 0xe8702a, roughness: 0.62 })),
    pong: new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })),
    paddleGeo: new THREE.CylinderGeometry(0.17, 0.17, 0.035, 18), paddleMat: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 }),
    cupGeo: new THREE.CylinderGeometry(0.075, 0.06, 0.17, 12),
    bellGeo: new THREE.CapsuleGeometry(0.075, 0.26, 4, 10), bellMat: new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.4, metalness: 0.7 }),
    cupMat: { coffee: new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.4 }), juice: new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.3 }) },
  };
  props.ball.castShadow = true; props.ball.position.copy(lounge.ballRest); scene.add(props.ball);
  props.pong.position.copy(lounge.table.c); scene.add(props.pong);
  props.ball.userData.live = props.pong.userData.live = true;       // they move: keep them out of the static merge (bake.js)

  // ---------------------------------------------------------------- basketball
  const hoops = { holder: null, state: 'rest', f: null, timer: 0, shooter: null, cheerUntil: 0, next: 0 };
  const hoopers = () => find('hoops');
  function handOf(bot, out) { return bot.robot.hands[1].getWorldPosition(out); }
  function passTo(bot) {
    hoops.state = 'pass';
    hoops.f = flight(props.ball.position, (o) => handOf(bot, o), 0.9, 0.9, () => { hoops.holder = bot; hoops.state = 'dribble'; hoops.timer = rand(1.2, 2.8); });
  }
  function nextAfter(bot) {
    const list = hoopers(); if (!list.length) return null;
    const i = list.indexOf(bot); return list[(i + 1) % list.length];
  }
  function afterShot(shooter, made) {
    const rim = lounge.rim, floor = lounge.court.y + 0.17;
    const land = V(rand(lounge.court.x0 + 2, lounge.court.x1 - 2), floor, rim.z + rand(1.0, 2.6));
    if (made) {
      lounge.scored(); hoops.cheerUntil = performance.now() / 1000 + 1.4;
      hoops.f = flight(rim, V(rim.x, rim.y - 0.8, rim.z), 0.32, 0, () => {
        hoops.f = flight(props.ball.position, V(rim.x, floor, rim.z + 0.5), 0.3, 0, () => {
          hoops.f = flight(props.ball.position, land, 0.55, 0.7, () => { const n = nextAfter(shooter); if (n) passTo(n); else rest(); });
        });
      });
    } else {
      hoops.f = flight(props.ball.position, land, 0.8, 1.1, () => { const n = nextAfter(shooter); if (n) passTo(n); else rest(); });
    }
  }
  function rest() { hoops.state = 'rolling'; hoops.holder = null; hoops.f = flight(props.ball.position, lounge.ballRest, 1.2, 0.3, () => { hoops.state = 'rest'; hoops.f = null; }); }
  function hoopsUpdate(dt, t) {
    const list = hoopers();
    if (hoops.holder && !list.includes(hoops.holder)) { hoops.holder = null; if (list.length) passTo(list[0]); else rest(); }
    if (hoops.state === 'rest' && list.length) passTo(list[0]);
    if (hoops.f && stepFlight(hoops.f, props.ball, dt)) { const f = hoops.f; hoops.f = null; f.then?.(); }
    const h = hoops.holder;
    if (!h) return;
    if (hoops.state === 'dribble') {
      handOf(h, tmp); const fy = h.pos.y + 0.17;
      props.ball.position.set(tmp.x, fy + Math.abs(Math.sin(t * 7.5)) * Math.max(0, tmp.y - 0.12 - fy), tmp.z);
      if ((hoops.timer -= dt) <= 0) { hoops.state = 'shoot'; hoops.timer = 0; }
    } else if (hoops.state === 'shoot') {
      hoops.timer += dt; handOf(h, tmp); props.ball.position.copy(tmp).add(V(-0.12, 0.12, 0));
      if (hoops.timer > 0.78) {
        const made = Math.random() < 0.58, rim = lounge.rim;
        const target = made ? rim.clone() : rim.clone().add(V(rand(-0.4, 0.4), 0.15, rand(-0.1, 0.35)));
        hoops.holder = null; hoops.state = 'flight'; hoops.shooter = h;
        hoops.f = flight(props.ball.position, target, 1.0, 1.25, () => afterShot(h, made));
      }
    }
  }
  function hoopsPose(bot, t) {
    const r = bot.robot, T = r.tgt, O = r.off;
    T.yaw = 0; T.pitch = -0.1;
    if (hoops.holder === bot && hoops.state === 'dribble') {
      T.b.set(0.42, 0.3, 0.5); T.a.set(-0.5, 0.25, 0.25); O.b.y = -Math.abs(Math.cos(t * 7.5)) * 0.12; T.lean = 0.12; T.pitch = 0.1;
    } else if (hoops.holder === bot && hoops.state === 'shoot') {
      const s = hoops.timer;
      if (s < 0.3) { T.body = -0.16; T.a.set(-0.16, 0.75, 0.38); T.b.set(0.16, 0.75, 0.38); }
      else { T.body = 0; T.a.set(-0.14, 1.75, 0.25); T.b.set(0.14, 1.75, 0.25); bot.jump = Math.sin(Math.min(1, (s - 0.3) / 0.6) * Math.PI) * 0.38; T.pitch = -0.35; }
    } else {
      O.yaw = lookYaw(bot, props.ball.position.x, props.ball.position.z) * 0.8; T.pitch = props.ball.position.y > 2.6 ? -0.35 : -0.08;
      if (performance.now() / 1000 < hoops.cheerUntil) {
        if (hoops.shooter === bot) { T.a.set(-0.4, 1.7, 0.2); T.b.set(0.4, 1.7, 0.2); }
        else { const c = Math.abs(Math.sin(t * 14)) * 0.12; T.a.set(-0.12 - c, 0.75, 0.45); T.b.set(0.12 + c, 0.75, 0.45); }
      } else { T.a.set(-0.55, 0.3, 0.25); T.b.set(0.55, 0.3, 0.25); }
    }
  }

  // ---------------------------------------------------------------- ping-pong
  const ping = { f: null, hitter: null, swing: new Map() };
  const pingers = () => find('pingpong');
  function paddleOf(bot, out) { return (bot.paddle || bot.robot.hands[1]).getWorldPosition(out); }
  function rally(from, to) {
    const c = lounge.table.c, side = Math.sign(to.pos.x - c.x) || 1;
    const bounce = V(c.x + side * lounge.table.half * 0.5, c.y + 0.06, c.z + rand(-0.4, 0.4));
    ping.hitter = from; ping.swing.set(from, performance.now() / 1000);
    ping.f = flight(props.pong.position, bounce, 0.36, 0.32, () => {
      ping.f = flight(props.pong.position, (o) => paddleOf(to, o), 0.3, 0.22, () => { ping.f = null; rally(to, from); });
    });
  }
  function pingUpdate(dt, t) {
    const list = pingers();
    if (list.length === 2) {
      if (!ping.f || !list.includes(ping.hitter)) { if (!ping.f) rally(list[0], list[1]); }
      if (ping.f && stepFlight(ping.f, props.pong, dt)) { const f = ping.f; ping.f = null; f.then?.(); }
    } else {
      ping.f = null; ping.hitter = null;
      if (list.length === 1) { paddleOf(list[0], tmp); props.pong.position.set(tmp.x, tmp.y + 0.1 + Math.abs(Math.sin(t * 4.2)) * 0.45, tmp.z); }
      else props.pong.position.copy(lounge.table.c);
    }
  }
  function pingPose(bot, t) {
    const r = bot.robot, T = r.tgt, O = r.off;
    T.lean = 0.12; T.body = -0.06; T.pitch = 0.05; T.a.set(-0.45, 0.35, 0.3); T.b.set(0.3, 0.5, 0.5);
    const hit = ping.swing.get(bot) || 0, s = performance.now() / 1000 - hit;
    if (s < 0.25) O.b.z = Math.sin(s / 0.25 * Math.PI) * 0.3;
    O.yaw = lookYaw(bot, props.pong.position.x, props.pong.position.z) * 0.6;
    if (pingers().length === 1) { T.b.set(0.25, 0.45, 0.55); T.pitch = -0.25; O.yaw = 0; }
  }

  // ---------------------------------------------------------------- the others
  // A neighbour at the same counter or sofa: turn to them and take turns talking.
  function chat(bot, t) {
    const near = find(bot.spot.group).filter((o) => o !== bot && Math.abs(o.spot.i - bot.spot.i) === 1)[0];
    if (!near) return false;
    bot.robot.off.yaw = lookYaw(bot, near.pos.x, near.pos.z) * 0.9;
    const mine = (Math.floor(t / 2.6) + (bot.spot.i % 2)) % 2 === 0;
    bot.robot.tgt.talk = mine ? 1 : 0;
    if (mine) bot.robot.off.a.y = Math.abs(Math.sin(t * 3)) * 0.12;
    return true;
  }
  function drinkPose(bot, t) {
    const T = bot.robot.tgt, ph = (t + bot.phase * 3) % 6;
    T.a.set(-0.32, 0.38, 0.56);
    if (ph < 1.3) { T.b.set(0.14, 1.05, 0.42); T.pitch = -0.22; } else { T.b.set(0.34, 0.5, 0.42); T.pitch = 0; }
    if (ph >= 1.3) chat(bot, t);
  }
  const POSES = {
    hoops: hoopsPose,
    pingpong: pingPose,
    coffee: drinkPose,
    juice: drinkPose,
    seat(bot, t) { POSES.sofa(bot, t); },                  // a bench: the town hall, the gallery, the sky bench
    sofa(bot, t) {
      const T = bot.robot.tgt;
      T.legA = T.legB = -1.2; T.body = -0.26; T.lean = -0.18; T.a.set(-0.34, 0.22, 0.42); T.b.set(0.34, 0.22, 0.42);
      if (!chat(bot, t)) { bot.robot.off.yaw = hoopers().length ? lookYaw(bot, props.ball.position.x, props.ball.position.z) * 0.7 : Math.sin(t * 0.3 + bot.phase) * 0.4; bot.robot.tgt.talk = 0; }
    },
    stretch(bot, t) {
      const T = bot.robot.tgt, O = bot.robot.off, step = Math.floor((t + bot.phase * 4) / 2.8) % 3;
      if (step === 0) { T.a.set(-0.24, 1.78, 0.05); T.b.set(0.24, 1.78, 0.05); O.sway = Math.sin(t * 1.7) * 0.22; }
      else if (step === 1) { T.body = -0.3; T.lean = 0.18; T.a.set(-0.3, 0.6, 0.72); T.b.set(0.3, 0.6, 0.72); }
      else { T.lean = 0.75; T.a.set(-0.22, -0.32, 0.6); T.b.set(0.22, -0.32, 0.6); T.pitch = 0.2; }
    },
    // The CEO's own (ceo-office.js): the meeting table and the gym corner.
    meet(bot, t) {
      const T = bot.robot.tgt, look = (t + bot.phase) % 9 < 1.6;
      T.legA = T.legB = -1.35; T.body = -0.04; T.a.set(-0.3, 0.42, 0.56); T.b.set(0.3, 0.42, 0.56);
      T.pitch = look ? -0.05 : 0.28; bot.robot.off.yaw = look ? Math.sin(t * 0.9) * 0.5 : Math.sin(t * 0.5 + bot.phase) * 0.12;
    },
    run(bot, t) {
      const T = bot.robot.tgt, O = bot.robot.off, s = Math.sin(t * 9.5);
      bot.jump = 0.19 + Math.abs(Math.cos(t * 9.5)) * 0.06;            // up on the belt
      O.legA = s * 0.75; O.legB = -s * 0.75; T.lean = 0.14;
      T.a.set(-0.5, 0.5, 0.15); T.b.set(0.5, 0.5, 0.15); O.a.z = -s * 0.32; O.b.z = s * 0.32; O.twist = s * 0.08;
    },
    curl(bot, t) {
      const T = bot.robot.tgt, k = (Math.sin(t * 2.6) + 1) / 2, j = (Math.sin(t * 2.6 + Math.PI) + 1) / 2;
      T.a.set(-0.42, 0.28 + k * 0.62, 0.3 + k * 0.22); T.b.set(0.42, 0.28 + j * 0.62, 0.3 + j * 0.22); T.body = -0.03; T.pitch = 0.04;
    },
    punch(bot, t) {
      const T = bot.robot.tgt, O = bot.robot.off, beat = (t * 2.3) % 2, left = beat < 1, f = beat % 1, jab = f < 0.3 ? Math.sin(f / 0.3 * Math.PI) : 0;
      T.a.set(-0.26, 0.98, 0.42); T.b.set(0.26, 0.98, 0.42); T.lean = 0.1; T.body = -0.05;
      (left ? O.a : O.b).z = jab * 0.55; O.twist = (left ? 1 : -1) * jab * 0.3; O.body = Math.abs(Math.sin(t * 4.6)) * 0.03;
      if (office && jab > 0.9) bagKick = Math.min(1, bagKick + 0.25);
    },
    pool(bot, t) {                                          // leaning over the table, a slow cue stroke
      const T = bot.robot.tgt, O = bot.robot.off, k = Math.sin(t * 1.6 + bot.phase);
      T.lean = 0.55; T.body = -0.08; T.pitch = 0.1; T.a.set(-0.12, 0.42, 0.78); T.b.set(0.16, 0.36, 0.2); O.b.z = k > 0.6 ? (k - 0.6) * 1.2 : 0;
    },
    arcade(bot, t) {                                        // hands on the stick and buttons
      const T = bot.robot.tgt, O = bot.robot.off;
      T.a.set(-0.3, 0.5, 0.52); T.b.set(0.3, 0.5, 0.52); O.a.x = Math.sin(t * 9 + bot.phase) * 0.06; O.b.y = Math.abs(Math.sin(t * 13)) * 0.06; O.yaw = Math.sin(t * 0.7) * 0.08; T.pitch = 0.06;
    },
    window(bot, t) {
      const T = bot.robot.tgt;
      T.a.set(-0.22, 0.22, -0.4); T.b.set(0.22, 0.22, -0.4); T.pitch = -0.12 + Math.sin(t * 0.3) * 0.05;
      bot.robot.off.yaw = Math.sin(t * 0.22 + bot.phase) * 0.5;
    },
  };

  return {
    enter(bot) {
      const k = bot.spot.kind;
      if (k === 'pingpong') { const p = new THREE.Mesh(props.paddleGeo, props.paddleMat); p.rotation.x = Math.PI / 2; p.position.set(0, 0.12, 0.12); bot.robot.hands[1].add(p); bot.paddle = p; }
      if (k === 'curl') bot.bells = bot.robot.hands.map((h) => { const d = new THREE.Mesh(props.bellGeo, props.bellMat); d.rotation.z = Math.PI / 2; d.position.set(0, 0.02, 0.02); h.add(d); return d; });
      if (k === 'coffee' || k === 'juice') { const c = new THREE.Mesh(props.cupGeo, props.cupMat[k]); c.position.set(0, 0.12, 0.04); bot.robot.hands[1].add(c); bot.cup = c; }
    },
    exit(bot) {
      if (bot.paddle) { bot.paddle.removeFromParent(); bot.paddle = null; }
      if (bot.cup) { bot.cup.removeFromParent(); bot.cup = null; }
      if (bot.bells) { bot.bells.forEach((d) => d.removeFromParent()); bot.bells = null; }
      bot.robot.tgt.talk = 0; bot.jump = 0;
    },
    pose(bot, t) { POSES[bot.spot.kind]?.(bot, t); },
    update(dt, t) {
      hoopsUpdate(dt, t); pingUpdate(dt, t);
      if (office?.bag) {                                       // a damped swing, pushed by each punch
        bagVel += (bagKick * 9 - bagAng * 30 - bagVel * 2.2) * dt; bagAng += bagVel * dt; bagKick *= Math.exp(-dt * 12);
        office.bag.rotation.z = bagAng * 0.16;
      }
    },
  };
}

return { createActs };
})();
// ---- terrace.js (Agent Office/public/terrace.js, ported)
__k['terrace.js'] = (() => {
// TRANSFORA AI Office: what joins the terraces. Glowing bridges between neighbouring
// platforms, the ramp from the projects hub down to L1, the skywalk to L3 and the glass lift.
// Every piece also registers the floor it gives the robots: life.js asks floorY() for a height.


const LINK = 0x9fd8ff;                     // the colour of everything robots travel on

function createTerrace({ scene, glow }) {
  const solids = [], spans = [], flows = [], lifts = [];
  const glass = new THREE.MeshPhysicalMaterial({ color: LINK, transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x121829, roughness: 0.22, metalness: 0.55 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.28, metalness: 0.88 });
  const railMat = glow(LINK, 0.85);
  const pulseTex = (() => {                        // a soft bar of light that runs along each deck
    const c = document.createElement('canvas'); c.width = 256; c.height = 32; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.42, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.58, 'rgba(255,255,255,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 6, 256, 20);
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, 15, 256, 2);
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();

  // ---------------------------------------------------------------- floors
  // A floor is a rectangle whose height may slope along x or z. Solids stand on the ground
  // (platforms, the ramp); spans hang in the air (bridges, the skywalk), so two can overlap.
  const hOf = (s, x, z) => {
    if (!s.axis) return s.ya;
    const k = s.axis === 'x' ? (x - s.x0) / (s.x1 - s.x0) : (z - s.z0) / (s.z1 - s.z0);
    return s.ya + (s.yb - s.ya) * Math.max(0, Math.min(1, k));
  };
  const inside = (s, x, z) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1;
  // The floor under (x, z). Where a span crosses over something, the one nearest `near` wins.
  function floorY(x, z, near = 0) {
    let best = 0;
    for (const s of solids) if (inside(s, x, z)) { best = hOf(s, x, z); break; }
    for (const s of spans) if (inside(s, x, z)) { const y = hOf(s, x, z); if (Math.abs(y - near) < Math.abs(best - near)) best = y; }
    return best;
  }
  const rect = (a, b, w, pad = 0) => {               // the floor of a straight deck from a to b
    const alongX = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z), [p, q] = (alongX ? a.x <= b.x : a.z <= b.z) ? [a, b] : [b, a];
    return alongX ? { x0: p.x - pad, x1: q.x + pad, z0: p.z - w / 2, z1: p.z + w / 2, ya: p.y, yb: q.y, axis: 'x' }
      : { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - pad, z1: q.z + pad, ya: p.y, yb: q.y, axis: 'z' };
  };

  // ---------------------------------------------------------------- decks
  // A deck from a to b ({x, y, z}), w wide: dark glass, a neon edge in each end's colour,
  // glass sides and a pulse of light. rails: false leaves both sides open; -1 or 1 keeps one.
  function deck(a, b, w, hexA = LINK, hexB = hexA, { rails = true, pulse = true } = {}) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
    const g = new THREE.Group(); g.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    g.rotation.order = 'YZX'; g.rotation.y = -Math.atan2(dz, dx); g.rotation.z = Math.atan2(dy, flat);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, w), deckMat); slab.position.y = -0.07; slab.castShadow = true; slab.receiveShadow = true; g.add(slab);
    for (const side of [-1, 1]) {
      (hexA === hexB ? [[hexA, 0, len]] : [[hexA, -len / 4, len / 2], [hexB, len / 4, len / 2]]).forEach(([hex, px, l]) => {
        const e = new THREE.Mesh(new THREE.BoxGeometry(l, 0.06, 0.06), glow(hex, 1.9)); e.position.set(px, 0.02, side * (w / 2 - 0.03)); g.add(e);
      });
      if (!rails || (typeof rails === 'number' && rails !== side)) continue;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(len, 0.82, 0.03), glass); pane.position.set(0, 0.46, side * (w / 2 - 0.03)); g.add(pane);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, 0.05), railMat); rail.position.set(0, 0.88, side * (w / 2 - 0.03)); g.add(rail);
    }
    if (pulse) {
      const tex = pulseTex.clone(); tex.repeat.set(Math.max(1, Math.round(len / 5)), 1); tex.needsUpdate = true;
      const run = new THREE.Mesh(new THREE.PlaneGeometry(len, w - 0.5), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(LINK).multiplyScalar(1.3), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      run.rotation.x = -Math.PI / 2; run.position.y = 0.012; g.add(run);
      flows.push({ tex, speed: 0.12 + Math.random() * 0.05 });
    }
    scene.add(g);
    return g;
  }
  function bridge(a, b, w, hexA, hexB, opts) { spans.push(rect(a, b, w, 0.05)); return deck(a, b, w, hexA, hexB, opts); }
  // A deck high over the ground, on slim legs.
  function skywalk(a, b, w, legs = []) {
    spans.push(rect(a, b, w, 0.05)); deck(a, b, w, LINK, LINK);
    for (const [x, z] of legs) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, a.y - 0.14, 12), steel); leg.position.set(x, (a.y - 0.14) / 2, z); leg.castShadow = true; scene.add(leg);
      const foot = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 8, 24), glow(LINK, 1.4)); foot.rotation.x = Math.PI / 2; foot.position.set(x, 0.03, z); scene.add(foot);
    }
  }
  // A solid ramp from the top edge a down to the foot b, with filled sides.
  function ramp(a, b, w, hexA, sideMat) {
    solids.unshift(rect(a, b, w, 0.02)); deck(a, b, w, hexA, LINK);
    const alongZ = Math.abs(b.z - a.z) > Math.abs(b.x - a.x);
    for (const s of [-1, 1]) {
      const o = (s * (w / 2 - 0.02));
      const P = (p, y) => (alongZ ? [p.x + o, y, p.z] : [p.x, y, p.z + o]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([...P(a, a.y - 0.14), ...P(a, b.y), ...P(b, b.y)], 3));
      geo.computeVertexNormals();
      const side = new THREE.Mesh(geo, sideMat); scene.add(side);
    }
  }

  // ---------------------------------------------------------------- the lift
  // A glass shaft with one cabin. Robots call it with call(from, to) and get a ticket:
  // 'wait' → 'board' (doors open here: walk in, then set aboard) → 'ride' → 'exit' (walk out,
  // then set left). Riders going the same way share the cabin.
  function lift({ x, z, size = 3.2, stops }) {
    const top = stops.at(-1).y + 3.5, half = size / 2;
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, top, 0.16), steel); post.position.set(px * half, top / 2, pz * half); post.castShadow = true; g.add(post);
    }
    const shell = new THREE.Mesh(new THREE.BoxGeometry(size, top, size), new THREE.MeshPhysicalMaterial({ color: LINK, transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }));
    shell.position.y = top / 2; g.add(shell);
    const frameGeo = new THREE.TorusGeometry(half * Math.SQRT2, 0.035, 4, 4);   // four sides: a square ring
    const frame = (y, k, op = 1) => {                // a glowing square around the shaft
      const ring = new THREE.Mesh(frameGeo, glow(LINK, k, op < 1 ? { transparent: true, opacity: op } : {})); ring.rotation.set(Math.PI / 2, 0, Math.PI / 4); ring.position.y = y; g.add(ring);
    };
    for (const s of stops) { frame(s.y + 0.03, 1.8); frame(s.y + 2.95, 0.9, 0.7); spans.push({ x0: x - half, x1: x + half, z0: z - half, z1: z + half, ya: s.y }); }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(size + 0.3, 0.3, size + 0.3), steel); cap.position.y = top + 0.15; cap.castShadow = true; g.add(cap);
    frame(top, 2.2);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), glow(LINK, 2.6)); beacon.position.y = top + 0.5; g.add(beacon);
    // the cabin: a lit floor and ceiling, with a pair of doors on the north and south faces
    const cabin = new THREE.Group(); cabin.userData.live = true; g.add(cabin);
    const inner = size - 0.36;
    const cFloor = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.1, inner), deckMat); cFloor.position.y = -0.05; cabin.add(cFloor);
    const cGlow = new THREE.Mesh(new THREE.RingGeometry(inner * 0.3, inner * 0.36, 40), glow(LINK, 2.0, { side: THREE.DoubleSide })); cGlow.rotation.x = -Math.PI / 2; cGlow.position.y = 0.015; cabin.add(cGlow);
    const cTop = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.08, inner), glow(LINK, 1.1)); cTop.position.y = 3.05; cabin.add(cTop);
    const cWall = new THREE.Mesh(new THREE.BoxGeometry(inner, 3.0, inner), new THREE.MeshBasicMaterial({ color: LINK, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide })); cWall.position.y = 1.52; cabin.add(cWall);
    const doors = { n: [], s: [] };
    for (const face of ['n', 's']) for (const side of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(inner / 2, 2.8, 0.04), new THREE.MeshBasicMaterial({ color: LINK, transparent: true, opacity: 0.22, depthWrite: false }));
      d.position.set(side * inner / 4, 1.45, (face === 'n' ? -1 : 1) * inner / 2); d.userData.side = side; cabin.add(d); doors[face].push(d);
    }
    // the floor it is on, shown above the tower
    const sc = document.createElement('canvas'); sc.width = 160; sc.height = 80; const sg = sc.getContext('2d');
    const sTex = new THREE.CanvasTexture(sc); sTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: sTex, transparent: true, depthWrite: false, toneMapped: false })); sign.scale.set(2.4, 1.2, 1); sign.position.y = top + 1.5; g.add(sign);
    let shown = '';
    const plate = (g2, txt) => {
      g2.clearRect(0, 0, 160, 80); g2.fillStyle = 'rgba(8,12,26,0.88)'; g2.beginPath(); g2.roundRect(4, 8, 152, 64, 16); g2.fill();
      g2.strokeStyle = '#9fd8ff'; g2.lineWidth = 3; g2.stroke();
      g2.font = '800 38px Inter, -apple-system, "Helvetica Neue", sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillStyle = '#eaf6ff'; g2.fillText(txt, 80, 42);
    };
    const show = (txt) => { if (txt === shown) return; shown = txt; plate(sg, txt); sTex.needsUpdate = true; };
    for (const s of stops) {                         // each level's name, beside its landing
      const c2 = document.createElement('canvas'); c2.width = 160; c2.height = 80; plate(c2.getContext('2d'), s.label);
      const t2 = new THREE.CanvasTexture(c2); t2.colorSpace = THREE.SRGBColorSpace;
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t2, transparent: true, depthWrite: false, toneMapped: false })); tag.scale.set(1.5, 0.75, 1); tag.position.set(half + 1.0, s.y + 1.5, half * 0.6); g.add(tag);
    }

    const L = { x, z, stops, cabinY: stops[0].y, at: 0, dest: 0, state: 'idle', door: 0, timer: 0, queue: [], riders: [], batch: [], rides: 0 };
    L.call = (from, to) => { const tk = { from, to, state: 'wait', aboard: false, left: false }; L.queue.push(tk); return tk; };
    const alive = (tk) => tk.state !== 'gone' && tk.state !== 'done';
    const go = (i) => { L.dest = i; L.fromY = L.cabinY; L.timer = 0; L.span = Math.max(0.9, Math.abs(stops[i].y - L.cabinY) / 2.3); L.state = 'move'; };
    L.update = (dt, t) => {
      L.queue = L.queue.filter(alive); L.timer += dt;
      const wantOpen = ['open', 'unload', 'load', 'boarding'].includes(L.state);
      L.door = Math.max(0, Math.min(1, L.door + (wantOpen ? dt : -dt) / 0.45));
      if (L.state === 'idle') {
        const tk = L.queue.find((q) => q.state === 'wait');
        if (tk) { if (tk.from === L.at) L.state = 'open'; else if (L.door === 0) go(tk.from); }
      } else if (L.state === 'move') {
        const k = Math.min(1, L.timer / L.span), e = k * k * (3 - 2 * k);
        L.cabinY = L.fromY + (stops[L.dest].y - L.fromY) * e;
        if (k >= 1) { L.at = L.dest; L.state = 'open'; }
      } else if (L.state === 'open') {
        if (L.door === 1) { L.riders.forEach((r) => { if (alive(r)) r.state = 'exit'; }); L.state = 'unload'; L.timer = 0; }
      } else if (L.state === 'unload') {
        if (L.riders.every((r) => r.left || !alive(r)) || L.timer > 5) { L.riders.forEach((r) => { r.state = 'done'; }); L.riders = []; L.state = 'load'; }
      } else if (L.state === 'load') {
        const first = L.queue.find((q) => q.state === 'wait' && q.from === L.at);
        if (!first) L.state = 'close';
        else { L.batch = L.queue.filter((q) => q.state === 'wait' && q.from === L.at && q.to === first.to); L.batch.forEach((q) => { q.state = 'board'; }); L.state = 'boarding'; L.timer = 0; }
      } else if (L.state === 'boarding') {
        const here = L.batch.filter(alive);
        if (here.every((q) => q.aboard) || L.timer > 9) {
          here.forEach((q) => { if (!q.aboard) q.state = 'wait'; });
          L.riders = here.filter((q) => q.aboard);
          if (L.riders.length) { L.next = L.riders[0].to; L.state = 'closing'; } else L.state = 'load';
        }
      } else if (L.state === 'closing') {
        if (L.door === 0) { L.riders.forEach((r) => { r.state = 'ride'; }); L.rides++; go(L.next); }
      } else if (L.state === 'close') {
        if (L.queue.some((q) => q.state === 'wait' && q.from === L.at)) L.state = 'load';
        else if (L.door === 0) L.state = 'idle';
      }
      cabin.position.y = L.cabinY;
      const face = stops[L.at].door;
      for (const f of ['n', 's']) doors[f].forEach((d) => { const open = f === face ? L.door : 0; d.scale.x = 1 - 0.9 * open; d.position.x = d.userData.side * (inner / 4 + open * inner * 0.225); });
      beacon.scale.setScalar(L.state === 'move' ? 1 + 0.45 * Math.abs(Math.sin(t * 6)) : 1);
      show((L.state === 'move' ? (stops[L.dest].y > L.cabinY ? '▲ ' : '▼ ') : '') + stops[L.state === 'move' ? L.dest : L.at].label);
    };
    L.update(0, 0);
    lifts.push(L);
    return L;
  }

  return {
    solids, spans, floorY, bridge, skywalk, ramp, deck, lift,
    addSolid(s) { solids.push(s); },
    update(dt, t) {
      for (const f of flows) f.tex.offset.x = (f.tex.offset.x - dt * f.speed) % 1;
      for (const l of lifts) l.update(dt, t);
    },
  };
}

return { LINK, createTerrace };
})();
// ---- life.js (Agent Office/public/life.js, ported)
__k['life.js'] = (() => {
// TRANSFORA AI Office: robot life. Busy agents sit at their desks; free ones get up, walk
// the office's walkways and take a break somewhere, and hurry back when work arrives.
// Walkways are a graph of nodes with a height each (app.js lays it out): the front walk of
// every platform, the bridges between them, the hub ramp, the L1 promenade and the lift.

const { HANDS } = __k['robot.js'];
const { ACTS } = __k['lounge.js'];
const { createActs } = __k['acts.js'];

const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const BUSY = new Set(['working', 'waiting', 'blocked']);
const PLACE = { hoops: 'the lounge', pingpong: 'the lounge', coffee: 'the coffee bar', sofa: 'the lounge', stretch: 'the lounge', window: 'the window', juice: 'the smoothie bar' };
const LIFT_ICON = '\u{1F6D7}';

function createLife({ scene, onLabel }) {
  const bots = new Map(), spots = [], nodes = new Map();
  let acts = null, lounge = null, lift = null, floorAt = () => 0;

  // ------------------------------------------------------------ walkways
  function link(a, b, cost) { const d = cost ?? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); a.edges.set(b.key, d); b.edges.set(a.key, d); }
  function route(from, to) {
    const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
    for (;;) {
      let best = null, bd = Infinity;
      for (const [k, d] of dist) if (!done.has(k) && d < bd) { bd = d; best = k; }
      if (best === null) return [nodes.get(from), nodes.get(to)];
      if (best === to) break;
      done.add(best);
      for (const [k, len] of nodes.get(best).edges) if (bd + len < (dist.get(k) ?? Infinity)) { dist.set(k, bd + len); prev.set(k, best); }
    }
    const out = []; for (let k = to; k; k = prev.get(k)) out.unshift(nodes.get(k)); return out;
  }
  // Each robot keeps to its own side of a walkway, so two passing robots don't merge.
  const lane = (list, off) => list.map((n) => ({ x: n.x + off, z: n.z + off, key: n.key, lift: n.lift }));
  const floorY = (x, z, near) => floorAt(x, z, near);

  // ------------------------------------------------------------ routes
  const deskNode = (bot) => nodes.get(bot.desk.node);
  const spotNode = (s) => nodes.get(s.entrance);
  const toSpot = (bot, fromNode, s) => [...lane(route(fromNode.key, spotNode(s).key), bot.lane), ...s.via, s];
  const outOfSpot = (s) => [...s.via].reverse();
  function walk(bot, path, target, speed) {
    bot.mode = 'walk'; bot.path = path; bot.pi = 0; bot.target = target; bot.speed = speed;
    bot.trail = [{ x: bot.pos.x, z: bot.pos.z }];
  }
  function dropTicket(bot) { if (bot.ticket) { if (bot.ticket.aboard) bot.ticket.left = true; else bot.ticket.state = 'gone'; bot.ticket = null; } }
  function label(bot, away, icon = '', text = '') {
    const sig = away + icon + text; if (sig === bot.sig) return; bot.sig = sig;
    bot.label = { away, icon, text }; onLabel(bot.id, bot.label);
  }
  function leaveSpot(bot) {
    if (bot.spot) { acts.exit(bot); bot.spot.bot = null; bot.from = bot.spot; bot.spot = null; }
  }
  function pickSpot(bot, avoid) {
    const free = spots.filter((s) => !s.bot && s.kind !== avoid && (bot.home ? s.only === bot.id : !s.only || s.only === bot.id));   // a robot with `home` keeps to its own spots
    if (!free.length) return null;
    const w = free.map((s) => {
      const a = ACTS[s.kind], here = spots.filter((o) => o.kind === s.kind && o.bot && o.bot.mode === 'act').length;
      return a.w * (s.kind === 'pingpong' && here === 1 ? 5 : s.kind === 'hoops' && here ? 2.2 : 1) * (bot.ceo && s.kind === 'hoops' ? 0.5 : 1) * (s.only ? 5 : 1);
    });
    let r = Math.random() * w.reduce((x, y) => x + y, 0);
    for (let i = 0; i < free.length; i++) if ((r -= w[i]) <= 0) return free[i];
    return free.at(-1);
  }
  function goSpot(bot, s, fromDesk) {
    s.bot = bot;
    const path = fromDesk ? [bot.desk.side, ...toSpot(bot, deskNode(bot), s)] : [...outOfSpot(bot.from), ...toSpot(bot, spotNode(bot.from), s)];
    walk(bot, path, s, 2.3);
    bot.say = [ACTS[s.kind].icon, 'Heading to ' + (s.place || PLACE[s.kind])];
    label(bot, true, ...bot.say);
  }
  function goDesk(bot, hurry) {
    let path;
    bot.say = [hurry ? '🏃' : '🚶', hurry ? 'Rushing back to work' : 'Back to the desk'];
    // In the cabin, between floors: finish the ride first, then turn back from where it stops.
    if (bot.mode === 'walk' && bot.ticket?.aboard && bot.target !== 'desk') { bot.after = hurry ? 2 : 1; return; }
    if (bot.mode === 'act') { leaveSpot(bot); path = [...outOfSpot(bot.from), ...lane(route(spotNode(bot.from).key, deskNode(bot).key), bot.lane), bot.desk.side, bot.desk.seat]; }
    else if (bot.mode === 'walk' && bot.target === 'desk') { bot.speed = hurry ? 4.2 : bot.speed; path = null; }
    else if (bot.mode === 'walk') {
      if (bot.target?.bot === bot) bot.target.bot = null;
      if (!bot.ticket?.aboard) dropTicket(bot);
      const back = [];
      for (let i = bot.trail.length - 1; i >= 0; i--) { back.push(bot.trail[i]); if (bot.trail[i].key) break; }
      const at = back.at(-1)?.key;
      if (at) path = [...back, ...lane(route(at, deskNode(bot).key).slice(1), bot.lane), bot.desk.side, bot.desk.seat];
      else if (bot.from === 'desk') path = back;
      else path = [...back, ...outOfSpot(bot.from), ...lane(route(spotNode(bot.from).key, deskNode(bot).key), bot.lane), bot.desk.side, bot.desk.seat];
    } else if (bot.mode === 'stand') { if (bot.target?.bot === bot) bot.target.bot = null; bot.mode = 'desk'; return; }
    if (path) walk(bot, path, 'desk', hurry ? 4.2 : 2.3);
    label(bot, true, ...bot.say);
  }
  function arrive(bot) {
    if (bot.target === 'desk') {
      bot.mode = 'desk'; bot.from = 'desk'; bot.timer = rand(18, 45); label(bot, false);
      return;
    }
    const s = bot.target; bot.mode = 'act'; bot.spot = s; bot.timer = rand(ACTS[s.kind].min, ACTS[s.kind].max);
    acts.enter(bot); label(bot, true, ACTS[s.kind].icon, ACTS[s.kind].text);
  }

  // The lift (terrace.js). Wait on the landing until the doors open here, walk in, ride, walk
  // out. Returns 1 while waiting, 2 while in the cabin, 0 to walk on.
  function liftStep(bot, p) {
    const prev = bot.trail.at(-1), tk = bot.ticket;
    if (p.lift !== undefined && prev?.lift !== undefined && prev.lift !== p.lift) {
      if (!tk || tk.from !== prev.lift || tk.to !== p.lift) { dropTicket(bot); bot.ticket = lift.call(prev.lift, p.lift); }
      const t = bot.ticket; t.aboard = true;
      if (t.state !== 'exit') { label(bot, true, LIFT_ICON, 'Riding the lift'); return 2; }
      bot.trail.push(p); bot.pi++; bot.pos.y = lift.stops[p.lift].y;
      label(bot, true, ...bot.say);
      if (bot.after) { const hurry = bot.after === 2; bot.after = 0; bot.ticket = null; bot.trail = [p]; goDesk(bot, hurry); bot.ticket = t; }
      return 2;
    }
    if (p.lift !== undefined && prev?.lift === undefined) {
      const nx = bot.path[bot.pi + 1];
      if (!tk && nx && nx.lift !== undefined && nx.lift !== p.lift) bot.ticket = lift.call(p.lift, nx.lift);
      if (bot.ticket && !bot.ticket.aboard && bot.ticket.state !== 'board') { label(bot, true, LIFT_ICON, 'Waiting for the lift'); return 1; }
      if (bot.ticket && !bot.ticket.aboard) label(bot, true, ...bot.say);
    }
    if (tk?.aboard && p.lift === undefined && Math.hypot(bot.pos.x - lift.x, bot.pos.z - lift.z) > 2.2) { tk.left = true; bot.ticket = null; }
    return 0;
  }

  // ------------------------------------------------------------ poses
  function deskPose(bot, t) {
    const r = bot.robot, T = r.tgt, O = r.off, p = bot.phase, st = bot.status;
    T.legA = T.legB = -1.35; T.body = -0.04;
    if (bot.celebrate > 0) { T.a.set(-0.45, 1.72, 0.2); T.b.set(0.45, 1.72, 0.2); O.yaw = Math.sin(t * 5) * 0.2; }
    else if (st === 'working') {
      T.a.copy(HANDS.type[0]); T.b.copy(HANDS.type[1]);
      O.a.y = Math.abs(Math.sin(t * 13 + p)) * 0.07; O.b.y = Math.abs(Math.sin(t * 13 + p + 1.7)) * 0.07;
      O.yaw = Math.sin(t * 1.1 + p) * 0.22; O.pitch = -0.06 + Math.sin(t * 2.3 + p) * 0.04;
    } else if (st === 'waiting') {
      T.lean = -0.06; T.a.set(-0.16, 0.95, 0.42); T.b.set(0.42, 0.3, 0.6);
      O.pitch = -0.1 + Math.sin(t * 0.8 + p) * 0.05; O.yaw = Math.sin(t * 0.35 + p) * 0.3;
    } else if (st === 'blocked') {
      T.a.set(-0.42, 1.55, 0.12); T.b.set(0.42, 1.55, 0.12); T.pitch = 0.25; O.yaw = Math.sin(t * 0.6 + p) * 0.1;
    } else { T.a.set(-0.42, 0.3, 0.58); T.b.set(0.42, 0.3, 0.58); O.yaw = Math.sin(t * 0.35 + p) * 0.35; }
  }
  function walkPose(bot, dt) {
    const r = bot.robot, O = r.off, hurry = bot.speed > 3, amp = hurry ? 1.3 : 1;
    bot.walkPh += dt * bot.speed * 3.7;
    const s = Math.sin(bot.walkPh);
    O.legA = s * 0.55 * amp; O.legB = -s * 0.55 * amp;
    O.body = Math.abs(Math.cos(bot.walkPh)) * 0.05 * amp - 0.02;
    O.a.z = -s * 0.24 * amp; O.b.z = s * 0.24 * amp; O.twist = s * 0.06;
    if (hurry) { r.tgt.lean = 0.16; r.tgt.a.set(-0.55, 0.45, 0.1); r.tgt.b.set(0.55, 0.45, 0.1); }
  }

  // ------------------------------------------------------------ public
  return {
    build(layout, built) {
      lounge = built.lounge; lift = built.lift || null; floorAt = built.floorY || floorAt;
      spots.push(...built.spots);
      for (const n of layout.nodes) nodes.set(n.key, { ...n, edges: new Map() });
      for (const [a, b, cost] of layout.links) link(nodes.get(a), nodes.get(b), cost);
      acts = createActs({ scene, lounge, office: built.office, find: (group) => [...bots.values()].filter((b) => b.mode === 'act' && b.spot?.group === group) });
    },
    addBot(id, robot, desk, opts = {}) {
      const bot = { id, robot, desk, roam: !!opts.roam, ceo: !!opts.ceo, home: !!opts.home, pos: new THREE.Vector3(desk.seat.x, desk.seat.y, desk.seat.z), heading: 0, jump: 0,
        mode: 'desk', status: 'idle', fresh: true, from: 'desk', spot: null, timer: rand(4, 12), celebrate: 0, phase: Math.random() * 10,
        lane: rand(-0.45, 0.45), walkPh: 0, path: [], pi: 0, trail: [], speed: 2.3, label: { away: false } };
      bots.set(id, bot);
      return bot;
    },
    setStatus(id, status) {
      const bot = bots.get(id); if (!bot) return;
      const busy = BUSY.has(status);
      if (bot.fresh) {
        bot.fresh = false; bot.status = status;
        if (!busy && bot.roam && spots.length && Math.random() < 0.6) {
          const s = pickSpot(bot); if (!s) return;
          s.bot = bot; bot.pos.set(s.x, floorY(s.x, s.z, s.y ?? 0), s.z); bot.heading = s.heading; bot.from = s; bot.target = s;
          arrive(bot); bot.timer = rand(8, ACTS[s.kind].max);
        }
        return;
      }
      if (status === bot.status) return;
      const was = bot.status; bot.status = status;
      if (busy) { if (bot.mode !== 'desk') goDesk(bot, true); }
      else if (bot.mode === 'desk') { bot.celebrate = was === 'working' && status === 'done' ? 2.6 : 0; bot.timer = rand(5, 14) + bot.celebrate; }
    },
    info: (id) => bots.get(id)?.label || { away: false },
    onBreak: () => [...bots.values()].filter((b) => b.mode === 'act' || (b.mode === 'walk' && b.target !== 'desk')).length,
    update(dt, t) {
      if (!acts) return;
      dt = Math.min(dt, 0.1);
      for (const bot of bots.values()) {
        const r = bot.robot; r.rest(); r.clearOff(); bot.jump *= Math.exp(-dt * 10);
        const busy = BUSY.has(bot.status);
        let face = null;
        if (bot.mode === 'desk') {
          bot.pos.set(bot.desk.seat.x, bot.desk.seat.y, bot.desk.seat.z); face = 0;
          if (bot.celebrate > 0) bot.celebrate -= dt;
          deskPose(bot, t);
          if (!busy && bot.roam && (bot.timer -= dt) <= 0) {
            const s = pickSpot(bot);
            if (s) { s.bot = bot; bot.mode = 'stand'; bot.timer = 0.7; bot.target = s; } else bot.timer = rand(10, 20);
          }
        } else if (bot.mode === 'stand') {
          face = Math.PI / 2;
          if ((bot.timer -= dt) <= 0) { const s = bot.target; s.bot = null; bot.from = 'desk'; goSpot(bot, s, true); }
        } else if (bot.mode === 'walk') {
          const p = bot.path[bot.pi], hold = lift ? liftStep(bot, p) : 0;
          if (hold === 2) bot.pos.y = lift.cabinY;
          else if (hold === 1) face = Math.atan2(lift.x - bot.pos.x, lift.z - bot.pos.z);
          else {
            const dx = p.x - bot.pos.x, dz = p.z - bot.pos.z, d = Math.hypot(dx, dz), step = bot.speed * dt;
            if (d <= step) { bot.pos.x = p.x; bot.pos.z = p.z; bot.trail.push(p); if (++bot.pi >= bot.path.length) arrive(bot); }
            else { bot.pos.x += dx / d * step; bot.pos.z += dz / d * step; face = Math.atan2(dx, dz); }
            bot.pos.y += (floorY(bot.pos.x, bot.pos.z, bot.pos.y) - bot.pos.y) * (1 - Math.exp(-dt * 16));
            if (bot.mode === 'walk') walkPose(bot, dt);
          }
        } else if (bot.mode === 'act') {
          face = bot.spot.heading; acts.pose(bot, t);
          if ((bot.timer -= dt) <= 0) {
            if (Math.random() < 0.35) goDesk(bot, false);
            else { const k = bot.spot.kind, s = pickSpot(bot, k); if (s) { leaveSpot(bot); goSpot(bot, s, false); } else bot.timer = rand(15, 30); }
          }
        }
        if (face !== null) bot.heading += wrap(face - bot.heading) * (1 - Math.exp(-dt * 9));
        r.g.position.set(bot.pos.x, bot.pos.y + bot.jump, bot.pos.z); r.g.rotation.y = bot.heading;
        r.tick(dt, t);
      }
      acts.update(dt, t); lounge.update(dt);
    },
    // For checks: where every robot is and what the lift has done.
    // For tests (?debug): run one activity's enter, pose and exit on a robot, and report any error.
    tryAct(id, kind) {
      const bot = bots.get(id), s = spots.find((x) => x.kind === kind && (!x.only || x.only === id)); if (!bot || !s) return 'no spot';
      const keep = bot.spot;
      try { bot.spot = s; acts.enter(bot); acts.pose(bot, 1); acts.exit(bot); return 'ok'; } catch (e) { return String(e); } finally { bot.spot = keep; }
    },
    debug() { return { bots: [...bots.values()].map((b) => ({ id: b.id, mode: b.mode, x: +b.pos.x.toFixed(1), y: +b.pos.y.toFixed(2), z: +b.pos.z.toFixed(1), ticket: b.ticket?.state || '', to: b.target === 'desk' ? 'desk' : b.target?.kind || '' })), lift: lift && { state: lift.state, at: lift.at, y: +lift.cabinY.toFixed(2), rides: lift.rides, queue: lift.queue.length } };
    },
  };
}

return { createLife };
})();
// ---- holo.js (Agent Office/public/holo.js, ported)
__k['holo.js'] = (() => {
// TRANSFORA AI Office: the hover hologram. Hovering an agent (its robot or its desk) pops up a
// holographic "laser" card beside it: role and skills, the current task, the queue (now, next,
// done) and the last report. It fades when the pointer leaves; on a touch screen a tap opens it
// and a second tap elsewhere closes it. It is clamped between the side panels and never reaches
// the bottom of the screen, so the bottom-right corner stays free.
// All text goes in with textContent. No draw calls: it is plain HTML over the canvas.


const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// camera: the scene camera. anchorOf(id): where the agent is (a Vector3) or null.
// dataOf(id): what to show, or null. pads(): the side panels' widths. onOpen(id): "Open details".
function createHolo({ camera, anchorOf, dataOf, pads, onOpen }) {
  const root = el('div', 'holo'); root.hidden = true; root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
  const beam = el('div', 'holo-beam'), card = el('div', 'holo-card');
  root.append(beam, card); document.body.appendChild(root);
  const v = new THREE.Vector3();
  let id = null, pinned = false, hideT = 0, key = '';

  const section = (title) => { const s = el('div', 'holo-sec'); s.append(el('div', 'holo-h', title)); return s; };
  function fill(d) {
    card.replaceChildren();
    const head = el('div', 'holo-head'), dot = el('i'), who = el('div');
    dot.style.background = d.css;
    who.append(el('b', '', d.title), el('small', '', d.dept));
    const chip = el('span', 'holo-status', d.status); chip.style.color = d.statusCss; chip.style.borderColor = d.statusCss;
    head.append(dot, who, chip); card.append(head);
    (d.secs || []).forEach((x) => { const s = section(x.h); if (x.big) s.append(el('div', 'holo-task', x.big)); (x.lines || []).forEach(([k, v, cls]) => { const r = el('div', 'holo-line' + (cls ? ' ' + cls : '')); r.append(el('span', '', k)); if (v) r.append(el('b', '', v)); s.append(r); }); card.append(s); });
    if (d.skills && d.skills.length) { const s = section('Skills'), box = el('div', 'holo-chips'); d.skills.forEach((x) => box.append(el('span', '', x))); s.append(box); card.append(s); }
    if (d.now !== undefined) { const now = section('Now');
    now.append(el('div', 'holo-task', d.now ? d.now.task : 'Nothing right now'));
    if (d.now?.project) now.append(el('small', '', d.now.project));
    card.append(now); }
    if (d.hasQueue) {
      const q = section('Queue'), row = el('div', 'holo-q');
      [['now', 'Now', d.now ? 1 : 0], ['next', 'Next', d.next.length], ['done', 'Done', d.done.length]].forEach(([k, label, n]) => { const c = el('span', 'q-' + k); c.append(el('i'), el('b', '', String(n)), document.createTextNode(' ' + label)); row.append(c); });
      q.append(row);
      d.next.slice(0, 2).forEach((x) => q.append(el('div', 'holo-line next', x.task || String(x))));
      d.done.slice(0, 2).forEach((x) => q.append(el('div', 'holo-line', x.task)));
      card.append(q);
    }
    if (d.lastReport) { const r = section('Last report'); r.append(el('div', 'holo-task', d.lastReport.title), el('small', '', [d.lastReport.project, d.lastReport.at].filter(Boolean).join(' · '))); card.append(r); }
    if (pinned) { const b = el('button', 'holo-open', d.open || 'Open details'); b.type = 'button'; b.addEventListener('click', () => { const was = id; hide(true); onOpen(was); }); card.append(b); }
  }
  function show(next, pin = false) {
    clearTimeout(hideT);
    const d = dataOf(next); if (!d) { hide(); return; }
    const k = next + '|' + pin + '|' + JSON.stringify(d);
    id = next; pinned = pin;
    if (k !== key) { key = k; fill(d); }
    root.hidden = false; root.classList.toggle('pinned', pin);
    place(); requestAnimationFrame(() => root.classList.add('on'));
  }
  function hide(now = false) {
    if (!id) return;
    id = null; pinned = false; root.classList.remove('on', 'pinned');
    clearTimeout(hideT); hideT = setTimeout(() => { if (!id) root.hidden = true; }, now ? 0 : 220);
  }
  // Keep the card beside the agent while it walks and the camera moves.
  function place() {
    if (!id) return;
    const a = anchorOf(id); if (!a) { hide(true); return; }
    v.copy(a).project(camera);
    const sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight, p = pads();
    const w = card.offsetWidth, h = card.offsetHeight, minX = p.l + 8, maxX = innerWidth - p.r - w - 8;
    let x = sx + 54; if (x > maxX) x = sx - 54 - w;
    x = Math.max(minX, Math.min(maxX, x));
    const y = Math.max(86, Math.min(innerHeight - h - 108, sy - h * 0.45));
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    const tx = x > sx ? x : x + w, ty = Math.max(y + 16, Math.min(y + h - 16, sy)), len = Math.hypot(tx - sx, ty - sy);
    beam.style.width = len.toFixed(0) + 'px';
    beam.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px) rotate(${Math.atan2(ty - sy, tx - sx).toFixed(3)}rad)`;
  }
  return {
    get id() { return id; }, get pinned() { return pinned; },
    hover(next) { if (pinned) return; if (next) { if (next !== id) show(next); } else hide(); },
    pin(next) { show(next, true); },
    refresh() { if (id) show(id, pinned); },      // the data changed
    hide, place,
  };
}

return { createHolo };
})();
// ---- bake.js (Agent Office/public/bake.js, ported)
__k['bake.js'] = (() => {
// TRANSFORA AI Office: fewer draw calls. After the office is built, every mesh that never moves
// is merged with the others that look the same (same material settings, same shadow flags) into
// one mesh. Materials that differ only in colour (or opacity) share one mesh too: the colour is
// written into the vertices. The originals stay in the scene, hidden, so clicks and hovers still
// find them.
// Mark anything that moves, hides or changes later with userData.live = true (on the object, a
// parent or its material): it is then left alone. audit() (used under ?debug) lists what changed
// after the bake although it was merged: those need the mark.

const { mergeGeometries } = window.THREE_ADDONS;

const n3 = (v) => v.toFixed(3);
// full: with the colour and the opacity (to see a change later). Otherwise without, when they can go into the vertices.
function sig(m, full = false) {
  if (m.userData.live || m.isShaderMaterial || !m.color) return m.uuid;
  const c = m.color, e = m.emissive;
  return [m.type, full ? n3(c.r) + n3(c.g) + n3(c.b) : '', full || !m.transparent ? m.opacity : '', +m.transparent, m.map?.uuid || '', m.alphaMap?.uuid || '', e ? n3(e.r) + n3(e.g) + n3(e.b) + m.emissiveIntensity : '', m.emissiveMap?.uuid || '',
    m.roughness ?? '', m.metalness ?? '', m.clearcoat ?? '', m.clearcoatRoughness ?? '', m.roughnessMap?.uuid || '', m.normalMap?.uuid || '', m.side, +m.toneMapped, +m.depthWrite, +m.depthTest, m.blending, m.alphaTest,
    +m.vertexColors, +m.polygonOffset, m.polygonOffsetFactor, +m.wireframe, +!!m.flatShading, m.transmission ?? '', +m.fog].join('|');
}

// opt.shadows === false (the renderer draws no shadows, as on a phone): the shadow flags change nothing, so meshes that
// differ only in them share one mesh too.
function bakeStatic(scene, opt = {}) {
  scene.updateMatrixWorld(true);
  const shadows = opt.shadows !== false;
  const groups = new Map();
  const skip = (o) => { for (let p = o; p; p = p.parent) if (p.userData.live || !p.visible) return true; return false; };
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || Array.isArray(o.material) || skip(o)) return;
    const geo = o.geometry, m = o.material;
    if (!geo.attributes.position || geo.morphAttributes.position || o.matrixWorld.determinant() < 0 || (m.vertexColors && !geo.attributes.color)) return;
    const key = [sig(m), shadows ? +o.castShadow : '', shadows ? +o.receiveShadow : '', o.renderOrder, o.layers.mask].join('#');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  const root = new THREE.Group(); root.name = 'baked'; scene.add(root);
  const items = [], mats = [];
  let before = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // One material for the whole list: use it as it is. Several: paint each mesh's colour into its vertices.
    const set = new Set(list.map((o) => o.material)), paint = set.size > 1, alpha = paint && list[0].material.transparent;
    let mat = list[0].material;
    if (paint) { mat = mat.clone(); mat.color.setRGB(1, 1, 1); mat.vertexColors = true; if (alpha) mat.opacity = 1; }
    const geos = list.map((o) => {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), m = o.material, old = m.vertexColors ? g.attributes.color : null;
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name) && !(name === 'color' && m.vertexColors && !paint)) g.deleteAttribute(name);
      if (paint) {
        const n = g.attributes.position.count, w = alpha ? 4 : 3, a = new Float32Array(n * w), c = m.color;
        for (let i = 0; i < n; i++) { a[i * w] = c.r * (old ? old.getX(i) : 1); a[i * w + 1] = c.g * (old ? old.getY(i) : 1); a[i * w + 2] = c.b * (old ? old.getZ(i) : 1); if (alpha) a[i * w + 3] = m.opacity; }
        g.setAttribute('color', new THREE.BufferAttribute(a, w));
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      return g.applyMatrix4(o.matrixWorld);
    });
    let merged = null;
    try { merged = mergeGeometries(geos); } catch { merged = null; }
    if (!merged) continue;
    const first = list[0], mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder; mesh.layers.mask = first.layers.mask;
    mesh.matrixAutoUpdate = false; root.add(mesh);
    if (paint) for (const m of set) mats.push([m, sig(m, true)]);
    for (const o of list) { o.visible = false; items.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); }
    before += list.length;
  }
  // Small things throw no shadow worth a draw call: only the big meshes (and what moves) cast.
  scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.castShadow && o.geometry.attributes.position.count < 2000 && !skip(o)) o.castShadow = false; });
  return {
    before, after: root.children.length,
    // What moved, showed or changed colour after the bake, although it was merged.
    audit() {
      const where = (o) => { const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); return `${o.userData.deskId || o.parent?.name || ''} ${o.geometry.type} @${p.x.toFixed(0)},${p.y.toFixed(1)},${p.z.toFixed(0)}`; };
      const moved = items.filter(([o, p, q, s]) => o.visible || !o.position.equals(p) || !o.quaternion.equals(q) || !o.scale.equals(s)).map(([o]) => where(o));
      const changed = mats.filter(([m, was]) => sig(m, true) !== was).map(([m]) => `${m.type} #${m.color?.getHexString() || ''} ${m.name || ''}`);
      return { moved: moved.slice(0, 12), movedCount: moved.length, changed: changed.slice(0, 12), changedCount: changed.length };
    },
  };
}

return { bakeStatic };
})();
window.AIO_KIT = Object.assign({}, ...Object.values(__k));
})();
