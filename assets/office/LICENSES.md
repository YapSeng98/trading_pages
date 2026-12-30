# Assets and licences (Investment Office 3D, assets/office/), v4

Updated 2026-12-12 by the Developer with the v4 scene (review/mock/invest-office/v4/). v4 uses no outside models,
skies or pictures: v3's Poly Haven files (CC0) are no longer loaded and were removed from this folder.

| File | What | Licence |
|---|---|---|
| `three.r180.js` | three.js r180, from the Agent Office's local `node_modules/three` (build/three.cjs, wrapped as a plain script) | MIT (`THREE-LICENSE.txt`), three.js authors |
| `three-addons-v4.r180.js` | three.js r180 add-ons: OrbitControls, CSS2DRenderer, RoomEnvironment, bloom (EffectComposer, RenderPass, UnrealBloomPass, OutputPass), BufferGeometryUtils, RoundedBoxGeometry; bundled by the Designer's `tools/bundle-addons-v4.mjs` from the same local three.js | MIT, three.js authors |
| `three.r180.min.js`, `three-addons-v4.r180.min.js` | minified copies of the two files above (2.0 MB → 0.70 MB; 392 → 180 KB gzip), made 2026-12-29 with esbuild 0.28.1: `esbuild <file>.js --minify --legal-comments=inline --charset=utf8`. The page loads these; the full files stay as the source. `scripts/invest/test/office3d-perf.e2e.mjs` P0 checks both give the same exports | MIT (`THREE-LICENSE.txt`), three.js authors |
| `kit.js` | the AI Office's robots, break spots and games, terraces and lift, robot life, hover hologram and static bake, ported from our own Agent Office (`tools/port-aio.mjs`) | our own code |
| `charts.js` | candles, lines, donut, heatmap, bars (the Designer's) | our own code |

Everything else in the 3D view (building, rooms, gym, games room, screens) is made in code. No logos. The page credits
three.js and the AI Office port in the 3D view's credit line.
