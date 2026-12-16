/* Investment Office décor v3 (UI/UX Designer, 2026-12-16; spec .claude/team/review/invest-3d-statues.md).
   1) The Bull & Bear plaza, after the owner's reference: a gold BEAR 熊市 on the left (on all fours, roaring, facing right) and a gold
      BULL 牛市 on the right (head down, horns forward, tail curled, facing left), nose to nose on one polished podium, with a big market
      screen behind them and an LED strip of market names along its top.
   2) A trading floor: rows of desks with two or three monitors in front of every market screen, glass meeting rooms, holo kiosks, light
      pylons, planters, bollards, path lights. Built only from three.js geometry: no model files.

   Classic script, like kit.js. Wiring (unchanged from v2):
     invest-app.js       SCENE_SCRIPTS: 'invest-decor.js' after 'charts.js'
     invest-office-3d.js end of buildOffice():
       DECOR = window.IO_DECOR.addInvestDecor(scene, THREE, { phone: PHONE, walk: { nodes, links, spots }, views: VIEWS });
     optional, in loadSeries() once real bars arrive:   if (DECOR && DECOR.setSeries) DECOR.setSeries(bars);

   No made-up data: the market screen shows light only (even bars and sine waves, no numbers, axes or labels) until it is given REAL stored
   bars, by setSeries() or by its own look at the page's series cache; sample bars are refused. The LED strip and plaques are words only.

   No layout numbers are passed in. The module reads the scene itself: the floor slab and every platform (the big flat floor finishes),
   each screen (userData.board), each robot seat (userData.bot), and every other mesh as an obstacle. With the walk graph it lays a 0.5 m
   grid of free cells and places each piece only where it is free, clear of the walkways, and never between a screen, a desk or a statue
   and a default camera. Whatever does not fit is skipped and listed in report.skipped.

   Draw calls: every part borrows the look of a mesh the scene already draws (same material values and shadow flags), so bakeStatic()
   folds it into a batch that exists. The one new draw is the décor atlas (plaques, market art, monitor faces, glyphs, floor light).
   Nothing here animates. */
