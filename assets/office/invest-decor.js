/* Investment Office décor v2 (UI/UX Designer, 2026-12-15; spec .claude/team/review/invest-3d-statues.md).
   The Bull & Bear plaza (a gold BULL 牛市 and a bronze BEAR 熊市, faceted metal on lit plinths, each under a light
   shaft and in front of a holo panel) and a high-tech fill for every bare floor: lounges in front of each screen, tech
   gardens, light pylons, holo globes, bollards, path lights. Built only from three.js geometry: no model files.

   Classic script, like kit.js. Wiring (2 lines, see the spec):
     invest-app.js       SCENE_SCRIPTS: add 'invest-decor.js' after 'charts.js'
     invest-office-3d.js end of buildOffice():
       if (window.IO_DECOR) window.IO_DECOR.addInvestDecor(scene, THREE, { phone: PHONE, walk: { nodes, links, spots }, views: VIEWS });

   No layout numbers are passed in. The module reads the scene itself: the floor slab and every platform (the big flat
   floor finishes), each screen (userData.board), each robot seat (userData.bot), and every other mesh as an obstacle.
   With the walk graph it lays a 0.5 m grid of free cells and places each piece only where it is free, clear of the
   walkways, and never between a screen and a default camera. Whatever does not fit is skipped and listed in
   report.skipped, so a change in buildOffice() cannot push décor into a desk, a walkway or a screen.

   Draw calls: every part borrows the look of a mesh the scene already draws (same material values and shadow flags),
   so bakeStatic() folds it into a batch that exists. The one new draw is the décor atlas (plaques, holo glyphs, floor
   light). Nothing here animates and nothing is a number: décor only. */
(function () {
  'use strict';
  var VERSION = 2;
  var GOLD = 0xe2a829, BRONZE = 0x9d5a2e, UP = 0x34d399, DOWN = 0xf87171, ICE = 0x7dd3fc, SLAB = 0x9aa8ff, DARK = 0x24272e, NAVY = 0x101425;
  var FONT = 'Inter, -apple-system, "SF Pro Display", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';

  function addInvestDecor(scene, THREE, opts) {
    opts = opts || {};
    const A = opts.addons || window.THREE_ADDONS || {}, phone = !!opts.phone, walk = opts.walk;
    const V3 = THREE.Vector3, M4 = THREE.Matrix4, Col = THREE.Color;
    const report = { version: VERSION, phone: phone, placed: [], skipped: [], items: [], hosts: {}, summary: {} };
    const none = (why) => { report.error = why; return { root: null, report: report, viewPts: {}, extendViews: function () {}, dispose: function () {} }; };
    if (!A.mergeGeometries) return none('three add-ons missing (mergeGeometries)');
    if (!walk || !walk.nodes || !walk.links) return none('walk graph missing: pass { walk: { nodes, links, spots } }');
    scene.updateMatrixWorld(true);
    const T0 = performance.now(), lap = {}; let tPrev = T0; const tick = (k) => { const t = performance.now(); lap[k] = Math.round(t - tPrev); tPrev = t; };

    /* ================================================================ 1) read the scene */
    const CELL = 0.5, OBST = 1, WALK = 2, MARK = 4, USED = 8, EDGE = 16, FOOT = 32, ALL = OBST | WALK | MARK | USED | EDGE;
    const meshes = [], seats = [], stationBox = new Map();
    const hiddenUp = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return true; return false; };
    const liveUp = (o) => { for (let p = o; p; p = p.parent) if (p.userData.live) return true; return false; };
    scene.traverse((o) => {
      if (o.userData.bot != null && !(o.parent && o.parent.userData.bot != null)) { const p = o.getWorldPosition(new V3()); seats.push({ x: p.x, y: p.y, z: p.z }); }
      if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.geometry.attributes.position || hiddenUp(o)) return;
      const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox.clone().applyMatrix4(o.matrixWorld), e = { o: o, b: b, sx: b.max.x - b.min.x, sy: b.max.y - b.min.y, sz: b.max.z - b.min.z };
      meshes.push(e);
      if (o.userData.station != null) { const sb = stationBox.get(o.userData.station); if (sb) sb.union(b); else stationBox.set(o.userData.station, b.clone()); }
    });
    // floors: the big flat opaque finishes. The slab is the largest one at height 0; the others are platform tops.
    const flats = meshes.filter((e) => e.sy < 0.03 && e.sx >= 6 && e.sz >= 6 && !e.o.material.transparent && e.sx < 400);
    let slabE = null; flats.forEach((e) => { if (Math.abs(e.b.max.y) < 0.06 && (!slabE || e.sx * e.sz > slabE.sx * slabE.sz)) slabE = e; });
    if (!slabE) return none('floor slab not found in the scene');
    const rectOf = (e) => ({ x0: e.b.min.x, x1: e.b.max.x, z0: e.b.min.z, z1: e.b.max.z, y: e.b.max.y, e: e });
    const slab = rectOf(slabE); slab.y = 0;
    let tops = flats.filter((e) => e !== slabE && e.b.max.y > 0.06 && (e.b.min.x + e.b.max.x) / 2 > slab.x0 && (e.b.min.x + e.b.max.x) / 2 < slab.x1 && (e.b.min.z + e.b.max.z) / 2 > slab.z0 && (e.b.min.z + e.b.max.z) / 2 < slab.z1).map(rectOf);
    const area = (r) => (r.x1 - r.x0) * (r.z1 - r.z0);
    tops = tops.filter((f) => !tops.some((g) => g !== f && Math.abs(g.y - f.y) < 0.06 && g.x0 <= f.x0 + 0.01 && g.x1 >= f.x1 - 0.01 && g.z0 <= f.z0 + 0.01 && g.z1 >= f.z1 - 0.01 && area(g) > area(f)));   // a court painted on a room floor is a marking, not a floor
    const FL = [slab].concat(tops), floorMesh = new Set(FL.map((f) => f.e));
    const nx = Math.ceil((slab.x1 - slab.x0) / CELL), nz = Math.ceil((slab.z1 - slab.z0) / CELL), fid = new Int16Array(nx * nz), blk = new Uint8Array(nx * nz);
    const cxOf = (i) => slab.x0 + (i + 0.5) * CELL, czOf = (j) => slab.z0 + (j + 0.5) * CELL;
    const span = (a0, a1, org, n) => [Math.max(0, Math.floor((a0 - org) / CELL)), Math.min(n - 1, Math.floor((a1 - 1e-6 - org) / CELL))];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = cxOf(i), z = czOf(j); let f = 0;
      for (let k = 1; k < FL.length; k++) { const F = FL[k]; if (x > F.x0 && x < F.x1 && z > F.z0 && z < F.z1 && (f === 0 || F.y > FL[f].y)) f = k; }
      const F = FL[f], m = f ? 0.6 : 1.1, q = j * nx + i; fid[q] = f;
      if (x - F.x0 < m || F.x1 - x < m || z - F.z0 < m || F.z1 - z < m) blk[q] |= EDGE;
    }
    const fidAt = (x, z) => { const i = Math.floor((x - slab.x0) / CELL), j = Math.floor((z - slab.z0) / CELL); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : fid[j * nx + i]; };
    // everything else that stands on a floor is an obstacle; flat things lying on it (court lines, floor words, mats) are markings
    const solids = [];
    meshes.forEach((e) => {
      if (floorMesh.has(e) || e.sx > 400) return; const b = e.b;
      if (b.max.x < slab.x0 || b.min.x > slab.x1 || b.max.z < slab.z0 || b.min.z > slab.z1) return;
      const flat = e.sy < 0.06, clr = flat ? 0 : 0.3; if (!flat) solids.push(b);
      const I = span(b.min.x - clr, b.max.x + clr, slab.x0, nx), J = span(b.min.z - clr, b.max.z + clr, slab.z0, nz);
      for (let j = J[0]; j <= J[1]; j++) for (let i = I[0]; i <= I[1]; i++) { const q = j * nx + i, fy = FL[fid[q]].y;
        if (flat) { if (Math.abs(b.max.y - fy) < 0.09 && Math.min(e.sx, e.sz) >= 0.8) blk[q] |= MARK; } else if (b.max.y > fy + 0.15 && b.min.y < fy + 2.8) blk[q] |= OBST; }
    });
    // walkways: every link of the robots' graph, each robot's way to its seat, each leisure spot and its way in
    const nodeBy = new Map(walk.nodes.map((n) => [n.key, n]));
    function lane(ax, az, bx, bz, r, y0, y1) {
      const I = span(Math.min(ax, bx) - r, Math.max(ax, bx) + r, slab.x0, nx), J = span(Math.min(az, bz) - r, Math.max(az, bz) + r, slab.z0, nz), dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      for (let j = J[0]; j <= J[1]; j++) for (let i = I[0]; i <= I[1]; i++) { const x = cxOf(i), z = czOf(j), q = j * nx + i; let t = L2 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0; t = Math.max(0, Math.min(1, t));
        const px = ax + t * dx - x, pz = az + t * dz - z; if (px * px + pz * pz > r * r) continue; const fy = FL[fid[q]].y; if (fy < y0 - 0.6 || fy > y1 + 0.6) continue; blk[q] |= WALK; }
    }
    const slabLinks = [];
    walk.links.forEach((l) => { const a = nodeBy.get(l[0]), b = nodeBy.get(l[1]); if (!a || !b) return; const ya = a.y || 0, yb = b.y || 0; lane(a.x, a.z, b.x, b.z, 1.25, Math.min(ya, yb), Math.max(ya, yb)); if (Math.abs(ya) < 0.05 && Math.abs(yb) < 0.05) slabLinks.push([a, b]); });
    seats.forEach((s) => { let best = null, bd = 1e9; walk.nodes.forEach((n) => { if (Math.abs((n.y || 0) - s.y) > 0.4) return; const d = Math.abs(n.x - s.x) + Math.abs(n.z - s.z); if (d < bd) { bd = d; best = n; } });
      lane(s.x, s.z, s.x, s.z, 1.4, s.y, s.y); if (best && bd < 16) { lane(s.x, s.z, best.x, s.z, 1.0, s.y, s.y); lane(best.x, s.z, best.x, best.z, 1.0, s.y, s.y); } });
    const roomFloor = new Set();
    (walk.spots || []).forEach((s) => { const y = s.y || 0; lane(s.x, s.z, s.x, s.z, 1.2, y, y); let p = null; (s.via || []).forEach((v) => { if (p) lane(p.x, p.z, v.x, v.z, 0.9, y, y); p = v; }); if (p) lane(p.x, p.z, s.x, s.z, 0.9, y, y);
      const en = nodeBy.get(s.entrance); if (en && s.via && s.via[0]) lane(en.x, en.z, s.via[0].x, s.via[0].z, 0.9, 0, y); const f = fidAt(s.x, s.z); if (f > 0) roomFloor.add(f); });
    // screens, and the points of each that must stay visible from the default cameras
    const boards = [];
    meshes.forEach((e) => { const u = e.o.userData.board; if (!u) return; const b = e.b, n = new V3(0, 0, 1).transformDirection(e.o.matrixWorld);
      boards.push({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, y0: b.min.y, y1: b.max.y, w: e.sx, hex: typeof u.hex === 'number' ? u.hex : ICE, kind: u.kind || '', n: n, b: b }); });
    // the default cameras (the views bar): the 45° overview and the front views at three tilts. Fixed here, so a mock and the app agree.
    const camDirs = [], AZ = opts.az != null ? opts.az : Math.PI / 4;
    const addCam = (az, polar) => { const d = new V3(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)); d.desks = polar <= 1.21; if (!camDirs.some((c) => c.distanceTo(d) < 0.02)) camDirs.push(d); };
    addCam(AZ, 0.986); [0.95, 1.2, 1.25].forEach((p) => addCam(0, p)); (opts.cameras || []).forEach((c) => addCam(c[0], c[1]));
    const seeBoards = [], seeDesks = [], seeHero = [];
    boards.forEach((b) => { for (let i = 0; i <= 6; i++) for (let j = 0; j <= 3; j++) seeBoards.push(new V3(b.b.min.x + (i / 6) * (b.b.max.x - b.b.min.x), b.y0 + (j / 3) * (b.y1 - b.y0), b.b.max.z + 0.04)); });
    stationBox.forEach((b) => { [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].forEach((q) => { seeDesks.push(new V3(b.min.x + q[0] * (b.max.x - b.min.x), b.max.y, b.min.z + q[1] * (b.max.z - b.min.z))); seeDesks.push(new V3(b.min.x + q[0] * (b.max.x - b.min.x), (b.min.y + b.max.y) / 2, b.max.z)); }); });
    const _ray = new THREE.Ray(), _box = new THREE.Box3(), _hit = new V3();
    function hides(a, y0, y1, desks) {
      _box.min.set(a.x0, y0, a.z0); _box.max.set(a.x1, y1, a.z1);
      for (let c = 0; c < camDirs.length; c++) { _ray.direction.copy(camDirs[c]);
        for (let i = 0; i < seeBoards.length; i++) { _ray.origin.copy(seeBoards[i]); if (!_box.containsPoint(_ray.origin) && _ray.intersectBox(_box, _hit)) return true; }
        for (let i = 0; i < seeHero.length; i++) { _ray.origin.copy(seeHero[i]); if (!_box.containsPoint(_ray.origin) && _ray.intersectBox(_box, _hit)) return true; }
        if (desks && camDirs[c].desks) for (let i = 0; i < seeDesks.length; i++) { _ray.origin.copy(seeDesks[i]); if (!_box.containsPoint(_ray.origin) && _ray.intersectBox(_box, _hit)) return true; } }
      return false;
    }
    function clear3D(a, y0, y1) { for (let i = 0; i < solids.length; i++) { const b = solids[i]; if (b.min.x < a.x1 && b.max.x > a.x0 && b.min.z < a.z1 && b.max.z > a.z0 && b.min.y < y1 && b.max.y > y0) return false; } return true; }
    function rectFloor(a, mask) {      // the floor a rectangle stands on, or -1 when a cell is taken or it straddles two floors
      if (a.x0 < slab.x0 || a.x1 > slab.x1 || a.z0 < slab.z0 || a.z1 > slab.z1) return -1;
      const I = span(a.x0, a.x1, slab.x0, nx), J = span(a.z0, a.z1, slab.z0, nz), f = fid[J[0] * nx + I[0]];
      for (let j = J[0]; j <= J[1]; j++) for (let i = I[0]; i <= I[1]; i++) { const q = j * nx + i; if (fid[q] !== f || (blk[q] & mask)) return -1; }
      return f;
    }
    function mark(a, bits, pad) { pad = pad || 0; const I = span(a.x0 - pad, a.x1 + pad, slab.x0, nx), J = span(a.z0 - pad, a.z1 + pad, slab.z0, nz); for (let j = J[0]; j <= J[1]; j++) for (let i = I[0]; i <= I[1]; i++) blk[j * nx + i] |= bits; }
    // the largest free rectangle on one floor (classic histogram sweep), optionally inside a window
    function largest(f, mask, win, minW, minD) {
      const I = win ? span(win.x0, win.x1, slab.x0, nx) : [0, nx - 1], J = win ? span(win.z0, win.z1, slab.z0, nz) : [0, nz - 1], h = new Int32Array(nx); let best = null;
      for (let j = J[0]; j <= J[1]; j++) { const st = [];
        for (let i = I[0]; i <= I[1] + 1; i++) { let cur = 0; if (i <= I[1]) { const q = j * nx + i; cur = h[i] = (fid[q] === f && !(blk[q] & mask)) ? h[i] + 1 : 0; } let start = i;
          while (st.length && st[st.length - 1][1] > cur) { const t = st.pop(), w = i - t[0]; if (w * CELL >= minW && t[1] * CELL >= minD && (!best || w * t[1] > best.s)) best = { s: w * t[1], i0: t[0], i1: i - 1, j0: j - t[1] + 1, j1: j }; start = t[0]; }
          if (cur && (!st.length || st[st.length - 1][1] < cur)) st.push([start, cur]); } }
      return best && { x0: slab.x0 + best.i0 * CELL, x1: slab.x0 + (best.i1 + 1) * CELL, z0: slab.z0 + best.j0 * CELL, z1: slab.z0 + (best.j1 + 1) * CELL, f: f, y: FL[f].y };
    }
    const bareRect = (f, m) => { const r = largest(f, m, null, 1, 1); return r ? [+r.x0.toFixed(1), +r.x1.toFixed(1), +r.z0.toFixed(1), +r.z1.toFixed(1), +r.y.toFixed(1)] : null; }, bareOf = (f, m) => { const r = bareRect(f, m); return r ? Math.round((r[1] - r[0]) * (r[3] - r[2])) : 0; };
    const BAREMASK = OBST | MARK | EDGE | FOOT | WALK, bareBefore = FL.map((F, f) => bareOf(f, BAREMASK));
    // can(): would a piece fit here? take(): book it. h = height above the floor; flat pieces may lie on a walkway only if asked.
    function can(a, h, o) {
      o = o || {}; const f = rectFloor(a, o.mask != null ? o.mask : ALL); if (f < 0) return 'no free floor';
      const y = FL[f].y; if (h > 2.7 && !clear3D(a, y + 0.1, y + h)) return 'something overhead';
      if (h > 1.05 && hides(a, y + 0.05, y + h, h > 1.6)) return 'would hide a screen or a desk';
      return f;
    }
    function take(name, a, h, o) {
      const r = can(a, h, o); if (typeof r === 'string') { if (!(o && o.quiet)) report.skipped.push(name + ': ' + r); return null; }
      mark(a, USED | FOOT, (o && o.pad) || 0); report.placed.push(name); if (h > 0.06) report.items.push({ name: name, box: [a.x0, FL[r].y, a.z0, a.x1, FL[r].y + h, a.z1].map((v) => +v.toFixed(2)) });
      return { f: r, y: FL[r].y };
    }
    tick('scan');
    const sq = (x, z, hw, hd) => ({ x0: x - hw, x1: x + hw, z0: z - (hd == null ? hw : hd), z1: z + (hd == null ? hw : hd) });

    /* ================================================================ 2) materials: borrow the scene's own, so the bake merges */
    const groups = new Map();
    const sigOf = (m) => [m.type, +m.transparent, m.map ? m.map.uuid : '', m.emissiveMap ? m.emissiveMap.uuid : '', m.emissive ? m.emissive.getHex() + '/' + m.emissiveIntensity : '', m.roughness, m.metalness, m.clearcoat, m.transmission, m.side, +m.toneMapped, +m.depthWrite, +m.depthTest, m.blending, m.alphaTest, +m.vertexColors, +!!m.flatShading, m.transparent ? '' : m.opacity].join('|');
    meshes.forEach((e) => { const o = e.o, m = o.material; if (o.children.length || liveUp(o) || m.userData.live || m.isShaderMaterial || !m.color || m.vertexColors) return;
      const k = sigOf(m) + '#' + (phone ? '' : (+o.castShadow) + '' + (+o.receiveShadow)) + '#' + o.renderOrder + '#' + o.layers.mask; let g = groups.get(k);
      if (!g) groups.set(k, g = { m: m, n: 0, cast: o.castShadow, recv: o.receiveShadow, ro: o.renderOrder, layers: o.layers.mask }); g.n++; });
    const plainStd = (m) => m.type === 'MeshStandardMaterial' && !m.map && !m.emissiveMap && !m.normalMap && !m.transparent && !m.flatShading && m.side === THREE.FrontSide && m.emissive.getHex() === 0;
    const std = (r, mt, cast) => ({ cast: cast, test: plainStd, dist: (m) => Math.abs(m.roughness - r) + Math.abs(m.metalness - mt), make: () => new THREE.MeshStandardMaterial({ roughness: r, metalness: mt }) });
    const addT = (m) => m.isMeshBasicMaterial && m.transparent && m.blending === THREE.AdditiveBlending && !m.depthWrite;
    const FIN = {
      glow: { test: (m) => m.isMeshBasicMaterial && !m.map && !m.transparent && m.toneMapped === false && m.side === THREE.FrontSide, make: () => new THREE.MeshBasicMaterial({ toneMapped: false }) },
      metal: std(0.26, 0.9, true), steel: std(0.28, 0.88, false), dark: std(0.32, 0.8, true), frame: std(0.3, 0.82, true), top: std(0.38, 0.05, true), leaf: std(0.78, 0, true), pot: std(0.55, 0, true), seat: std(0.7, 0, true), soft: std(0.9, 0, false),
      glass: { test: (m) => m.isMeshPhysicalMaterial && m.transparent && !m.depthWrite && !m.map, make: () => new THREE.MeshPhysicalMaterial({ transparent: true, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }) },
      holo: { test: (m) => addT(m) && !m.map && m.side === THREE.DoubleSide, make: () => new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }) },
      scan: { test: (m) => addT(m) && m.map && m.map.image && m.map.image.height > m.map.image.width && m.map.wrapS === THREE.RepeatWrapping, make: null },
      shade: { test: (m) => m.isMeshBasicMaterial && m.transparent && m.blending === THREE.NormalBlending && !m.depthWrite && m.map && m.map.image && m.map.image.width === m.map.image.height && m.color.getHex() === 0, make: null },
    };
    const hostOf = {};
    Object.keys(FIN).forEach((k) => { const F = FIN[k]; let best = null, bs = 1e9;
      groups.forEach((g) => { if (!F.test(g.m)) return; const d = F.dist ? F.dist(g.m) : 0; if (d > 0.13) return; const s = d * 10 + (!phone && F.cast != null && g.cast !== F.cast ? 0.6 : 0) - Math.min(g.n, 50) / 1000; if (s < bs) { bs = s; best = g; } });
      hostOf[k] = best; report.hosts[k] = best ? 'shared with ' + best.n + ' scene meshes' : (F.make ? 'own material (+1 draw)' : 'not in the scene: skipped'); });
    const has = (fin) => !!(hostOf[fin] || FIN[fin].make);

    /* ================================================================ 3) parts: every part is filed under its finish and colour */
    const bins = new Map(), _o = new THREE.Object3D(); _o.rotation.order = 'YXZ';
    function X(G, x, y, z, sx, sy, sz, ry, rx, rz) { _o.position.set(x, y, z); _o.rotation.set(rx || 0, ry || 0, rz || 0); _o.scale.set(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz); _o.updateMatrix(); return G ? new M4().multiplyMatrices(G, _o.matrix) : _o.matrix.clone(); }
    const glowC = (hex, k) => new Col(hex).multiplyScalar(k == null ? 1.6 : k), mix = (a, b, t) => new Col(a).lerp(new Col(b), t);
    function add(fin, col, geo, m, op, flat) {
      if (!has(fin)) return;
      const c = col && col.isColor ? col : new Col(col), o = op == null ? 1 : op, key = fin + '|' + c.r.toFixed(3) + ',' + c.g.toFixed(3) + ',' + c.b.toFixed(3) + '|' + o + (flat ? '|f' : '');
      let b = bins.get(key); if (!b) bins.set(key, b = { fin: fin, col: c, op: o, flat: !!flat, list: [] });
      const g = geo.index ? geo.toNonIndexed() : geo.clone(), n = g.attributes.position.count;
      Object.keys(g.attributes).forEach((k) => { if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); });
      if (!g.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      if (m) g.applyMatrix4(m); b.list.push(g);
    }
    const geoCache = {}, G_ = (k, make) => geoCache[k] || (geoCache[k] = make().toNonIndexed());
    const UB = G_('box', () => new THREE.BoxGeometry(1, 1, 1)), FLAT = G_('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), WALLP = G_('wallp', () => new THREE.PlaneGeometry(1, 1));
    const cylG = (seg, open, top) => G_('cyl' + seg + (open ? 'o' : '') + (top == null ? '' : top), () => new THREE.CylinderGeometry(top == null ? 1 : top, 1, 1, seg, 1, !!open));
    const icoG = (d) => G_('ico' + d, () => new THREE.IcosahedronGeometry(1, d)), SEG = phone ? 16 : 24, LEAFD = phone ? 0 : 1;
    const box = (fin, col, G, x, y, z, sx, sy, sz, ry, op) => add(fin, col, UB, X(G, x, y, z, sx, sy, sz, ry), op);
    const disc = (fin, col, G, x, y, z, rx, h, rz, seg, open, top, op) => add(fin, col, cylG(seg || SEG, open, top), X(G, x, y, z, rx, h, rz == null ? rx : rz), op);
    const blob = (fin, col, G, x, y, z, sx, sy, sz, d, flat) => add(fin, col, icoG(d == null ? LEAFD : d), X(G, x, y, z, sx, sy == null ? sx : sy, sz == null ? sx : sz), 1, flat);
    const shade = (G, x, z, w, d, op, ry) => add('shade', 0x000000, FLAT, X(G, x, 0.02, z, w, 1, d, ry), op == null ? 0.42 : op);
    const inlay = (col, G, x, z, w, d, ry) => add('glow', col, UB, X(G, x, 0.014, z, w, 0.012, d, ry));
    function ring(col, G, x, z, r0, r1, a0, len, y) { const g = new THREE.RingGeometry(r0, r1, Math.max(6, Math.round((phone ? 28 : 64) * (len == null ? 1 : len / 6.283))), 1, a0 || 0, len == null ? Math.PI * 2 : len); g.rotateX(-Math.PI / 2); add('glow', col, g, X(G, x, y == null ? 0.015 : y, z)); }
    function torus(col, G, x, y, z, r, tube, ry, rx) { add('glow', col, G_('tor' + (phone ? 'p' : 'l'), () => new THREE.TorusGeometry(1, 0.02, phone ? 4 : 5, phone ? 28 : 44)), X(G, x, y, z, r, r, r * tube / 0.02 / r, ry, rx)); }
    // a scan-lit holo sheet (the look of the platform faces): w × h, standing, facing +z of G
    function sheet(col, G, x, y, z, w, h, ry, op, both) { if (!has('scan')) { add('holo', col, WALLP, X(G, x, y, z, w, h, 1, ry), (op || 0.4) * 0.35); return; }
      const g = new THREE.PlaneGeometry(1, 1), uv = g.attributes.uv, rep = Math.max(1, Math.round(w / 2.4)); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
      add('scan', col, g, X(G, x, y, z, w, h, 1, ry), op || 0.4); if (both) add('scan', col, g, X(G, x, y, z, w, h, 1, (ry || 0) + Math.PI), op || 0.4); }

    /* ---- the décor atlas: the one new texture and draw call (plaques, glyphs, floor light). Words and shapes only. */
    const TILE = { bull: [0, 0, 1024, 176], bear: [0, 176, 1024, 176], label: [0, 352, 1024, 128], pool: [0, 480, 256, 256], gBull: [256, 480, 256, 256], gBear: [512, 480, 256, 256], reticle: [768, 480, 256, 256], hex: [0, 736, 256, 256], chevUp: [256, 736, 256, 256], chevDown: [512, 736, 256, 256], frame: [768, 736, 256, 256] };
    const atlasList = [];
    function decal(tile, col, G, x, y, z, w, h, ry, rx, k) {       // a quad showing one atlas tile, additive; col × k may go above 1 to bloom
      const t = TILE[tile], g = new THREE.PlaneGeometry(1, 1).toNonIndexed(), uv = g.attributes.uv, n = g.attributes.position.count, c = (col && col.isColor ? col.clone() : new Col(col)).multiplyScalar(k == null ? 1 : k), ca = new Float32Array(n * 3), pad = 3 / 1024;
      for (let i = 0; i < n; i++) { uv.setXY(i, t[0] / 1024 + pad + uv.getX(i) * (t[2] / 1024 - 2 * pad), 1 - (t[1] + t[3]) / 1024 + pad + uv.getY(i) * (t[3] / 1024 - 2 * pad)); ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); g.applyMatrix4(X(G, x, y, z, w, h, 1, ry, rx)); atlasList.push(g);
    }
    const floorDecal = (tile, col, G, x, z, w, d, ry, k, y) => decal(tile, col, G, x, y == null ? 0.022 : y, z, w, d, ry, -Math.PI / 2, k);
    // roundRect is missing on iOS before 16 (and older Chrome): the same path drawn with arcTo there
    const rrect = (g, x, y, w, h, r) => { if (typeof g.roundRect === 'function') return g.roundRect(x, y, w, h, r);
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    function paintAtlas() {
      const S = phone ? 512 : 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.setTransform(S / 1024, 0, 0, S / 1024, 0, 0);
      g.lineJoin = 'round'; g.lineCap = 'round'; g.textBaseline = 'middle';
      [[0, true], [176, false]].forEach((r) => { const y = r[0], up = r[1], col = up ? '#34d399' : '#f87171';
        g.fillStyle = 'rgba(40,60,140,0.30)'; g.beginPath(); rrect(g, 8, y + 8, 1008, 160, 24); g.fill(); g.strokeStyle = col; g.lineWidth = 7; g.stroke();
        g.fillStyle = col; g.beginPath(); if (up) { g.moveTo(92, y + 44); g.lineTo(140, y + 130); g.lineTo(44, y + 130); } else { g.moveTo(92, y + 134); g.lineTo(140, y + 48); g.lineTo(44, y + 48); } g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.font = '800 104px ' + FONT; g.letterSpacing = '6px'; g.fillText(up ? '牛市' : '熊市', 176, y + 92);
        g.font = '800 74px ' + FONT; g.letterSpacing = '4px'; g.fillText(up ? 'BULL MARKET' : 'BEAR MARKET', 428, y + 94, 556); g.letterSpacing = '0px'; });
      g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = 'italic 800 60px ' + FONT; g.letterSpacing = '6px'; g.fillText('BULL & BEAR PLAZA · 牛熊广场', 512, 352 + 66, 980); g.letterSpacing = '0px';
      const at = (t, f) => { g.save(); g.translate(TILE[t][0], TILE[t][1]); g.beginPath(); g.rect(4, 4, 248, 248); g.clip(); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 5; f(); g.restore(); };
      const circle = (x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, 6.2832); if (fill) g.fill(); else g.stroke(); };
      at('pool', () => { const gr = g.createRadialGradient(128, 128, 0, 128, 128, 122); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(4, 4, 248, 248); });
      const medal = () => { g.lineWidth = 5; circle(128, 128, 116); g.globalAlpha = 0.4; g.lineWidth = 2; circle(128, 128, 104); g.globalAlpha = 1; g.lineWidth = 5; };
      at('gBull', () => { medal();
        [1, -1].forEach((s) => { g.beginPath(); g.moveTo(128 - s * 34, 106); g.quadraticCurveTo(128 - s * 84, 106, 128 - s * 76, 46); g.quadraticCurveTo(128 - s * 62, 86, 128 - s * 30, 90); g.closePath(); g.fill();
          g.beginPath(); g.moveTo(128 - s * 38, 110); g.lineTo(128 - s * 64, 122); g.lineTo(128 - s * 38, 126); g.stroke(); g.beginPath(); g.moveTo(128 - s * 22, 126); g.lineTo(128 - s * 11, 131); g.stroke(); circle(128 - s * 12, 170, 4, true); });
        g.beginPath(); g.moveTo(92, 100); g.quadraticCurveTo(128, 86, 164, 100); g.lineTo(156, 152); g.quadraticCurveTo(150, 188, 128, 190); g.quadraticCurveTo(106, 188, 100, 152); g.closePath(); g.stroke(); });
      at('gBear', () => { medal(); circle(86, 92, 20); circle(170, 92, 20); g.save(); g.globalCompositeOperation = 'destination-out'; circle(128, 136, 56, true); g.restore(); circle(128, 136, 56);
        g.beginPath(); g.ellipse(128, 156, 24, 18, 0, 0, 6.2832); g.stroke(); g.beginPath(); g.ellipse(128, 148, 9, 6, 0, 0, 6.2832); g.fill(); circle(108, 124, 4.5, true); circle(148, 124, 4.5, true); g.beginPath(); g.moveTo(128, 154); g.lineTo(128, 164); g.stroke(); });
      at('reticle', () => { g.lineWidth = 3; circle(128, 128, 116); g.globalAlpha = 0.7; g.setLineDash([10, 12]); circle(128, 128, 88); g.setLineDash([]); g.globalAlpha = 0.5; circle(128, 128, 52); g.globalAlpha = 1;
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); g.lineTo(128 + Math.cos(a) * 122, 128 + Math.sin(a) * 122); g.stroke(); } circle(128, 128, 6, true); });
      at('hex', () => { g.lineWidth = 2.5; g.globalAlpha = 0.85; const R = 26; for (let r = -1; r < 7; r++) for (let q = -1; q < 7; q++) { const x = q * R * 1.5, y = r * R * 1.732 + (q % 2 ? R * 0.866 : 0); g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * R, y + Math.sin(a) * R); } g.closePath(); g.stroke(); }
        g.globalCompositeOperation = 'destination-in'; const gr = g.createRadialGradient(128, 128, 20, 128, 128, 124); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); });
      [['chevUp', 1], ['chevDown', -1]].forEach((r) => at(r[0], () => { g.lineWidth = 16; for (let i = 0; i < 3; i++) { g.globalAlpha = 1 - i * 0.3; const y = 128 + r[1] * (58 - i * 62); g.beginPath(); g.moveTo(58, y + r[1] * 30); g.lineTo(128, y - r[1] * 26); g.lineTo(198, y + r[1] * 30); g.stroke(); } }));
      at('frame', () => { g.globalAlpha = 0.16; g.fillRect(14, 14, 228, 228); g.globalAlpha = 0.55; g.lineWidth = 2; g.strokeRect(14, 14, 228, 228); g.globalAlpha = 1; g.lineWidth = 6; [[14, 14, 1, 1], [242, 14, -1, 1], [14, 242, 1, -1], [242, 242, -1, -1]].forEach((q) => { g.beginPath(); g.moveTo(q[0] + q[2] * 44, q[1]); g.lineTo(q[0], q[1]); g.lineTo(q[0], q[1] + q[3] * 44); g.stroke(); }); });
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = phone ? 2 : 8; return t;
    }

    /* ---- furniture and fittings (local origin on the floor; G places them) */
    function plant(G, x, z, k) { k = k || 1; const g = X(G, x, 0, z, k);
      add('top', 0xe9e5dd, G_('pot' + SEG, () => new THREE.CylinderGeometry(0.55, 0.42, 0.9, phone ? 8 : 12)), X(g, 0, 0.45, 0));
      (phone ? [[0, 1.75, 0, 0.8], [0.1, 2.55, 0.05, 0.55]] : [[0, 1.6, 0, 0.75], [0.35, 2.2, 0.2, 0.55], [-0.3, 2.3, -0.15, 0.5], [0.05, 2.75, 0, 0.42]]).forEach((q) => blob('leaf', 0x3f8b4c, g, q[0], q[1], q[2], q[3])); shade(g, 0, 0, 2, 2, 0.45); }
    function shrub(G, x, y, z, s) { blob('leaf', 0x2f7743, G, x, y + 0.34 * s, z, 0.46 * s, 0.38 * s, 0.46 * s, 0); if (!phone) blob('leaf', 0x3a8a50, G, x + 0.2 * s, y + 0.52 * s, z + 0.1 * s, 0.28 * s, 0.26 * s, 0.28 * s, 0); }
    function tree(G, x, y, z, s) { disc('steel', 0x3a2f2a, G, x, y + 0.8 * s, z, 0.08 * s, 1.6 * s, null, 6); [[0, 2.1, 0, 0.8], [0.42, 2.6, 0.2, 0.56], [-0.36, 2.7, -0.18, 0.52], [0.04, 3.15, 0, 0.44]].slice(0, phone ? 2 : 4).forEach((q) => blob('leaf', 0x3f8b4c, G, x + q[0] * s, y + q[1] * s, z + q[2] * s, q[3] * s)); }
    function bench(G, w, hex, back) {          // faces +z
      box('dark', DARK, G, 0, 0.15, 0, w - 0.3, 0.3, 0.5); box('seat', 0x2c2f3a, G, 0, 0.4, 0, w, 0.16, 0.72); if (back) box('seat', 0x2c2f3a, G, 0, 0.74, -0.3, w, 0.5, 0.12);
      box('glow', glowC(hex, 1.7), G, 0, 0.05, 0.27, w - 0.4, 0.04, 0.03); if (!phone) box('glow', glowC(hex, 1.2), G, 0, 0.05, -0.27, w - 0.4, 0.04, 0.03); shade(G, 0, 0, w + 1, 1.7); }
    function sofa(G, w, col, hex) {            // faces -z (toward a screen)
      box('dark', DARK, G, 0, 0.14, 0, w, 0.28, 0.95); box('seat', col, G, 0, 0.42, -0.06, w - 0.4, 0.22, 0.8); box('seat', col, G, 0, 0.66, 0.38, w, 0.66, 0.2);
      [-1, 1].forEach((s) => box('seat', col, G, s * (w / 2 - 0.13), 0.5, 0, 0.26, 0.46, 0.95)); box('glow', glowC(hex, 1.7), G, 0, 0.04, -0.49, w - 0.3, 0.04, 0.03); shade(G, 0, 0, w + 1.1, 2.1); }
    function armchair(G, x, z, ry, col, hex) { const g = X(G, x, 0, z, 1, 1, 1, ry);   // faces -z before ry
      box('dark', DARK, g, 0, 0.1, 0, 0.9, 0.2, 0.86); box('seat', col, g, 0, 0.36, -0.04, 0.66, 0.3, 0.7); box('seat', col, g, 0, 0.6, 0.34, 0.92, 0.72, 0.2); if (!phone) [-1, 1].forEach((s) => box('seat', col, g, s * 0.39, 0.48, -0.02, 0.15, 0.42, 0.78));
      box('glow', glowC(hex, 1.5), g, 0, 0.03, -0.44, 0.7, 0.04, 0.03); shade(g, 0, 0, 1.7, 1.7); }
    function holoTable(G, x, z, hex, glyph) { const g = X(G, x, 0, z);
      disc('dark', DARK, g, 0, 0.21, 0, 0.36, 0.42, null, phone ? 8 : 12, true); disc('top', 0xc9d0db, g, 0, 0.445, 0, 0.62, 0.05, null, phone ? 12 : 20); disc('glow', glowC(hex, 1.8), g, 0, 0.405, 0, 0.635, 0.03, null, phone ? 12 : 20, true);
      disc('holo', hex, g, 0, 0.82, 0, 0.44, 0.7, null, 16, true, 0.25, 0.13); if (glyph) decal(glyph, hex, g, 0, 0.92, 0, 0.74, 0.74, AZ, 0, 1.5); shade(g, 0, 0, 1.9, 1.9); }
    function rug(G, w, d, hex) { box('soft', mix(hex, NAVY, 0.86), G, 0, 0.016, 0, w, 0.03, d); const c = glowC(hex, 0.95), i = 0.16;
      inlay(c, G, 0, -d / 2 + i, w - 2 * i, 0.04); inlay(c, G, 0, d / 2 - i, w - 2 * i, 0.04); inlay(c, G, -w / 2 + i, 0, 0.04, d - 2 * i); inlay(c, G, w / 2 - i, 0, 0.04, d - 2 * i); }
    function planter(G, w, d, hex, tall) { box('dark', DARK, G, 0, 0.25, 0, w, 0.5, d); box('soft', 0x1d2a22, G, 0, 0.505, 0, w - 0.14, 0.03, d - 0.14);
      const c = glowC(hex, 1.6); box('glow', c, G, 0, 0.05, d / 2 + 0.01, w, 0.045, 0.02); box('glow', c, G, w / 2 + 0.01, 0.05, 0, 0.02, 0.045, d); if (!phone) { box('glow', c, G, 0, 0.05, -d / 2 - 0.01, w, 0.045, 0.02); box('glow', c, G, -w / 2 - 0.01, 0.05, 0, 0.02, 0.045, d); }
      const long = Math.max(w, d), n = Math.max(1, Math.round(long / (phone ? 1.6 : 0.95))), alongX = w >= d;
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n - 0.5, px = alongX ? t * (w - 0.5) : 0, pz = alongX ? 0 : t * (d - 0.5); if (tall && i === Math.floor(n / 2)) tree(G, px, 0.5, pz, 0.92); else shrub(G, px, 0.5, pz, 0.9 + ((i * 37) % 5) * 0.05); }
      shade(G, 0, 0, w + 1.2, d + 1.2, 0.45); }
    function pylon(G, H, hex) { box('dark', DARK, G, 0, 0.04, 0, 0.95, 0.08, 0.95); box('dark', 0x1b1e26, G, 0, H / 2, 0, 0.42, H, 0.42); const c = glowC(hex, 1.9);
      [[0, 0.215, 0.07, 0.02], [0.215, 0, 0.02, 0.07]].concat(phone ? [] : [[0, -0.215, 0.07, 0.02], [-0.215, 0, 0.02, 0.07]]).forEach((q) => box('glow', c, G, q[0], H / 2 + 0.15, q[1], q[2], H - 0.9, q[3]));
      box('glow', glowC(hex, 2.2), G, 0, H + 0.03, 0, 0.48, 0.06, 0.48); sheet(glowC(hex, 1.1), G, 0.86, H / 2 + 0.2, 0, 1.2, H - 1.4, 0, 0.42, true);
      box('glow', c, G, 0.86, H - 0.48, 0, 1.24, 0.035, 0.03); box('glow', c, G, 0.86, 0.9, 0, 1.24, 0.035, 0.03); shade(G, 0.3, 0, 2.6, 1.8, 0.4); }
    function bollard(G, x, z, hex) { disc('steel', 0x22252d, G, x, 0.36, z, 0.11, 0.72, null, 6, true); disc('glow', glowC(hex, 2), G, x, 0.76, z, 0.125, 0.08, null, 6); if (!phone) shade(G, x, z, 0.9, 0.9, 0.4); }
    function globe(G, r, hex) { const cy = 0.75 + r;
      disc('metal', 0x30343c, G, 0, 0.15, 0, r * 0.85, 0.3, null, SEG, false, 0.88); torus(glowC(hex, 2.2), G, 0, 0.31, 0, r * 0.62, 0.05, 0, Math.PI / 2); disc('holo', hex, G, 0, 0.3 + (cy - r * 0.6 - 0.3) / 2, 0, r * 0.9, cy - r * 0.6 - 0.3, null, 20, true, 0.45, 0.09);
      const c = glowC(hex, 1.5), t = Math.max(0.02, r * 0.018); [0, 1, 2].slice(0, phone ? 2 : 3).forEach((i) => torus(c, G, 0, cy, 0, r, t, i * Math.PI / (phone ? 2 : 3)));
      torus(glowC(hex, 2), G, 0, cy, 0, r, t * 1.3, 0, Math.PI / 2); if (!phone) [-0.5, 0.5].forEach((s) => torus(c, G, 0, cy + s * r, 0, r * 0.866, t, 0, Math.PI / 2));
      blob('glow', glowC(hex, 2.4), G, 0, cy, 0, r * 0.16, null, null, 0); decal('hex', hex, G, 0, cy, 0, r * 1.5, r * 1.5, AZ, 0, 0.8); shade(G, 0, 0, r * 2.6, r * 2.6, 0.45); }

    /* ================================================================ 4) the statues: faceted metal, lofted ring by ring */
    // rings: [x, y, z, half-width, half-height up, half-height down]; the section stands across the path, 'side' gives its width axis
    function loft(rings, n, o) {
      o = o || {}; const S0 = new V3().fromArray(o.side || [0, 0, 1]), e = o.sq || 1, P = [], C = [], T = new V3(), S = new V3(), U = new V3(), pos = [], nb = new V3(), g1 = new V3(), g2 = new V3();
      for (let i = 0; i < rings.length; i++) { const r = rings[i], c = new V3(r[0], r[1], r[2]), a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
        T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); U.crossVectors(S0, T); if (U.lengthSq() < 1e-6) U.set(0, 1, 0); U.normalize(); S.crossVectors(T, U).normalize();
        const w = r[3], up = r[4] == null ? w : r[4], dn = r[5] == null ? up : r[5], ph = i % 2 ? 0.5 : 0, row = [];
        for (let k = 0; k < n; k++) { const th = 2 * Math.PI * (k + ph) / n, cs = Math.cos(th), sn = Math.sin(th); row.push(new V3().copy(c).addScaledVector(S, w * Math.sign(cs) * Math.pow(Math.abs(cs), e)).addScaledVector(U, (sn >= 0 ? up : dn) * Math.sign(sn) * Math.pow(Math.abs(sn), e))); }
        P.push(row); C.push(c); }
      const tri = (a, b, c, ref) => { nb.crossVectors(g1.subVectors(b, a), g2.subVectors(c, a)); g1.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(ref); const f = nb.dot(g1) < 0; pos.push(a.x, a.y, a.z); if (f) pos.push(c.x, c.y, c.z, b.x, b.y, b.z); else pos.push(b.x, b.y, b.z, c.x, c.y, c.z); };
      for (let i = 0; i + 1 < P.length; i++) { const ref = new V3().addVectors(C[i], C[i + 1]).multiplyScalar(0.5), odd = i % 2;
        for (let k = 0; k < n; k++) { const a0 = P[i][k], a1 = P[i][(k + 1) % n], b0 = P[i + 1][k], b1 = P[i + 1][(k + 1) % n]; if (!odd) { tri(a0, a1, b0, ref); tri(a1, b1, b0, ref); } else { tri(a0, b1, b0, ref); tri(a0, a1, b1, ref); } } }
      [[0, 1], [P.length - 1, P.length - 2]].forEach((q) => { for (let k = 0; k < n; k++) tri(C[q[0]], P[q[0]][k], P[q[0]][(k + 1) % n], C[q[1]]); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
    }
    const NB = phone ? 8 : 12, NLEG = phone ? 6 : 8, NS = phone ? 5 : 6;
    function bull(G, col) {                    // head toward +x, hooves on y 0; about 6.7 long, 3.6 to the hump, 4.5 to the tail tip
      const m = (g) => add('metal', col, g, G, 1, true), b = (x, y, z, sx, sy, sz) => blob('metal', col, G, x, y, z, sx, sy, sz, phone ? 0 : 1, true);
      m(loft([[-2.55, 2.3, 0, 0.28, 0.32, 0.38], [-2.28, 2.32, 0, 0.74, 0.66, 0.76], [-1.6, 2.3, 0, 0.9, 0.74, 0.88], [-0.75, 2.22, 0, 0.8, 0.7, 0.72], [0.1, 2.28, 0, 0.96, 0.86, 0.92], [0.92, 2.46, 0, 1.12, 1.14, 1.14], [1.58, 2.64, 0, 1.0, 1.02, 1.08],
        [2.18, 2.54, 0, 0.74, 0.78, 0.86], [2.7, 2.24, 0, 0.6, 0.6, 0.6], [3.1, 1.88, 0, 0.5, 0.46, 0.44], [3.44, 1.54, 0, 0.38, 0.34, 0.32], [3.66, 1.33, 0, 0.32, 0.26, 0.25]], NB, { sq: 0.85 }));
      [1, -1].forEach((s) => { const fx = 0.16 * s, hx = -0.2 * s;
        m(loft([[2.6, 2.6, 0.4 * s, 0.17], [2.62, 2.86, 0.9 * s, 0.155], [2.84, 3.22, 1.18 * s, 0.115], [3.2, 3.6, 1.12 * s, 0.065], [3.5, 3.9, 0.92 * s, 0.015]], NS, { side: [1, 0, 0] }));          // horn: out, then up and forward
        b(2.42, 2.5, 0.74 * s, 0.16, 0.2, 0.34);                                                                                                                                                  // ear
        m(loft([[1.12 + fx, 1.8, 0.62 * s, 0.46, 0.42], [1.28 + fx, 1.25, 0.64 * s, 0.3, 0.31], [1.52 + fx, 0.72, 0.64 * s, 0.2, 0.21], [1.48 + fx, 0.27, 0.64 * s, 0.155, 0.16], [1.52 + fx, 0.17, 0.64 * s, 0.22, 0.23], [1.6 + fx, 0, 0.64 * s, 0.24, 0.26]], NLEG));   // front leg, braced
        m(loft([[-1.55 + hx, 1.9, 0.58 * s, 0.52, 0.56], [-1.25 + hx, 1.25, 0.6 * s, 0.34, 0.38], [-1.95 + hx, 0.78, 0.6 * s, 0.19, 0.21], [-1.85 + hx, 0.27, 0.6 * s, 0.15, 0.16], [-1.82 + hx, 0.16, 0.6 * s, 0.21, 0.22], [-1.74 + hx, 0, 0.6 * s, 0.23, 0.25]], NLEG));  // hind leg, hock bent back
        b(1.0, 2.15, 0.78 * s, 0.78, 0.95, 0.42); b(-1.55, 2.05, 0.66 * s, 0.85, 0.95, 0.4); });                                                                                                   // shoulder and haunch
      b(1.45, 1.72, 0, 0.62, 0.62, 0.74);                                                                                                                                                           // chest
      m(loft([[-2.5, 2.7, 0, 0.1], [-2.95, 3.2, 0.04, 0.085], [-3.08, 3.8, 0.18, 0.07], [-2.8, 4.28, 0.38, 0.06], [-2.35, 4.45, 0.52, 0.05]], 5)); b(-2.1, 4.44, 0.6, 0.32, 0.15, 0.15);            // tail, whipped up
    }
    function bear(G, col) {                    // rearing, head toward +x, one paw high to strike down; about 6.3 tall to the claws, 5.6 to the ears
      const m = (g) => add('metal', col, g, G, 1, true), b = (x, y, z, sx, sy, sz) => blob('metal', col, G, x, y, z, sx, sy, sz, phone ? 0 : 1, true);
      m(loft([[-0.12, 0.95, 0, 0.5, 0.46, 0.42], [-0.14, 1.42, 0, 1.1, 0.96, 0.94], [-0.05, 2.15, 0, 1.24, 1.02, 1.22], [0.1, 2.95, 0, 1.16, 1.0, 1.06], [0.28, 3.66, 0, 1.06, 1.0, 0.84], [0.46, 4.18, 0, 0.78, 0.8, 0.62], [0.6, 4.5, 0, 0.5, 0.5, 0.42]], NB, { sq: 0.9 }));   // torso: hips, belly, chest
      b(-0.3, 3.85, 0, 0.72, 0.62, 0.86);                                                                                                                                                              // the hump behind the neck
      m(loft([[0.08, 4.66, 0, 0.44, 0.44, 0.44], [0.48, 4.8, 0, 0.76, 0.68, 0.68], [0.96, 4.76, 0, 0.7, 0.6, 0.64], [1.32, 4.58, 0, 0.42, 0.3, 0.4], [1.76, 4.46, 0, 0.3, 0.22, 0.28], [1.95, 4.43, 0, 0.2, 0.15, 0.18]], phone ? 8 : 10)); b(1.98, 4.5, 0, 0.13, 0.12, 0.13);   // broad skull, long muzzle, nose
      [1, -1].forEach((s) => { b(0.42, 5.36, 0.56 * s, 0.13, 0.3, 0.3);                                                                                                                                 // round ear
        m(loft([[-0.12, 1.6, 0.6 * s, 0.6, 0.62], [0.14, 0.9, 0.62 * s, 0.5, 0.52], [0.02, 0.3, 0.62 * s, 0.4, 0.42], [0.04, 0.05, 0.62 * s, 0.38, 0.42]], NLEG)); b(0.46, 0.17, 0.62 * s, 0.78, 0.2, 0.44); });   // short thick leg, flat foot
      const claws = (x, y, z, dx, dy) => { for (let i = 0; i < (phone ? 3 : 4); i++) add('metal', col, G_('claw', () => new THREE.ConeGeometry(0.065, 0.52, 5)), X(G, x, y, z + (i - (phone ? 1 : 1.5)) * 0.18, 1, 1, 1, 0, 0, Math.atan2(-dx, dy)), 1, true); };
      m(loft([[0.24, 3.8, 0.94, 0.46], [0.52, 4.72, 1.52, 0.36], [1.0, 5.56, 1.62, 0.29], [1.22, 5.86, 1.6, 0.27]], NLEG)); b(1.36, 6.0, 1.58, 0.38, 0.32, 0.38); claws(1.68, 5.9, 1.58, 0.8, -0.6);      // the striking paw, clear above the head
      m(loft([[0.36, 3.7, -0.94, 0.46], [1.06, 3.14, -1.26, 0.34], [1.7, 3.28, -1.1, 0.28], [1.92, 3.36, -1.06, 0.26]], NLEG)); b(2.06, 3.42, -1.04, 0.35, 0.3, 0.35); claws(2.34, 3.3, -1.04, 0.85, -0.5);   // the reaching paw
      b(-1.08, 1.5, 0, 0.24, 0.24, 0.24);
    }
    const PH = 1.37;
    function plinth(x, z, yaw, a, b, hex) { const G = X(null, x, 0, z, 1, 1, 1, yaw), s = phone ? 24 : 48, c = glowC(hex, 1.9);
      disc('dark', 0x1b1e26, G, 0, 0.175, 0, a + 0.5, 0.35, b + 0.5, s); disc('glow', c, G, 0, 0.36, 0, a + 0.52, 0.05, b + 0.52, s, true); disc('dark', DARK, G, 0, 0.8, 0, a, 0.9, b, s);
      if (has('scan')) { const g = new THREE.CylinderGeometry(1, 1, 1, s, 1, true), uv = g.attributes.uv, rep = Math.max(2, Math.round((a + b) * 3.14 / 2.4)); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep); add('scan', glowC(hex, 1.2), g, X(G, 0, 0.8, 0, a + 0.02, 0.86, b + 0.02), 0.6); }
      disc('glow', c, G, 0, 1.25, 0, a + 0.03, 0.05, b + 0.03, s, true); disc('dark', 0x1b1e26, G, 0, 1.31, 0, a - 0.12, 0.12, b - 0.12, s); shade(G, 0, 0, 2 * a + 3.2, 2 * b + 3.2, 0.5); }

    /* ================================================================ 5) the Bull & Bear plaza: the biggest open floor on the ground level */
    const camX = Math.sin(AZ), camZ = Math.cos(AZ), viewPts = {}; let plaza = null;
    (function buildPlaza() {
      const R = largest(0, ALL, null, 11, 8); if (!R) { report.skipped.push('Bull & Bear plaza: no open floor of 11 × 8 m on the ground level'); return; }
      const W = R.x1 - R.x0, D = R.z1 - R.z0, wide = W >= D, ext = (a, b, yaw, dx, dz) => { const c = Math.cos(yaw) * dx - Math.sin(yaw) * dz, s = Math.sin(yaw) * dx + Math.cos(yaw) * dz; return Math.sqrt(a * a * c * c + b * b * s * s); };
      const B = wide ? { x: R.x0 + 0.29 * W, z: R.z0 + 0.6 * D } : { x: R.x0 + 0.4 * W, z: R.z0 + 0.71 * D }, E = wide ? { x: R.x0 + 0.735 * W, z: R.z0 + 0.4 * D } : { x: R.x0 + 0.6 * W, z: R.z0 + 0.29 * D };
      const dist = Math.hypot(E.x - B.x, E.z - B.z), fb = { x: (E.x - B.x) / dist, z: (E.z - B.z) / dist };
      // the bull charges at the bear; the bear is turned part-way to the camera so its face and raised paw read in the default view
      let fe = { x: -fb.x, z: -fb.z }; { const cr = fe.x * camZ - fe.z * camX, ang = Math.min(0.8, Math.abs(Math.atan2(cr, fe.x * camX + fe.z * camZ))) * Math.sign(cr), c = Math.cos(ang), s = Math.sin(ang); fe = { x: fe.x * c - fe.z * s, z: fe.x * s + fe.z * c }; }
      const yawB = Math.atan2(-fb.z, fb.x), yawE = Math.atan2(-fe.z, fe.x), KE = 0.82;
      let k = Math.max(0.7, Math.min(1.9, (wide ? W : D) / 19, (wide ? D : W) / 9.6)), ok = false, aB, bB, aE, bE, boxB, boxE;
      const inR = (a) => a.x0 >= R.x0 + 0.4 && a.x1 <= R.x1 - 0.4 && a.z0 >= R.z0 + 0.4 && a.z1 <= R.z1 - 0.4, hit = (a, b, g) => a.x0 < b.x1 + g && a.x1 > b.x0 - g && a.z0 < b.z1 + g && a.z1 > b.z0 - g;
      function stand(nom, hx, hz, h, other) {      // the free spot nearest the nominal one: clear floor, nothing overhead, no screen or desk hidden
        let best = null, bd = 1e9; for (let dz = -6; dz <= 6; dz += 1.5) for (let dx = -Math.ceil(W); dx <= W; dx += 1) { const d = Math.abs(dx) + Math.abs(dz) * 1.5; if (d >= bd) continue; const a = sq(nom.x + dx, nom.z + dz, hx, hz);
          if (!inR(a) || (other && (hit(a, other, 1.2) || (a.x0 + a.x1 - a.z0 - a.z1) <= (other.x0 + other.x1 - other.z0 - other.z1))) || typeof can(a, h) !== 'number') continue; bd = d; best = a; }
        return best; }
      for (let t = 0; t < 12 && !ok; t++, k *= 0.93) {
        aB = 4.0 * k; bB = 1.8 * k; aE = 2.5 * k * KE; bE = 2.2 * k * KE;
        boxB = stand(B, ext(aB + 0.5, bB + 0.5, yawB, 1, 0), ext(aB + 0.5, bB + 0.5, yawB, 0, 1), PH + 4.5 * k, null);
        boxE = boxB && stand(E, ext(aE + 0.5, bE + 0.5, yawE, 1, 0), ext(aE + 0.5, bE + 0.5, yawE, 0, 1), PH + 6.4 * k * KE, boxB);
        if (boxB && boxE) { ok = true; break; }
      }
      if (!ok) { report.skipped.push('Bull & Bear statues: no place on the open floor where they hide no screen'); return; }
      B.x = (boxB.x0 + boxB.x1) / 2; B.z = (boxB.z0 + boxB.z1) / 2; E.x = (boxE.x0 + boxE.x1) / 2; E.z = (boxE.z0 + boxE.z1) / 2;
      take('BULL 牛市 statue on its plinth', boxB, PH + 4.5 * k, { pad: 0.8 }); take('BEAR 熊市 statue on its plinth', boxE, PH + 6.4 * k * KE, { pad: 0.8 });
      const hero = (a, y0, y1) => { for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) for (let q = 0; q <= 2; q++) seeHero.push(new V3(a.x0 + (a.x1 - a.x0) * (0.2 + 0.3 * i), y0 + (y1 - y0) * q / 2, a.z0 + (a.z1 - a.z0) * (0.2 + 0.3 * j))); };
      plaza = { x0: R.x0, x1: R.x1, z0: R.z0, z1: R.z1, k: +k.toFixed(2), bull: [+B.x.toFixed(1), +B.z.toFixed(1)], bear: [+E.x.toFixed(1), +E.z.toFixed(1)], bullH: +(PH + 3.9 * k).toFixed(1), bearH: +(PH + 6.3 * k * KE).toFixed(1) };
      // the bottom bar and legend lie over the canvas: a point in front of the plaza keeps the plaques clear of them
      viewPts.g = [new V3(R.x1, 0, R.z0), new V3(R.x1 + 4, 0, R.z1 + 4), new V3(E.x, PH + 6.6 * k * KE, E.z), new V3(B.x, PH + 4.6 * k, B.z)];
      viewPts.plaza = [new V3(R.x0, 0, R.z0), new V3(R.x1, 0, R.z0), new V3(R.x0, 0, R.z1), new V3(R.x1 + 7, 0, R.z1 + 7), new V3(E.x, PH + 7.3 * k * KE, E.z), new V3(B.x, PH + 5.4 * k, B.z)];
      const WARM = 0xffe3ad;
      [{ p: B, yaw: yawB, a: aB, b: bB, k: k, hex: UP, col: GOLD, top: 3.9, make: bull, off: -0.3, tile: 'bull', glyph: 'gBull', chev: 'chevUp' }, { p: E, yaw: yawE, a: aE, b: bE, k: k * KE, hex: DOWN, col: BRONZE, top: 6.3, make: bear, off: -0.45, tile: 'bear', glyph: 'gBear', chev: 'chevDown' }].forEach((s) => {
        const x = s.p.x, z = s.p.z, ks = s.k; plinth(x, z, s.yaw, s.a, s.b, s.hex); s.make(X(X(null, x, PH, z, ks, ks, ks, s.yaw), s.off, 0, 0), s.col);
        const alongCam = ext(s.a, s.b, s.yaw, camX, camZ), across = ext(s.a, s.b, s.yaw, camZ, -camX), topY = PH + s.top * ks;
        // the light: a pool on the floor, a shaft from a halo above. Kept below any screen's line of sight.
        floorDecal('pool', WARM, null, x, z, (s.a + 3.4) * 2.1, (s.b + 3.4) * 2.1, s.yaw, 0.5);
        const rH = 1.25 * ks, rB = Math.max(s.a, s.b) * 0.82; let haloY = 0;
        [1.7, 1.1, 0.6, 0.25].some((q) => { const hy = topY + q * ks; if (hides(sq(x, z, rH + 0.2), topY, hy + 0.3, false)) return false; haloY = hy; return true; });
        if (haloY) { torus(glowC(WARM, 2.2), null, x, haloY, z, rH, 0.06 * ks, 0, Math.PI / 2); torus(glowC(s.hex, 1.8), null, x, haloY + 0.22 * ks, z, rH * 0.72, 0.035 * ks, 0, Math.PI / 2);
          add('holo', WARM, new THREE.CylinderGeometry(rH, rB, haloY - PH, phone ? 20 : 36, 1, true), X(null, x, (haloY + PH) / 2, z), 0.05); add('holo', WARM, new THREE.CylinderGeometry(rH * 0.55, rB * 0.6, haloY - PH, phone ? 16 : 28, 1, true), X(null, x, (haloY + PH) / 2, z), 0.05); }
        else report.skipped.push(s.tile + ' light shaft: would cross a screen');
        // the holo panel behind (away from the camera): the statue reads as a dark-edged silhouette against its own colour
        const bd = alongCam + 1.5 * ks, bx = x - camX * bd, bz = z - camZ * bd, pw = Math.max(4.2 * ks, across * 1.7), hw = pw * 0.36 + 0.3, back = sq(bx, bz, hw); let ph = 0;
        [topY + 0.9 * ks - 0.5, topY * 0.72, topY * 0.5].some((h) => { if (typeof can(back, h + 0.6, { mask: OBST | WALK | EDGE }) === 'number') { ph = h; return true; } return false; });
        if (ph) { const Gp = X(null, bx, 0, bz, 1, 1, 1, AZ);
          sheet(glowC(s.hex, 1.0), Gp, 0, 0.5 + ph / 2, 0, pw, ph, 0, 0.5); const c = glowC(s.hex, 2.0); box('glow', c, Gp, 0, 0.5 + ph, 0, pw + 0.1, 0.06, 0.05); box('glow', c, Gp, 0, 0.5, 0, pw + 0.1, 0.06, 0.05);
          [-1, 1].forEach((q) => { box('dark', 0x1b1e26, Gp, q * (pw / 2 + 0.12), (ph + 0.9) / 2, 0, 0.2, ph + 0.9, 0.2); box('glow', c, Gp, q * (pw / 2 + 0.12), (ph + 0.9) / 2 + 0.2, 0.105, 0.05, ph, 0.02); });
          decal(s.glyph, s.hex, Gp, -pw / 2 + 1.25 * ks, 0.5 + ph - 1.25 * ks, 0.03, 1.9 * ks, 1.9 * ks, 0, 0, 1.6); decal(s.chev, s.hex, Gp, pw / 2 - 1.1 * ks, 0.5 + ph - 1.2 * ks, 0.03, 1.5 * ks, 1.5 * ks, 0, 0, 1.3);
          mark(back, USED | FOOT); report.placed.push(s.tile + ' holo panel'); report.items.push({ name: s.tile + ' holo panel', box: [back.x0, 0, back.z0, back.x1, ph + 0.6, back.z1].map((v) => +v.toFixed(2)) }); }
        else report.skipped.push(s.tile + ' holo panel: no free floor behind the statue, or it would hide a screen');
        // the lit plaque, on a slanted stand toward the camera: shape (▲ or ▼), word, colour
        const pd = alongCam + 1.25 + 0.5 * k, px = x + camX * pd, pz = z + camZ * pd, w = 3.3 * k, hh = w * 176 / 1024, st = sq(px, pz, w * 0.36 + 0.2);
        if (take(s.tile + ' plaque', st, 1.3, { mask: OBST | WALK | EDGE })) { const Gs = X(null, px, 0, pz, 1, 1, 1, AZ), tilt = -0.62, Gt = X(Gs, 0, 0.78, 0, 1, 1, 1, 0, tilt);
          box('dark', 0x14161d, Gt, 0, 0, 0, w + 0.3, hh + 0.3, 0.12); decal(s.tile, 0xffffff, Gt, 0, 0, 0.07, w, hh, 0, 0, 1.25); box('glow', glowC(s.hex, 2), Gt, 0, -hh / 2 - 0.13, 0.07, w + 0.3, 0.04, 0.03);
          [-1, 1].forEach((q) => box('dark', DARK, Gs, q * (w / 2 - 0.4), 0.36, -0.14, 0.14, 0.72, 0.14)); shade(Gs, 0, 0, w + 1.2, 2.2, 0.42); }
      });
      // the floor between them: a medallion split green toward the bull and red toward the bear, an arena line, the plaza's name
      const C = { x: (B.x + E.x) / 2, z: (B.z + E.z) / 2 }, rM = Math.max(1.5, Math.min(3.2, (dist - aB - aE) * 0.42)), aTo = Math.atan2(-(B.z - C.z), B.x - C.x);
      ring(glowC(ICE, 1.5), null, C.x, C.z, rM - 0.07, rM); ring(glowC(UP, 1.7), null, C.x, C.z, rM + 0.28, rM + 0.42, aTo - 1.25, 2.5); ring(glowC(DOWN, 1.7), null, C.x, C.z, rM + 0.28, rM + 0.42, aTo + Math.PI - 1.25, 2.5);
      floorDecal('reticle', ICE, null, C.x, C.z, rM * 1.7, rM * 1.7, 0, 0.9); for (let i = 0; i < (phone ? 12 : 24); i++) { const a = i * Math.PI * 2 / (phone ? 12 : 24); inlay(glowC(ICE, i % 2 ? 0.7 : 1.3), null, C.x + Math.cos(a) * (rM + 0.85), C.z + Math.sin(a) * (rM + 0.85), i % 2 ? 0.22 : 0.4, 0.05, -a); }
      mark(sq(C.x, C.z, rM + 1.1), USED | FOOT);
      const ln = glowC(SLAB, 1.0), i0 = 0.45; inlay(ln, null, (R.x0 + R.x1) / 2, R.z0 + i0, W - 2 * i0, 0.05); inlay(ln, null, (R.x0 + R.x1) / 2, R.z1 - i0, W - 2 * i0, 0.05); inlay(ln, null, R.x0 + i0, (R.z0 + R.z1) / 2, 0.05, D - 2 * i0); inlay(ln, null, R.x1 - i0, (R.z0 + R.z1) / 2, 0.05, D - 2 * i0);
      [[R.x0, R.z0, 1, 1], [R.x1, R.z0, -1, 1], [R.x0, R.z1, 1, -1], [R.x1, R.z1, -1, -1]].forEach((q) => { const c = glowC(ICE, 1.9); inlay(c, null, q[0] + q[2] * (i0 + 1.1), q[1] + q[3] * i0, 2.2, 0.1); inlay(c, null, q[0] + q[2] * i0, q[1] + q[3] * (i0 + 1.1), 0.1, 2.2); });
      const lw = Math.min(W * 0.46, 15); floorDecal('label', SLAB, null, (R.x0 + R.x1) / 2, R.z1 - 1.5, lw, lw / 8, 0, 1.15); mark({ x0: (R.x0 + R.x1) / 2 - lw / 2, x1: (R.x0 + R.x1) / 2 + lw / 2, z0: R.z1 - 2.4, z1: R.z1 - 0.6 }, USED);
      // pylons at the corners, benches along the front, planters at the ends: each only where it fits and hides nothing
      [[R.x0 + 1.5, R.z0 + 1.5, UP], [R.x1 - 2.3, R.z0 + 1.5, DOWN], [R.x0 + 1.5, R.z1 - 1.5, UP], [R.x1 - 2.3, R.z1 - 1.5, DOWN]].slice(0, phone ? 2 : 4).forEach((q, i) => { const a = { x0: q[0] - 0.5, x1: q[0] + 1.5, z0: q[1] - 0.5, z1: q[1] + 0.5 }, H = 5.2; if (take('plaza pylon', a, H + 0.1, { quiet: false })) pylon(X(null, q[0], 0, q[1]), H, q[2]); });
      [0.2, 0.8].forEach((t, i) => { const x = R.x0 + W * t, z = R.z1 - 1.5; if (take('plaza bench', { x0: x - 1.5, x1: x + 1.5, z0: z - 0.5, z1: z + 0.5 }, 0.95, { quiet: true })) bench(X(null, x, 0, z, 1, 1, 1, Math.PI), 2.8, i ? DOWN : UP, true); });
      [[R.x0 + W * 0.5, R.z0 + 1.2, 5.4, 1.1], [R.x0 + W * 0.08, R.z0 + D * 0.5, 1.1, 4.2], [R.x0 + W * 0.94, R.z0 + D * 0.62, 1.1, 4.2]].slice(0, phone ? 1 : 3).forEach((q) => { const a = sq(q[0], q[1], q[2] / 2, q[3] / 2); if (take('plaza planter', a, 1.1, { quiet: true })) planter(X(null, q[0], 0, q[1]), q[2], q[3], ICE, false); });
      hero(boxB, PH + 0.6, PH + 3.9 * k); hero(boxE, PH + 0.6, PH + 6.0 * k * KE);      // from here on, nothing may stand between the statues and a default camera
    })();

    tick('plaza');
    /* ================================================================ 6) a lounge in front of every screen, sized to the free floor there */
    const hexOfFloor = {};
    boards.forEach((b) => {
      if (b.n.z < 0.9) { report.skipped.push('lounge at a turned screen: only screens that face the front get one'); return; }
      const f = fidAt(b.x, b.z + 0.8); if (f <= 0 || roomFloor.has(f)) return; if (hexOfFloor[f] == null) hexOfFloor[f] = b.hex;
      const R = largest(f, ALL, { x0: b.x - b.w / 2 - 2.5, x1: b.x + b.w / 2 + 2.5, z0: b.z + 1.2, z1: b.z + 15 }, 4.4, 2.6); if (!R) { report.skipped.push('lounge at screen ' + b.kind + ': under 4.4 × 2.6 m free'); return; }
      const W = R.x1 - R.x0, D = R.z1 - R.z0, y = FL[f].y, big = W >= 5.6 && D >= 5.2, w = big ? 5.4 : Math.min(5.2, W - 0.2), d = big ? 4.8 : Math.min(2.8, D - 0.2);
      const x = Math.max(R.x0 + w / 2 + 0.1, Math.min(R.x1 - w / 2 - 0.1, b.x)), z = Math.max(R.z0 + d / 2 + 0.1, Math.min(R.z1 - d / 2 - 0.1, b.z + (big ? 6.2 : 5.2))), a = sq(x, z, w / 2, d / 2);
      if (!take('lounge at screen ' + b.kind, a, 1.0)) return; const G = X(null, x, y, z), col = mix(b.hex, 0x23252e, 0.72);
      rug(G, w, d, b.hex);
      if (big) { sofa(X(G, 0, 0, d / 2 - 0.75), 3.0, col, b.hex); armchair(G, -w / 2 + 0.85, -0.5, -Math.PI / 2 + 0.35, col, b.hex); armchair(G, w / 2 - 0.85, -0.5, Math.PI / 2 - 0.35, col, b.hex);
        const glyph = !phone && !hides(sq(x, z - 0.3, 0.5), y, y + 1.32, false) ? 'reticle' : null; holoTable(G, 0, -0.3, b.hex, glyph); if (!phone) { shrub(G, -w / 2 + 0.5, 0, d / 2 - 0.55, 0.8); disc('top', 0xe9e5dd, G, -w / 2 + 0.5, 0.13, d / 2 - 0.55, 0.3, 0.26, null, 10, false, 1.2); } }
      else { const g2 = X(G, 0, 0, 0.25, 1, 1, 1, Math.PI); bench(g2, Math.min(3.2, w - 1.2), b.hex, false); if (!phone && w >= 4.6) [-1, 1].forEach((s) => bollard(G, s * (w / 2 - 0.35), -d / 2 + 0.4, b.hex)); }
    });

    tick('lounges');
    /* ================================================================ 7) what is still bare: fill it, floor by floor, biggest gap first */
    function nearHex(f, x) { let best = hexOfFloor[f] != null ? hexOfFloor[f] : SLAB, bd = 1e9; boards.forEach((b) => { if (fidAt(b.x, b.z + 0.8) !== f) return; const d = Math.abs(b.x - x); if (d < bd) { bd = d; best = b.hex; } }); return f === 0 ? SLAB : best; }
    function kiosk(G, hex, glyph) {            // a glass holo panel on a low base, facing +z like the screens: décor only, no figures
      box('dark', DARK, G, 0, 0.07, 0, 2.7, 0.14, 0.5); [-1, 1].forEach((q) => box('steel', 0x22252d, G, q * 1.3, 1.2, 0, 0.07, 2.12, 0.07));
      add('glass', hex, UB, X(G, 0, 1.22, 0, 2.5, 1.9, 0.03), 0.12); sheet(glowC(hex, 1.0), G, 0, 1.22, 0.03, 2.5, 1.9, 0, 0.1, true);
      const c = glowC(hex, 1.9); box('glow', c, G, 0, 2.2, 0, 2.66, 0.04, 0.06); box('glow', c, G, 0, 0.25, 0, 2.66, 0.04, 0.06); decal(glyph, hex, G, 0, 1.22, 0.05, 1.7, 1.7, 0, 0, 1.9); shade(G, 0, 0, 3.4, 1.4, 0.4); }
    let globes = 0, fills = 0; const GLYPHS = ['hex', 'reticle', 'frame'];
    const PIECE = {
      globe: (p) => { if (globes >= (phone ? 1 : 3)) return false; const r = Math.min(1.5, p.short / 2 - 1.1); if (r < 0.8 || !take('holo globe', sq(p.x, p.z, r + 0.2), 0.85 + 2 * r, { quiet: true })) return false; globe(p.G, r, p.hex); ring(glowC(p.hex, 0.8), p.G, 0, 0, r + 0.75, r + 0.8); globes++; return true; },
      garden: (p) => { const pw = Math.min(3.2, p.W - 1.6), pd = Math.min(3.2, p.D - 1.6); if (pw < 1.2 || pd < 1.2) return false; const a = sq(p.x, p.z, pw / 2, pd / 2), tall = typeof can(a, 3.6) === 'number'; if (!take('tech garden', a, tall ? 3.6 : 1.1, { quiet: true })) return false; planter(p.G, pw, pd, p.hex, tall);
        if (!phone) { const bz = p.z + pd / 2 + 0.75; if (take('garden bench', { x0: p.x - 1.2, x1: p.x + 1.2, z0: bz - 0.45, z1: bz + 0.45 }, 0.6, { quiet: true })) bench(X(null, p.x, p.y, bz), 2.2, p.hex, false); } return true; },
      kiosk: (p) => { if (p.W < 3.4 || !take('holo kiosk', sq(p.x, p.z, 1.4, 0.35), 2.3, { quiet: true })) return false; kiosk(p.G, p.hex, GLYPHS[fills % 2]); return true; },
      pylon: (p) => { if (!take('light pylon', { x0: p.x - 0.9, x1: p.x + 1.1, z0: p.z - 0.5, z1: p.z + 0.5 }, 4.5, { quiet: true })) return false; pylon(X(null, p.x - 0.4, p.y, p.z), 4.4, p.hex); return true; },
      planter: (p) => { const lw = p.alongX ? Math.min(p.W - 1.2, 3.6) : 0.9, ld = p.alongX ? 0.9 : Math.min(p.D - 1.2, 3.6); if (Math.max(lw, ld) < 1.4 || !take('planter', sq(p.x, p.z, lw / 2, ld / 2), 1.1, { quiet: true })) return false; planter(p.G, lw, ld, p.hex, false); return true; },
      bollards: (p) => { const L = Math.max(p.W, p.D), cnt = Math.max(2, Math.round(L / 2.6)), G0 = X(null, 0, p.y, 0); let n = 0;
        for (let i = 0; i < cnt; i++) { const t = (i + 0.5) / cnt - 0.5, bx = p.alongX ? p.x + t * L : p.x, bz = p.alongX ? p.z : p.z + t * L; if (take('bollard', sq(bx, bz, 0.25), 0.85, { quiet: true })) { bollard(G0, bx, bz, p.hex); n++; } }
        if (n) inlay(glowC(p.hex, 0.8), p.G, 0, 0, p.alongX ? L - 0.6 : 0.05, p.alongX ? 0.05 : L - 0.6); return n > 0; },
      pad: (p) => { const r = Math.min(p.short / 2 - 0.25, 1.7); if (r < 0.5) return false; ring(glowC(p.hex, 0.9), p.G, 0, 0, r - 0.05, r); floorDecal(GLYPHS[fills % 2], p.hex, p.G, 0, 0, r * 1.5, r * 1.5, 0, 0.6); report.placed.push('floor graphic'); return true; },
    };
    const MENU = { slab: [['garden', 'pylon'], ['pylon', 'planter'], ['planter', 'bollards'], ['bollards']], work: [['globe', 'kiosk', 'garden'], ['kiosk', 'pylon', 'planter'], ['bollards', 'kiosk', 'planter'], ['bollards']], room: [['pad'], ['pad'], ['pad'], []] };
    function fill(f) {
      const kind = f === 0 ? 'slab' : roomFloor.has(f) ? 'room' : 'work', y = FL[f].y, MAXL = 9; let n = 0;
      for (let guard = 0; guard < 60; guard++) {
        const R = largest(f, ALL, null, 1.5, 1.5); if (!R) break; let W = R.x1 - R.x0, D = R.z1 - R.z0; if (W * D < (kind === 'room' ? 14 : 7) || (phone && W * D < 12)) break;
        if (W > MAXL) { R.x1 = R.x0 + MAXL; W = MAXL; } if (D > MAXL) { R.z1 = R.z0 + MAXL; D = MAXL; }
        const short = Math.min(W, D), x = (R.x0 + R.x1) / 2, z = (R.z0 + R.z1) / 2, p = { x: x, z: z, y: y, W: W, D: D, short: short, alongX: W >= D, hex: nearHex(f, x), G: X(null, x, y, z) };
        const menu = MENU[kind][short >= 4.4 ? 0 : short >= 3 ? 1 : short >= 1.9 && Math.max(W, D) >= 3 ? 2 : 3]; let done = false;
        for (let i = 0; i < menu.length && !done; i++) done = PIECE[menu[(i + n) % menu.length]](p);
        if (!done && kind !== 'room' && short >= 1.9) done = PIECE.pad(p);
        mark(R, USED); if (done) { n++; fills++; } if (phone && n >= (kind === 'slab' ? 14 : 5)) break;
      }
    }
    for (let f = 0; f < FL.length; f++) fill(f);
    // path lights: a stud every 2 m along the ground-level walkways, so the lanes read as designed, not bare
    slabLinks.forEach((l) => { const a = l[0], b = l[1], L = Math.hypot(b.x - a.x, b.z - a.z), step = phone ? 4 : 2, n = Math.floor(L / step); for (let i = 0; i <= n; i++) { const t = n ? i / n : 0, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; if (fidAt(x, z) !== 0) continue;
      add('glow', glowC(SLAB, i % 2 ? 1.0 : 1.7), G_('stud', () => new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2)), X(null, x, 0.018, z, 0.11, 1, 0.11)); } });

    tick('fill');
    /* ================================================================ 8) merge: one mesh per finish and colour; the bake folds each into the scene's batch */
    const root = new THREE.Group(); root.name = 'invest-decor'; const made = []; let tris = 0, own = 0;
    bins.forEach((b) => { let geo = null; try { geo = A.mergeGeometries(b.list, false); } catch (e) { geo = null; } if (!geo) return;
      if (b.flat) geo.computeVertexNormals();
      const h = hostOf[b.fin], mat = h ? h.m.clone() : FIN[b.fin].make(); mat.color.copy(b.col); if (mat.transparent) mat.opacity = b.op; made.push(mat); if (!h) own++;
      const m = new THREE.Mesh(geo, mat); m.castShadow = h ? h.cast : !!FIN[b.fin].cast; m.receiveShadow = h ? h.recv : true; if (h) { m.renderOrder = h.ro; m.layers.mask = h.layers; } root.add(m); tris += geo.attributes.position.count / 3; });
    let atlasTex = null;
    if (atlasList.length) { atlasTex = paintAtlas(); const geo = A.mergeGeometries(atlasList, false);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true })); m.name = 'invest-decor-atlas'; m.renderOrder = 2; root.add(m); tris += geo.attributes.position.count / 3; }
    scene.add(root);
    const bareAfter = FL.map((F, f) => bareOf(f, BAREMASK)), worst = bareAfter.indexOf(Math.max.apply(null, bareAfter)); tick('merge'); lap.total = Math.round(performance.now() - T0);
    report.summary = { placed: report.placed.length, skipped: report.skipped.length, fills: fills, meshesBeforeBake: root.children.length, ownMaterials: own + (atlasTex ? 1 : 0), triangles: Math.round(tris), plaza: plaza, floors: FL.length, boards: boards.length, seats: seats.length,
      largestBareRectM2: { before: Math.max.apply(null, bareBefore), after: Math.max.apply(null, bareAfter), perFloorBefore: bareBefore, perFloorAfter: bareAfter, worstAfter: bareRect(worst, BAREMASK) }, ms: lap };
    const out = { root: root, report: report, plaza: plaza, viewPts: viewPts,
      // adds a 'plaza' close-up (?view=plaza) and, on a laptop, widens the G view to take in the plaza. A phone's G view stays as it was
      // (the wider frame draws more: pass frameG: true to widen it there too). Done for you when opts.views is passed.
      extendViews: function (views) { if (!views || !plaza) return; if ((opts.frameG != null ? opts.frameG : !phone) && views.g && views.g.pts && !views.g.__decor) { views.g.pts.push.apply(views.g.pts, viewPts.g); views.g.__decor = true; } if (!views.plaza) views.plaza = { pts: viewPts.plaza, label: ['Bull & Bear plaza', '牛熊广场'], parent: 'g' }; },
      dispose: function () { scene.remove(root); root.traverse(function (o) { if (o.geometry) o.geometry.dispose(); }); made.forEach(function (m) { m.dispose(); }); if (atlasTex) atlasTex.dispose(); } };
    if (opts.views) out.extendViews(opts.views);
    return out;
  }
  window.IO_DECOR = { addInvestDecor: addInvestDecor, version: VERSION };
})();