(function () {
  'use strict';
  var VERSION = 3;
  var GOLD = 0xe2a829, BEARGOLD = 0xc9882c, BRONZE = 0x9d5a2e, UP = 0x34d399, DOWN = 0xf87171, ICE = 0x7dd3fc, SLAB = 0x9aa8ff, DARK = 0x24272e, NAVY = 0x101425;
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
      boards.push({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, y0: b.min.y, y1: b.max.y, w: e.sx, hex: typeof u.hex === 'number' ? u.hex : ICE, kind: u.kind || '', n: n, b: b, t: u.t || null }); });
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
    const TILE = { bull: [0, 0, 1024, 176], bear: [0, 176, 1024, 176], label: [0, 352, 1024, 128], pool: [0, 480, 256, 256], gBull: [256, 480, 256, 256], gBear: [512, 480, 256, 256], reticle: [768, 480, 256, 256], hex: [0, 736, 256, 256], chevUp: [256, 736, 256, 256], chevDown: [512, 736, 256, 256], frame: [768, 736, 256, 256],
      screen: [0, 1024, 1024, 512], ticker: [0, 1536, 1024, 64], mon1: [0, 1600, 256, 160], mon2: [256, 1600, 256, 160], mon3: [512, 1600, 256, 160], mon4: [768, 1600, 256, 160] }, AW = 1024, AH = 2048;
    const atlasList = [];
    function decal(tile, col, G, x, y, z, w, h, ry, rx, k) {       // a quad showing one atlas tile, additive; col × k may go above 1 to bloom
      const t = TILE[tile], g = new THREE.PlaneGeometry(1, 1).toNonIndexed(), uv = g.attributes.uv, n = g.attributes.position.count, c = (col && col.isColor ? col.clone() : new Col(col)).multiplyScalar(k == null ? 1 : k), ca = new Float32Array(n * 3), pad = 3;
      for (let i = 0; i < n; i++) { uv.setXY(i, (t[0] + pad + uv.getX(i) * (t[2] - 2 * pad)) / AW, 1 - (t[1] + t[3] - pad - uv.getY(i) * (t[3] - 2 * pad)) / AH); ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); g.applyMatrix4(X(G, x, y, z, w, h, 1, ry, rx)); atlasList.push(g);
    }
    const floorDecal = (tile, col, G, x, z, w, d, ry, k, y) => decal(tile, col, G, x, y == null ? 0.022 : y, z, w, d, ry, -Math.PI / 2, k);
    // roundRect is missing on iOS before 16 (and older Chrome): the same path drawn with arcTo there
    const rrect = (g, x, y, w, h, r) => { if (typeof g.roundRect === 'function') return g.roundRect(x, y, w, h, r);
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    let atlasG = null;
    // the market screen: with the real stored series, its candles and two moving averages (to scale, no numbers); without one, light only
    function paintScreen(g, bars, name) {      // name: the instrument, in the screen's corner (a real series only)
      const W = 1024, H = 512; g.save(); g.translate(0, 1024); g.beginPath(); g.rect(3, 3, W - 6, H - 6); g.clip(); g.clearRect(0, 0, W, H); g.globalAlpha = 1; g.setLineDash([]);
      const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a2f86'); bg.addColorStop(0.55, '#071d5a'); bg.addColorStop(1, '#0a2a78'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(140,180,255,0.16)'; g.lineWidth = 1.5; for (let y = 32; y < H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.strokeStyle = 'rgba(140,180,255,0.08)'; for (let x = 32; x < W; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      const line = (pts, col, lw) => { g.save(); g.shadowColor = col; g.shadowBlur = 14; g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = 'round'; g.beginPath(); pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.stroke(); g.restore(); };
      if (bars && bars.length >= 20) {
        const b = bars.slice(-72), n = b.length, hi = Math.max.apply(null, b.map((k) => k.h)), lo = Math.min.apply(null, b.map((k) => k.l)), sy = (v) => 40 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - 90), step = (W - 60) / n, bw = Math.max(3, step * 0.62);
        b.forEach((k, i) => { const x = 30 + (i + 0.5) * step, up = k.c >= k.o, col = up ? '#34d399' : '#f87171', y0 = sy(Math.max(k.o, k.c)), y1 = sy(Math.min(k.o, k.c)); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x, sy(k.h)); g.lineTo(x, sy(k.l)); g.stroke();
          g.fillStyle = up ? '#eafff5' : col; g.fillRect(x - bw / 2, y0, bw, Math.max(2, y1 - y0)); if (up) { g.lineWidth = 1.5; g.strokeRect(x - bw / 2, y0, bw, Math.max(2, y1 - y0)); } });
        const all = bars.map((k) => k.c), off = bars.length - n, ma = (per) => b.map((k, i) => { const j = off + i; if (j + 1 < per) return null; let sum = 0; for (let q = j - per + 1; q <= j; q++) sum += all[q]; return [30 + (i + 0.5) * step, sy(sum / per)]; }).filter(Boolean);
        const m20 = ma(20), m5 = ma(5); if (m20.length > 1) line(m20, '#f0abfc', 3); if (m5.length > 1) line(m5, '#fbbf24', 2.5);
      } else {              // even bars and waves from plain sines: décor, not a price
        for (let i = 0; i < 60; i++) { const x = 22 + i * 16.5, h = 46 + 120 * Math.abs(Math.sin(i * 0.31)) * (0.55 + 0.45 * Math.sin(i * 0.13 + 1)); g.fillStyle = 'rgba(150,205,255,' + (0.28 + 0.22 * Math.abs(Math.sin(i * 0.7))).toFixed(2) + ')'; g.fillRect(x, H - 40 - h, 9, h); }
        [['#f0abfc', 250, 70, 0.012, 0.6, 3], ['#fbbf24', 290, 54, 0.016, 2.1, 2.5], ['#67e8f9', 190, 46, 0.009, 4.0, 2.5]].forEach((r) => { const pts = []; for (let x = 0; x <= W; x += 8) pts.push([x, r[1] + r[2] * Math.sin(x * r[3] + r[4]) + r[2] * 0.3 * Math.sin(x * r[3] * 3.1 + r[4])]); line(pts, r[0], r[5]); });
      }
      if (name) { g.globalAlpha = 1; g.fillStyle = 'rgba(207,224,255,0.95)'; g.font = '700 34px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(String(name).slice(0, 24) + ' · daily', 22, 16); }
      g.restore();
    }
    function paintAtlas() {
      const S = phone ? 512 : 1024, c = document.createElement('canvas'); c.width = S; c.height = 2 * S; const g = c.getContext('2d'); g.setTransform(S / 1024, 0, 0, S / 1024, 0, 0); atlasG = g;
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
      // the trading-floor art: the market screen, an LED strip of market names, four monitor faces. Light only: no numbers, axes or labels.
      g.globalAlpha = 1; g.setLineDash([]); paintScreen(g, null);
      g.save(); g.translate(0, 1536); g.fillStyle = 'rgba(10,24,60,0.9)'; g.fillRect(3, 3, 1018, 58); g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '700 32px ' + FONT; g.letterSpacing = '4px';
      g.fillText('US STOCKS  ·  SG STOCKS  ·  MY STOCKS  ·  XAUUSD  ·  BTC/USD  ·  CRYPTO  ·  FX', 16, 33, 992); g.letterSpacing = '0px'; g.restore();
      [0, 1, 2, 3].forEach((i) => { g.save(); g.translate(i * 256, 1600); g.beginPath(); g.rect(3, 3, 250, 154); g.clip(); const gr = g.createLinearGradient(0, 0, 0, 160); gr.addColorStop(0, '#0c2f7c'); gr.addColorStop(1, '#071a48'); g.fillStyle = gr; g.fillRect(0, 0, 256, 160);
        g.strokeStyle = 'rgba(150,190,255,0.16)'; g.lineWidth = 1; for (let y = 20; y < 160; y += 20) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
        if (i === 0) [['#67e8f9', 78, 28, 31, 0], ['#fbbf24', 98, 20, 40, 2]].forEach((r) => { g.strokeStyle = r[0]; g.lineWidth = 3.5; g.beginPath(); for (let x = 0; x <= 256; x += 4) g[x ? 'lineTo' : 'moveTo'](x, r[1] + r[2] * Math.sin(x / r[3] + r[4]) + r[2] * 0.4 * Math.sin(x / 11 + r[4])); g.stroke(); });
        if (i === 1) for (let j = 0; j < 24; j++) { const h = 22 + 70 * Math.abs(Math.sin(j * 0.55)) * (0.6 + 0.4 * Math.sin(j * 0.21 + 1)); g.fillStyle = 'rgba(130,205,255,0.85)'; g.fillRect(9 + j * 10, 142 - h, 6, h); }
        if (i === 2) for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) { g.fillStyle = (q + r) % 2 ? 'rgba(59,130,246,' + (0.35 + 0.15 * ((q * 7 + r * 3) % 4)).toFixed(2) + ')' : 'rgba(34,211,238,' + (0.3 + 0.15 * ((q * 5 + r) % 4)).toFixed(2) + ')'; g.fillRect(12 + q * 60, 14 + r * 46, 52, 38); }
        if (i === 3) for (let r = 0; r < 6; r++) { g.fillStyle = 'rgba(205,225,255,0.8)'; [[12, 58], [84, 38], [136, 26 + (r * 13) % 30], [196, 42]].forEach((q) => g.fillRect(q[0], 20 + r * 22, q[1], 7)); }
        g.restore(); });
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

    // a trading desk: screens on a rail, a lit front edge, a task chair. It faces -z (toward the wall screen), so its monitors face the camera.
    function tradingDesk(G, x, hex, seed) { const g = X(G, x, 0, 0), mons = phone ? [[-0.43, 1.12], [0.43, 1.12]] : [[-0.44, 1.1], [0.44, 1.1], [0, 1.62]];
      box('top', 0xc9d0db, g, 0, 0.76, 0, 1.84, 0.06, 0.86); [-1, 1].forEach((q) => box('dark', DARK, g, q * 0.88, 0.37, 0, 0.06, 0.73, 0.8)); box('dark', DARK, g, 0, 0.52, -0.4, 1.7, 0.42, 0.04); box('glow', glowC(hex, 1.7), g, 0, 0.72, 0.435, 1.7, 0.03, 0.02);
      mons.forEach((m, j) => { box('frame', 0x15171c, g, m[0], m[1], -0.28, 0.84, 0.5, 0.04); decal('mon' + (1 + (seed + j) % 4), 0xffffff, g, m[0], m[1], -0.255, 0.78, 0.45, 0, 0, 1.15); });
      box('steel', 0x2d3139, g, 0, phone ? 0.95 : 1.2, -0.325, 0.07, phone ? 0.34 : 0.84, 0.05); if (!phone) { box('steel', 0x2d3139, g, 0, 1.1, -0.315, 1.3, 0.04, 0.03); box('dark', 0x1b1e26, g, 0, 0.8, 0.14, 0.5, 0.02, 0.18); }
      box('seat', 0x2c2f3a, g, 0, 0.5, 0.82, 0.5, 0.09, 0.5); box('seat', 0x2c2f3a, g, 0, 0.86, 1.05, 0.5, 0.62, 0.08); if (!phone) { box('steel', 0x2d3139, g, 0, 0.25, 0.82, 0.07, 0.42, 0.07); disc('steel', 0x2d3139, g, 0, 0.03, 0.82, 0.27, 0.05, null, 8); } }
    function deskRow(G, n, hex, seed) { for (let i = 0; i < n; i++) tradingDesk(G, (i - (n - 1) / 2) * 2.0, hex, seed + i); const w = n * 2 + 0.5, c = glowC(hex, 0.9);
      box('soft', mix(hex, NAVY, 0.9), G, 0, 0.016, 0.25, w, 0.03, 2.6); inlay(c, G, 0, -0.9, w - 0.3, 0.04); inlay(c, G, 0, 1.4, w - 0.3, 0.04); if (!phone) { inlay(c, G, -w / 2 + 0.15, 0.25, 0.04, 2.3); inlay(c, G, w / 2 - 0.15, 0.25, 0.04, 2.3); } shade(G, 0, 0.2, w + 1, 3.2, 0.4); }
    // a glass meeting room: steel frame, glass walls with a doorway toward the camera, a table for six, a wall screen
    function meetingRoom(G, w, d, hex) { const h = 2.6, st = 0x2d3139, c = glowC(hex, 1.7);
      box('soft', mix(hex, NAVY, 0.9), G, 0, 0.016, 0, w, 0.03, d); [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach((q) => box('steel', st, G, q[0] * w / 2, h / 2, q[1] * d / 2, 0.1, h, 0.1));
      [[0, d / 2, w, 0.1], [0, -d / 2, w, 0.1], [w / 2, 0, 0.1, d], [-w / 2, 0, 0.1, d]].forEach((q) => box('steel', st, G, q[0], h, q[1], q[2], 0.1, q[3]));
      const gl = (x, z, sx, sz) => add('glass', hex, UB, X(G, x, h / 2, z, sx, h - 0.1, sz), 0.13);
      gl(0, -d / 2, w - 0.1, 0.04); gl(-w / 2, 0, 0.04, d - 0.1); gl(w / 2, 0, 0.04, d - 0.1); gl(-w / 4 - 0.35, d / 2, w / 2 - 0.8, 0.04); gl(w / 4 + 0.35, d / 2, w / 2 - 0.8, 0.04);
      box('glow', c, G, 0, h - 0.07, d / 2 + 0.06, w, 0.04, 0.03); box('glow', c, G, 0, 0.04, d / 2 + 0.06, w, 0.03, 0.03); box('glow', glowC(0xfff1d6, 1.5), G, 0, h - 0.1, 0, w * 0.45, 0.04, 0.22);
      box('top', 0xc9d0db, G, 0, 0.74, 0, w * 0.5, 0.07, 1.25); [-1, 1].forEach((q) => box('dark', DARK, G, q * w * 0.17, 0.37, 0, 0.1, 0.7, 0.9));
      const nC = phone || w < 5 ? 2 : 3; for (let i = 0; i < nC; i++) [-1, 1].forEach((q) => { const cx = (i - (nC - 1) / 2) * (w * 0.5 / nC + 0.1), cz = q * 1.05; box('seat', 0x2c2f3a, G, cx, 0.48, cz, 0.5, 0.09, 0.5); box('seat', 0x2c2f3a, G, cx, 0.84, cz + q * 0.24, 0.5, 0.6, 0.08); });
      const sw = Math.min(2.6, w - 2.2); box('frame', 0x0b0d13, G, 0, 1.55, -d / 2 + 0.12, sw + 0.1, sw / 2 + 0.15, 0.06); decal('screen', 0xffffff, G, 0, 1.55, -d / 2 + 0.16, sw, sw / 2, 0, 0, 1.0); shade(G, 0, 0, w + 1.4, d + 1.4, 0.42); }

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
      m(loft([[-2.5, 2.7, 0, 0.1], [-3.02, 3.05, 0.03, 0.09], [-3.28, 3.7, 0.08, 0.078], [-3.05, 4.28, 0.14, 0.068], [-2.5, 4.42, 0.2, 0.06], [-2.18, 4.02, 0.24, 0.052], [-2.38, 3.66, 0.26, 0.045]], 5)); b(-2.5, 3.52, 0.27, 0.2, 0.17, 0.15);   // tail, curled up in a loop
    }
    function bear(G, col) {                    // on all fours, head toward +x and raised, jaws open in a roar; about 6.4 long, 3.7 to the hump
      const m = (g) => add('metal', col, g, G, 1, true), b = (x, y, z, sx, sy, sz) => blob('metal', col, G, x, y, z, sx, sy, sz, phone ? 0 : 1, true);
      m(loft([[-2.45, 2.0, 0, 0.3, 0.3, 0.35], [-2.15, 2.1, 0, 0.86, 0.72, 0.8], [-1.45, 2.2, 0, 1.02, 0.8, 0.95], [-0.55, 2.2, 0, 1.06, 0.78, 1.05], [0.35, 2.4, 0, 1.08, 0.98, 1.05], [1.05, 2.62, 0, 1.0, 1.02, 0.98], [1.65, 2.72, 0, 0.82, 0.8, 0.84],
        [2.15, 2.86, 0, 0.7, 0.62, 0.66], [2.6, 2.98, 0, 0.64, 0.52, 0.56], [2.95, 3.04, 0, 0.46, 0.36, 0.28], [3.3, 3.2, 0, 0.34, 0.25, 0.12], [3.6, 3.34, 0, 0.25, 0.18, 0.09]], NB, { sq: 0.9 })); b(3.66, 3.47, 0, 0.13, 0.12, 0.13);   // rump, belly, hump, neck, skull, upper jaw, nose
      b(0.9, 3.12, 0, 0.78, 0.52, 0.82);                                                                                                                                                                 // the shoulder hump
      m(loft([[2.7, 2.56, 0, 0.4, 0.14, 0.22], [3.05, 2.4, 0, 0.32, 0.1, 0.2], [3.32, 2.3, 0, 0.24, 0.08, 0.16], [3.46, 2.27, 0, 0.16, 0.06, 0.1]], phone ? 6 : 8));                                     // the lower jaw, dropped open
      if (!phone) [1, -1].forEach((s) => { add('metal', col, G_('fang', () => new THREE.ConeGeometry(0.05, 0.24, 5)), X(G, 3.42, 3.02, 0.17 * s, 1, 1, 1, 0, 0, Math.PI), 1, true); add('metal', col, G_('fang', () => new THREE.ConeGeometry(0.05, 0.24, 5)), X(G, 3.3, 2.5, 0.13 * s), 1, true); });
      [1, -1].forEach((s) => { const fx = 0.22 * s, hx = -0.2 * s; b(2.5, 3.42, 0.52 * s, 0.2, 0.2, 0.22);                                                                                              // round ear
        m(loft([[1.0 + fx, 2.1, 0.64 * s, 0.64, 0.66], [0.95 + fx, 1.25, 0.68 * s, 0.52, 0.54], [1.02 + fx, 0.5, 0.68 * s, 0.44, 0.46], [1.05 + fx, 0.08, 0.68 * s, 0.44, 0.48]], NLEG)); b(1.36 + fx, 0.16, 0.68 * s, 0.7, 0.2, 0.5);   // front leg and paw
        m(loft([[-1.55 + hx, 2.0, 0.62 * s, 0.72, 0.76], [-1.35 + hx, 1.2, 0.66 * s, 0.58, 0.6], [-1.7 + hx, 0.55, 0.66 * s, 0.46, 0.48], [-1.62 + hx, 0.08, 0.66 * s, 0.44, 0.48]], NLEG)); b(-1.32 + hx, 0.16, 0.66 * s, 0.7, 0.2, 0.5); });   // hind leg and paw
      b(-2.52, 2.2, 0, 0.2, 0.2, 0.2);
    }

    /* ================================================================ 5) the Bull & Bear plaza: the biggest open floor on the ground level */
    const camX = Math.sin(AZ), camZ = Math.cos(AZ), viewPts = {}; let plaza = null;
    (function buildPlaza() {
      const R = largest(0, ALL, null, 11, 8); if (!R) { report.skipped.push('Bull & Bear plaza: no open floor of 11 × 8 m on the ground level'); return; }
      // The row runs across the camera's line of sight, so the default view sees both in profile: the bear on the left facing right, the
      // bull on the right facing left, nose to nose. Row frame: x along the row (screen right), z toward the camera.
      const W = R.x1 - R.x0, D = R.z1 - R.z0, dX = camZ, dZ = -camX, yawRow = Math.atan2(-dZ, dX), toW = (cx, cz, lx, lz) => [cx + lx * dX + lz * camX, cz + lx * dZ + lz * camZ];
      function rot(cx, cz, x0, x1, z0, z1, fn, clip) {      // every grid cell whose centre lies in the turned rectangle; false as soon as fn says so (or, unless clip, when it leaves the slab)
        const c = [toW(cx, cz, x0, z0), toW(cx, cz, x1, z0), toW(cx, cz, x0, z1), toW(cx, cz, x1, z1)], xs = c.map((q) => q[0]), zs = c.map((q) => q[1]), xa = Math.min.apply(null, xs), xb = Math.max.apply(null, xs), za = Math.min.apply(null, zs), zb = Math.max.apply(null, zs);
        if (!clip && (xa < slab.x0 || xb > slab.x1 || za < slab.z0 || zb > slab.z1)) return false; const I = span(xa, xb, slab.x0, nx), J = span(za, zb, slab.z0, nz);
        for (let j = J[0]; j <= J[1]; j++) for (let i = I[0]; i <= I[1]; i++) { const wx = cxOf(i) - cx, wz = czOf(j) - cz, lx = wx * dX + wz * dZ, lz = wx * camX + wz * camZ; if (lx < x0 || lx > x1 || lz < z0 || lz > z1) continue; if (fn(j * nx + i) === false) return false; }
        return true; }
      const isFree = (q) => fid[q] === 0 && !(blk[q] & ALL), PHT = 1.05, GAP = 0.5, BEAR = 6.4, BULL = 6.96;
      const dims = (k) => { const Lp = (BEAR + BULL) * k + GAP + 2.2, Wp = 3.0 * k + 1.6; return { Lp: Lp, Wp: Wp, Ls: Lp + 0.4, oS: Wp / 2 + 1.3, uB: -(GAP / 2 + BEAR * k / 2), uU: GAP / 2 + BULL * k / 2 }; };
      const boxAt = (P, lx, lz, hl, hw) => { const c = toW(P.x, P.z, lx, lz); return sq(c[0], c[1], Math.abs(hl * dX) + Math.abs(hw * camX), Math.abs(hl * dZ) + Math.abs(hw * camZ)); };
      const okBox = (a, h) => clear3D(a, 0.1, h) && !hides(a, 0.05, h, true);
      const segs = (P, d, Hs) => { const n = Math.ceil(d.Ls / 3), out = []; for (let i = 0; i < n; i++) out.push(boxAt(P, -d.Ls / 2 + (i + 0.5) * d.Ls / n, -d.oS, d.Ls / n / 2 + 0.2, 0.35)); return out; };
      let best = null;      // first with the screen behind; only if that fits nowhere, without it
      for (let pass = 0; pass < 2 && !best; pass++) for (let k = Math.max(0.7, Math.min(1.7, (Math.min(W, D) * 1.41 - 6) / 16.4)), t = 0; t < 12 && !best; t++, k *= 0.93) {
        const d = dims(k), cands = [], mx = (R.x0 + R.x1) / 2, mz = (R.z0 + R.z1) / 2;
        for (let x = R.x0 + 4; x <= R.x1 - 4; x += 1) for (let z = R.z0 + 4; z <= R.z1 - 4; z += 1) cands.push([Math.abs(x - mx) + Math.abs(z - mz), x, z]);
        cands.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < cands.length && !best; i++) { const P = { x: cands[i][1], z: cands[i][2] };
          if (!rot(P.x, P.z, -d.Ls / 2 - 0.4, d.Ls / 2 + 0.4, pass ? -d.Wp / 2 - 0.6 : -d.oS - 0.6, d.Wp / 2 + 0.7, isFree)) continue;
          const bB = boxAt(P, d.uB, 0, BEAR * k / 2, 1.35 * k), bU = boxAt(P, d.uU, 0, BULL * k / 2, 1.35 * k); if (!okBox(bB, PHT + 3.95 * k) || !okBox(bU, PHT + 4.55 * k)) continue;
          let Hs = 0; if (!pass) { [5.4, 4.7, 4.0, 3.4].some((q) => { if (segs(P, d, q * k).every((a) => okBox(a, 0.55 + q * k + 1.2))) { Hs = q * k; return true; } return false; }); if (!Hs) continue; }
          best = { P: P, k: k, d: d, Hs: Hs, bB: bB, bU: bU }; } }
      if (!best) { report.skipped.push('Bull & Bear statues: no place on the open floor where they hide no screen'); return; }
      const P = best.P, k = best.k, d = best.d, Hs = best.Hs, Gp = X(null, P.x, 0, P.z, 1, 1, 1, yawRow), GOLDL = 0xffc85a;
      rot(P.x, P.z, -d.Ls / 2 - 0.4, d.Ls / 2 + 0.4, Hs ? -d.oS - 0.6 : -d.Wp / 2 - 0.6, d.Wp / 2 + 0.7, (q) => { blk[q] |= USED | FOOT; });
      const item = (name, a, h) => report.items.push({ name: name, box: [a.x0, 0, a.z0, a.x1, h, a.z1].map((v) => +v.toFixed(2)) });
      report.placed.push('BEAR 熊市 statue', 'BULL 牛市 statue', 'statue podium');
      const tiles = (name, x0, x1, z0, z1, h) => { const nxT = Math.max(1, Math.ceil((x1 - x0) / 1.5)), nzT = Math.max(1, Math.ceil((z1 - z0) / 1.5)), sx = (x1 - x0) / nxT, sz = (z1 - z0) / nzT; for (let i = 0; i < nxT; i++) for (let j = 0; j < nzT; j++) item(name, boxAt(P, x0 + (i + 0.5) * sx, z0 + (j + 0.5) * sz, sx / 2, sz / 2), h); };
      tiles('statue podium', -d.Lp / 2 - 0.5, d.Lp / 2 + 0.5, -d.Wp / 2 - 0.5, d.Wp / 2 + 0.5, PHT); tiles('BEAR 熊市 statue', d.uB - BEAR * k / 2, d.uB + BEAR * k / 2, -1.3 * k, 1.3 * k, PHT + 3.95 * k); tiles('BULL 牛市 statue', d.uU - BULL * k / 2, d.uU + BULL * k / 2, -1.3 * k, 1.3 * k, PHT + 4.55 * k);
      // the podium: one long polished block for both, lit along its edges
      box('dark', 0x14161d, Gp, 0, 0.15, 0, d.Lp + 1.0, 0.3, d.Wp + 1.0); box('metal', 0x1b1e28, Gp, 0, 0.675, 0, d.Lp, 0.75, d.Wp);
      const eg = glowC(GOLDL, 1.7), tg = glowC(ICE, 1.5);
      [[0, d.Wp / 2 + 0.5, d.Lp + 1.0, 0.05], [0, -d.Wp / 2 - 0.5, d.Lp + 1.0, 0.05], [d.Lp / 2 + 0.5, 0, 0.05, d.Wp + 1.0], [-d.Lp / 2 - 0.5, 0, 0.05, d.Wp + 1.0]].forEach((q) => box('glow', eg, Gp, q[0], 0.31, q[1], q[2], 0.03, q[3]));
      [[0, d.Wp / 2, d.Lp, 0.04], [0, -d.Wp / 2, d.Lp, 0.04], [d.Lp / 2, 0, 0.04, d.Wp], [-d.Lp / 2, 0, 0.04, d.Wp]].forEach((q) => box('glow', tg, Gp, q[0], PHT + 0.005, q[1], q[2], 0.03, q[3]));
      shade(Gp, 0, 0, d.Lp + 3.4, d.Wp + 3.4, 0.5);
      bear(X(Gp, -(GAP / 2 + 3.75 * k), PHT, 0, k, k, k, 0), BEARGOLD); bull(X(Gp, GAP / 2 + 3.66 * k, PHT, 0, k, k, k, Math.PI), GOLD);
      // warm light on the polished top under each, and a lit plaque leaning on the podium's front: shape (▲ or ▼), word, colour
      [[d.uB, 'bear', DOWN], [d.uU, 'bull', UP]].forEach((q) => { floorDecal('pool', GOLDL, Gp, q[0], 0, 6.4 * k, d.Wp * 1.05, 0, 0.3, PHT + 0.02);
        const pw = Math.min(d.Lp / 2 - 1.6, 4.6), ph = pw * 176 / 1024, Gt = X(Gp, q[0], 0.3 + ph * 0.42, d.Wp / 2 + 0.22, 1, 1, 1, 0, -0.5);
        box('frame', 0x0b0d13, Gt, 0, 0, 0, pw + 0.24, ph + 0.2, 0.06); decal(q[1], 0xffffff, Gt, 0, 0, 0.04, pw, ph, 0, 0, 1.3); box('glow', glowC(q[2], 2), Gt, 0, -ph / 2 - 0.08, 0.04, pw + 0.24, 0.035, 0.02); });
      // the market screen behind them, facing the camera; an LED strip of market names along its top
      if (Hs) { const Gs = X(Gp, 0, 0, -d.oS), cy = 0.55 + Hs / 2, bz = glowC(ICE, 1.7);
        box('frame', 0x0a0c12, Gs, 0, cy + 0.3, 0, d.Ls + 0.5, Hs + 1.3, 0.3); decal('screen', 0xffffff, Gs, 0, cy, 0.17, d.Ls, Hs, 0, 0, 1.0);
        [0.55 + Hs + 0.02, 0.53].forEach((y) => box('glow', bz, Gs, 0, y, 0.17, d.Ls + 0.1, 0.05, 0.03)); [-1, 1].forEach((q) => box('glow', bz, Gs, q * (d.Ls / 2 + 0.03), cy, 0.17, 0.05, Hs, 0.03));
        const tn = Math.max(2, Math.round(d.Ls / 9)), tw = d.Ls / tn; for (let i = 0; i < tn; i++) decal('ticker', 0xbfe3ff, Gs, -d.Ls / 2 + (i + 0.5) * tw, 0.55 + Hs + 0.5, 0.17, tw - 0.3, (tw - 0.3) / 16, 0, 0, 1.2);
        [-1, 0, 1].forEach((q) => box('dark', 0x14161d, Gs, q * (d.Ls / 2 - 1.2), 0.1, 0, 0.8, 0.2, 0.7)); shade(Gs, 0, 0, d.Ls + 2.5, 2.4, 0.45);
        report.placed.push('market screen behind the statues'); tiles('market screen', -d.Ls / 2 - 0.25, d.Ls / 2 + 0.25, -d.oS - 0.35, -d.oS + 0.35, 0.55 + Hs + 1.2); }
      else report.skipped.push('market screen behind the statues: it would hide a screen or a desk here');
      const Bc = toW(P.x, P.z, d.uB, 0), Uc = toW(P.x, P.z, d.uU, 0), top = Math.max(PHT + 4.6 * k, Hs ? Hs + 1.9 : 0);
      plaza = { x0: R.x0, x1: R.x1, z0: R.z0, z1: R.z1, k: +k.toFixed(2), centre: [+P.x.toFixed(1), +P.z.toFixed(1)], bear: Bc.map((v) => +v.toFixed(1)), bull: Uc.map((v) => +v.toFixed(1)), bearH: +(PHT + 3.75 * k).toFixed(1), bullH: +(PHT + 3.9 * k).toFixed(1), screen: Hs ? [+d.Ls.toFixed(1), +Hs.toFixed(1)] : null };
      // the bottom bar and legend lie over the canvas: the front points keep the podium and plaques clear of them
      const e0 = toW(P.x, P.z, -d.Ls / 2 - 1, -d.oS), e1 = toW(P.x, P.z, d.Ls / 2 + 1, -d.oS), f0 = toW(P.x, P.z, -d.Ls / 2 - 1, d.Wp / 2 + 5), f1 = toW(P.x, P.z, d.Ls / 2 + 1, d.Wp / 2 + 5);
      viewPts.plaza = [new V3(e0[0], 0, e0[1]), new V3(e1[0], 0, e1[1]), new V3(f0[0], 0, f0[1]), new V3(f1[0], 0, f1[1]), new V3(e0[0], top, e0[1]), new V3(e1[0], top, e1[1])];
      viewPts.g = [new V3(R.x1, 0, R.z0), new V3(R.x1 + 4, 0, R.z1 + 4), new V3(e0[0], top, e0[1]), new V3(e1[0], top, e1[1])];
      // the floor: the plaza's name in front of the podium, an arena line with lit corners, pylons where they hide nothing
      const lw = Math.min(d.Lp * 0.7, 15), lz = d.Wp / 2 + 1.9, flat = (q) => fid[q] === 0 && !(blk[q] & (OBST | MARK | USED | EDGE));
      if (rot(P.x, P.z, -lw / 2, lw / 2, lz - 0.9, lz + 0.9, flat)) { floorDecal('label', SLAB, Gp, 0, lz, lw, lw / 8, 0, 1.15); rot(P.x, P.z, -lw / 2, lw / 2, lz - 0.9, lz + 0.9, (q) => { blk[q] |= USED; }); }
      rot(P.x, P.z, -d.Lp / 2 - 0.5, d.Lp / 2 + 0.5, d.Wp / 2 + 0.7, d.Wp / 2 + 3.2, (q) => { blk[q] |= USED; }, true);
      const ln = glowC(SLAB, 1.0), i0 = 0.45; inlay(ln, null, (R.x0 + R.x1) / 2, R.z0 + i0, W - 2 * i0, 0.05); inlay(ln, null, (R.x0 + R.x1) / 2, R.z1 - i0, W - 2 * i0, 0.05); inlay(ln, null, R.x0 + i0, (R.z0 + R.z1) / 2, 0.05, D - 2 * i0); inlay(ln, null, R.x1 - i0, (R.z0 + R.z1) / 2, 0.05, D - 2 * i0);
      [[R.x0, R.z0, 1, 1], [R.x1, R.z0, -1, 1], [R.x0, R.z1, 1, -1], [R.x1, R.z1, -1, -1]].forEach((q) => { const c = glowC(ICE, 1.9); inlay(c, null, q[0] + q[2] * (i0 + 1.1), q[1] + q[3] * i0, 2.2, 0.1); inlay(c, null, q[0] + q[2] * i0, q[1] + q[3] * (i0 + 1.1), 0.1, 2.2); });
      const hero = (a, y0, y1) => { for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) for (let q = 0; q <= 2; q++) seeHero.push(new V3(a.x0 + (a.x1 - a.x0) * (0.2 + 0.3 * i), y0 + (y1 - y0) * q / 2, a.z0 + (a.z1 - a.z0) * (0.2 + 0.3 * j))); };
      hero(best.bB, PHT + 0.6, PHT + 3.7 * k); hero(best.bU, PHT + 0.6, PHT + 3.9 * k);      // from here on, nothing may stand between the statues and a default camera
      for (let i = -4; i <= 4; i++) { const a = toW(P.x, P.z, i * d.Lp / 9, d.Wp / 2 + 0.3), b = toW(P.x, P.z, i * lw / 9, lz); seeHero.push(new V3(a[0], 0.4, a[1]), new V3(a[0], 0.95, a[1]), new V3(b[0], 0.05, b[1])); }      // nor before the plaques and the plaza's name
      [[R.x0 + 1.5, R.z0 + 1.5, UP], [R.x1 - 2.3, R.z0 + 1.5, DOWN], [R.x0 + 1.5, R.z1 - 1.5, UP], [R.x1 - 2.3, R.z1 - 1.5, DOWN]].slice(0, phone ? 2 : 4).forEach((q) => { if (take('plaza pylon', { x0: q[0] - 0.5, x1: q[0] + 1.5, z0: q[1] - 0.5, z1: q[1] + 0.5 }, 5.3, { quiet: true })) pylon(X(null, q[0], 0, q[1]), 5.2, q[2]); });
    })();

        tick('plaza');
    /* ================================================================ 6) in front of every screen: rows of trading desks at the market screens, a lounge at the others */
    const hexOfFloor = {}; let desks = 0;
    boards.forEach((b) => {
      if (b.n.z < 0.9) { report.skipped.push('lounge at a turned screen: only screens that face the front get one'); return; }
      const f = fidAt(b.x, b.z + 0.8); if (f <= 0 || roomFloor.has(f)) return; if (hexOfFloor[f] == null) hexOfFloor[f] = b.hex;
      const R = largest(f, ALL, { x0: b.x - b.w / 2 - 2.5, x1: b.x + b.w / 2 + 2.5, z0: b.z + 1.2, z1: b.z + 15 }, 4.4, 2.6); if (!R) { report.skipped.push('lounge at screen ' + b.kind + ': under 4.4 × 2.6 m free'); return; }
      { const W = R.x1 - R.x0, D = R.z1 - R.z0, y = FL[f].y;
        if ((b.kind === 'trend' || b.kind === 'block') && D >= 2.8) { const n = Math.max(2, Math.min(phone ? 3 : 5, Math.floor((W - 0.7) / 2))), w = n * 2 + 0.5, x = Math.max(R.x0 + w / 2 + 0.1, Math.min(R.x1 - w / 2 - 0.1, b.x));
          for (let rows = !phone && D >= 6.2 ? 2 : 1; rows >= 1; rows--) { const dd = rows * 3.2 - 0.6, z0 = Math.max(R.z0 + 0.1, Math.min(R.z1 - dd - 0.1, b.z + 4.0));
            if (take('trading desks at screen ' + b.kind, { x0: x - w / 2, x1: x + w / 2, z0: z0, z1: z0 + dd }, 1.9, { quiet: true })) { for (let r = 0; r < rows; r++) deskRow(X(null, x, y, z0 + 1.05 + r * 3.2), n, b.hex, desks + r * 3); desks += n * rows; return; } } } }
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
    let globes = 0, fills = 0, meetings = 0; const GLYPHS = ['hex', 'reticle', 'frame'];
    const PIECE = {
      meeting: (p) => { if (meetings >= (phone ? 1 : 3)) return false; return [[6.2, 4.4], [4.6, 3.6]].some((q) => { const w = q[0], d = q[1]; if (p.W < w + 0.8 || p.D < d + 0.8 || !take('glass meeting room', sq(p.x, p.z, w / 2 + 0.1, d / 2 + 0.1), 2.75, { quiet: true })) return false; meetingRoom(p.G, w, d, p.hex); meetings++; return true; }); },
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
    const MENU = { slab: [['meeting', 'pylon', 'garden'], ['pylon', 'planter'], ['bollards', 'planter'], ['bollards']], work: [['meeting', 'globe', 'kiosk', 'pylon'], ['kiosk', 'pylon', 'bollards'], ['kiosk', 'bollards'], ['bollards']], room: [['pad'], ['pad'], ['pad'], []] };
    function fill(f) {
      const kind = f === 0 ? 'slab' : roomFloor.has(f) ? 'room' : 'work', y = FL[f].y, MAXL = 9; let n = 0;
      for (let guard = 0; guard < 60; guard++) {
        const R = largest(f, ALL, null, 1.5, 1.5); if (!R) break; let W = R.x1 - R.x0, D = R.z1 - R.z0; if (W * D < (kind === 'room' ? 14 : 7) || (phone && W * D < 12)) break;
        if (W > MAXL) { R.x1 = R.x0 + MAXL; W = MAXL; } if (D > MAXL) { R.z1 = R.z0 + MAXL; D = MAXL; }
        const short = Math.min(W, D), x = (R.x0 + R.x1) / 2, z = (R.z0 + R.z1) / 2, p = { x: x, z: z, y: y, W: W, D: D, short: short, alongX: W >= D, hex: nearHex(f, x), G: X(null, x, y, z) };
        const menu = MENU[kind][short >= 4.4 ? 0 : short >= 3 ? 1 : short >= 1.9 && Math.max(W, D) >= 3 ? 2 : 3]; let done = false;
        if (menu[0] === 'meeting') done = PIECE.meeting(p); for (let i = 0; i < menu.length && !done; i++) { const m = menu[(i + n) % menu.length]; if (m !== 'meeting') done = PIECE[m](p); }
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
    let atlasTex = null, timers = [];
    if (atlasList.length) { atlasTex = paintAtlas(); const geo = A.mergeGeometries(atlasList, false);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true })); m.name = 'invest-decor-atlas'; m.renderOrder = 2; root.add(m); tris += geo.attributes.position.count / 3; }
    scene.add(root);
    const bareAfter = FL.map((F, f) => bareOf(f, BAREMASK)), worst = bareAfter.indexOf(Math.max.apply(null, bareAfter)); tick('merge'); lap.total = Math.round(performance.now() - T0);
    report.summary = { placed: report.placed.length, skipped: report.skipped.length, fills: fills, meshesBeforeBake: root.children.length, ownMaterials: own + (atlasTex ? 1 : 0), triangles: Math.round(tris), plaza: plaza, floors: FL.length, boards: boards.length, seats: seats.length,
      desks: desks, meetingRooms: meetings, screenArt: 'light only (no series yet)',
      largestBareRectM2: { before: Math.max.apply(null, bareBefore), after: Math.max.apply(null, bareAfter), perFloorBefore: bareBefore, perFloorAfter: bareAfter, worstAfter: bareRect(worst, BAREMASK) }, ms: lap };
    const out = { root: root, report: report, plaza: plaza, viewPts: viewPts,
      // adds a 'plaza' close-up (?view=plaza) and, on a laptop, widens the G view to take in the plaza. A phone's G view stays as it was
      // (the wider frame draws more: pass frameG: true to widen it there too). Done for you when opts.views is passed.
      extendViews: function (views) { if (!views || !plaza) return; if ((opts.frameG != null ? opts.frameG : !phone) && views.g && views.g.pts && !views.g.__decor) { views.g.pts.push.apply(views.g.pts, viewPts.g); views.g.__decor = true; } if (!views.plaza) views.plaza = { pts: viewPts.plaza, label: ['Bull & Bear plaza', '牛熊广场'], parent: 'g' }; },
      dispose: function () { scene.remove(root); root.traverse(function (o) { if (o.geometry) o.geometry.dispose(); }); made.forEach(function (m) { m.dispose(); }); if (atlasTex) atlasTex.dispose(); timers.forEach(clearTimeout); timers = []; } };
    // The market screen draws REAL stored bars only: [{ o, h, l, c }, …], oldest first, at least 20. Anything marked sample is refused,
    // so practice mode keeps the light-only art. Returns true when the screen was redrawn.
    out.setSeries = function (bars, o) {
      if (!atlasTex || !atlasG || (o && o.sample) || !bars || bars.length < 20 || !bars.every(function (k) { return k && isFinite(k.o) && isFinite(k.h) && isFinite(k.l) && isFinite(k.c) && k.c > 0; })) return false;
      paintScreen(atlasG, bars, o && o.name); atlasTex.needsUpdate = true; report.summary.screenArt = 'real stored series' + (o && o.name ? ' of ' + o.name : '') + ', last ' + Math.min(72, bars.length) + ' bars'; return true; };
    // until the app calls setSeries itself: ask the page's own series cache a few times after the start (real bars only; never sample)
    const trendT = boards.map(function (b) { return b.t; }).filter(Boolean);
    const poll = function () { try { const f = window.__io && window.__io.seriesOf; if (typeof f !== 'function') return; let best = null;
      trendT.forEach(function (t) { const r = f(t); if (r && r.sample === false && r.bars && r.bars.length >= 20 && (!best || r.bars.length > best.length)) best = r.bars; });
      if (best && out.setSeries(best)) { timers.forEach(clearTimeout); timers = []; } } catch (e) { /* stays light-only */ } };
    if (plaza && plaza.screen && trendT.length && opts.selfServe !== false) [2500, 7000, 20000, 45000].forEach(function (ms) { timers.push(setTimeout(poll, ms)); });
    if (opts.views) out.extendViews(opts.views);
    return out;
  }
  window.IO_DECOR = { addInvestDecor: function (scene, THREE, opts) { var o = addInvestDecor(scene, THREE, opts); window.IO_DECOR.last = o; return o; }, version: VERSION, last: null };
})();
