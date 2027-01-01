/* viewer-bridge.js — Nidaan's control layer for the forked coach viewer.
   It calls the viewer's own functions (window.__coach) and reimplements none of them.

   Deep link:  coach.html?coach=MC&pos=C4&part=VB-5.8&cam=bogie&iso=5&explode=60&look=xray
                         &hl=VB-5.8:fault:B2-A3-L,VB-5.7:suspect&ui=min&cars=20
               hl items are part:tone[:where]; where = any of B1|B2, A1..A4, L|R|centre joined by '-'.
   postMessage (same origin only):
     parent -> viewer  { type: 'vb:view', cars?, ...a case step's `view`, context?, zoom?, pulse? }
                       cars: the rake, 8, 16 or 20 coaches (coach_position counts in it)
                       zoom: fly in to focus_part after the camera preset; pulse: the fault tint breathes;
                       labels: which parts are named: 'focus' the focus part only, 'step' also the
                       highlighted ones; without it, the coach's own list
                       context = { case_id, parts: case.parts[], related?: { [part_id]: n } }
     viewer -> parent  { type: 'vb:ready', no3d? }   { type: 'vb:partSelected', part }
   Highlight tones are tinted clones of the meshes' current materials, applied through the
   matFor() hook; the originals are never changed, and each view replaces the previous tints.
   A highlighted part with a bogie/axle/side location (from the hl item or context.parts) is
   tinted only on that axle box / wheel / disc, because each bogie builds those per axle and side. */
(function () {
  'use strict';
  const post = msg => { if (window.parent !== window) window.parent.postMessage(msg, location.origin); };
  const V = window.__coach;
  if (window.__NO3D || !V) { post({ type: 'vb:ready', no3d: true }); return; }

  const CAMERAS = { exploded: 'iso', assembled: 'assembled', elevation: 'side', underframe: 'under', bogie: 'bogie',
    saloon: 'interior', 'cab-nose': 'nose', roof: 'roof', plan: 'plan' };
  const TONES = { fault: '#DC2626', suspect: '#F59E0B', ok: '#16A34A', info: '#2563EB' };
  // Axle convention: bogie 1 is the bogie at the model's +x end (the cab end of a DTC); axles 1-4 are
  // counted from that end; L/R are as seen facing that end. Flip this one constant to reverse it.
  const BOGIE1_AT_PLUS_X = true;
  const STR = {
    inCase: 'This part in this case', otherPart: 'Not one of this case\'s parts', related: 'Related cases',
    roles: { failed: 'Failed', contributing: 'Contributing', 'inspected-ok': 'Inspected OK', replaced: 'Replaced', modified: 'Modified' },
    bogie: 'bogie', axle: 'axle'
  };
  const ON_TOP = { fault: true, suspect: true };   // tones drawn over whatever hides them
  const ROLE_TONE = { failed: 'fault', contributing: 'suspect', 'inspected-ok': 'ok' };

  const ID_OF = {}, CODE_OF = {};
  COMPONENTS.forEach(c => { ID_OF[c.code] = c.id; CODE_OF[c.id] = c.code; });

  let tint = new Map();      // mesh -> tone, for the current view only
  let context = null;
  const tinted = new Map();  // material uuid + tone -> tinted clone

  window.__vbTint = (mesh, m) => {
    const tone = tint.get(mesh);
    if (!tone) return m;
    const k = m.uuid + tone;
    if (!tinted.has(k)) {
      const t = m.clone(), c = new THREE.Color(TONES[tone]).convertSRGBToLinear();
      if (t.emissive) { t.emissive = c; t.emissiveIntensity = 0.9; } else t.color = c;
      if (t.transparent) t.opacity = Math.max(t.opacity, 0.6);
      if (ON_TOP[tone]) t.depthTest = false;   // drawn over whatever hides it
      tinted.set(k, t);
    }
    return tinted.get(k);
  };

  /* where a mesh sits: bogie 1/2, coach axle 1-4 (null when not at an axle), side L/R (null at centre) */
  const v3 = new THREE.Vector3();
  function placeOf(mesh, root) {
    const p = root.worldToLocal(mesh.getWorldPosition(v3));
    const bogie = (root.position.x > 0) === BOGIE1_AT_PLUS_X ? 1 : 2;
    const axle = Math.abs(p.x) > 0.5 ? (bogie - 1) * 2 + ((p.x > 0) === BOGIE1_AT_PLUS_X ? 1 : 2) : null;
    const side = Math.abs(p.z) > 0.2 ? ((p.z < 0) === BOGIE1_AT_PLUS_X ? 'L' : 'R') : null;
    return { bogie, axle, side };
  }

  function meshesFor(code, loc) {
    const id = ID_OF[code], all = [];
    V.parts.filter(p => p.id === id).forEach(p => { if (p.bogieRoot && loc && (loc.axle || loc.side)) V.splitPlaces(p.g); });   // each axle and side apart, so one can be tinted
    V.parts.filter(p => p.id === id).forEach(p => p.g.traverse(o => { if (o.isMesh) all.push({ o, root: p.bogieRoot }); }));
    if (!loc || !all.some(m => m.root)) return all.map(m => m.o);
    const match = keys => all.filter(m => {
      if (!m.root) return false;
      const at = placeOf(m.o, m.root);
      return keys.every(k => loc[k] == null || (k === 'side' && loc.side === 'centre') || at[k] === loc[k]);
    }).map(m => m.o);
    for (const keys of [['bogie', 'axle', 'side'], ['bogie', 'axle'], ['bogie']]) {
      const found = match(keys);
      if (found.length) return found;
    }
    return all.map(m => m.o);
  }

  function locationOf(code) {
    const p = context && (context.parts || []).find(x => x.part_id === code && x.location);
    if (!p) return null;
    const l = p.location;
    return { bogie: l.bogie || (l.axle ? Math.ceil(l.axle / 2) : null), axle: l.axle || null, side: l.side || null };
  }

  function apply(v, ctx) {
    context = ctx || null;
    const S = V.state;
    if (v.cars) V.setCars(v.cars);
    const pos = v.coach_position ? +v.coach_position.slice(1) : null;
    const type = v.coach_type || (pos ? FORMATION[pos - 1] : null);
    if (type && type !== S.type) V.setCoach(type, pos || undefined);
    else if (pos && pos !== S.pos) { S.pos = pos; V.updateCoachUI(); }

    V.preset(v.camera ? CAMERAS[v.camera] : S.preset);   // resets layers and explode to the preset's own
    if (v.isolate_layers && v.isolate_layers.length) {
      S.iso = v.isolate_layers.length === 1 ? v.isolate_layers[0] : null;
      for (let L = 1; L <= 6; L++) S.vis[L] = v.isolate_layers.includes(L);
      V.renderLayers();
    }
    if (v.explode != null) V.setExplode(v.explode / 100);
    V.setMode(v.appearance || 'classic');

    tint.forEach((tone, o) => { if (ON_TOP[tone]) o.renderOrder = 0; });
    tint = new Map();
    const located = {};
    (v.highlight || []).forEach(h => meshesFor(h.part_id, h.location || locationOf(h.part_id)));   // cut first: a cut replaces meshes
    (v.highlight || []).forEach(h => {
      const loc = h.location || locationOf(h.part_id);
      if (loc) located[h.part_id] = loc;
      meshesFor(h.part_id, loc).forEach(o => tint.set(o, h.tone));
    });
    // fault and suspect parts are drawn after the rest (under the light glows at 4-5) so they show
    // through whatever is in front of them, e.g. a wheel in front of an inboard axle box
    tint.forEach((tone, o) => { if (ON_TOP[tone]) o.renderOrder = 3; });
    // frame the step's located part: its focus part, else the first located highlight
    const at = (v.focus_part && (located[v.focus_part] || locationOf(v.focus_part))) || Object.values(located)[0];
    if (at && at.bogie && S.preset === 'bogie') {   // the bogie preset frames the -x bogie
      const rootX = ((at.bogie === 1) === BOGIE1_AT_PLUS_X ? 1 : -1) * Math.abs(V.parts.find(p => p.bogieRoot).bogieRoot.position.x);
      V.cam.tTgt.x = rootX - 1.15;
    }
    if (at && (at.side === 'L' || at.side === 'R') && ['iso', 'assembled', 'side', 'under', 'bogie'].includes(S.preset)) {
      const sideZ = (at.side === 'L') === BOGIE1_AT_PLUS_X ? -1 : 1;   // these presets look from +z
      if (Math.sign(Math.cos(V.cam.tYaw)) !== sideZ) V.cam.tYaw = Math.PI - V.cam.tYaw;
    }
    hideCard();
    if (v.focus_part && ID_OF[v.focus_part]) V.select(ID_OF[v.focus_part], false);
    else V.deselect();
    V.applyMaterials();
    pulse = !!v.pulse;
    nameParts(v, located);
    clearTimeout(fly.wait); fly.until = 0;
    if (v.zoom && v.focus_part) fly.wait = setTimeout(() => flyTo(v.focus_part, at), 700);   // the preset's wide view first
  }

  /* names: only the parts the step shows, each at its own meshes, in the colour of its tone */
  // the coach's own short name (a DTC's PRM toilet is another coach's bio-toilet), else the component's
  const nameOf = id => (V.PINS[V.state.type].find(p => p[0] === id) || [])[1] || COMP_MAP[id].name.replace(/\s*\([^)]*\)/g, '').split(/[:,]| with | and /)[0];
  const at3 = new THREE.Vector3();
  function nameParts(v, located) {
    const S = V.state;
    if (v.labels !== 'focus' && v.labels !== 'step') { if (S.callouts) { S.callouts = null; S.labels = true; } return; }
    const tones = Object.fromEntries((v.highlight || []).map(h => [h.part_id, h.tone]));
    const codes = [...new Set([v.focus_part, ...(v.labels === 'step' ? Object.keys(tones) : [])])].filter(c => c && ID_OF[c]);
    const items = codes.map(c => ({ id: ID_OF[c], label: nameOf(ID_OF[c]), tone: TONES[tones[c]],
      meshes: meshesFor(c, located[c] || locationOf(c)), at: new THREE.Vector3() }));
    S.labels = v.labels;
    S.callouts = () => {
      const picked = S.sel && !items.some(i => i.id === S.sel)   // a part the user clicked is named too
        ? [{ id: S.sel, label: nameOf(S.sel), meshes: meshesFor(CODE_OF[S.sel]), at: new THREE.Vector3() }] : [];
      return [...items, ...picked].filter(it => {
        let best = Infinity;   // a part in several places is named at the one nearest to where the camera looks
        it.meshes.forEach(o => {
          if (!shown(o)) return;
          at3.copy(spotOf(o.geometry)).applyMatrix4(o.matrixWorld);
          const d = at3.distanceToSquared(V.cam.tgt);
          if (d < best) { best = d; it.at.copy(at3); }
        });
        return best < Infinity;
      });
    };
  }
  /* where a pointer lands: the middle of the mesh, or for a long or joined one (both doors in one mesh) its own point nearest to that */
  const spots = new WeakMap();
  function spotOf(g) {
    if (spots.has(g)) return spots.get(g);
    if (!g.boundingSphere) g.computeBoundingSphere();
    const c = g.boundingSphere.center.clone(), pos = g.attributes.position;
    if (g.boundingSphere.radius > .8 && pos) {
      const p = new THREE.Vector3(), near = new THREE.Vector3(); let best = Infinity;
      for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); const d = p.distanceToSquared(c); if (d < best) { best = d; near.copy(p); } }
      c.copy(near);
    }
    spots.set(g, c); return c;
  }
  const shown = o => { let x = o; for (; x.parent; x = x.parent) if (!x.visible) return false; return !!x.isScene; };   // and still on the coach

  /* zoom: fly in to a part, keeping the preset's direction. The preset's explode moves the meshes for
     a moment, so the target follows their bounds for 1.6 s. */
  const fly = { wait: 0, until: 0, frames: 0, meshes: [] };
  const box = new THREE.Box3(), mid = new THREE.Vector3(), size = new THREE.Vector3();
  function flyTo(code, loc) {
    fly.meshes = meshesFor(code, loc).filter(o => o.visible);
    if (!fly.meshes.length) return;
    // a part on both bogies (calipers, axle boxes): fly to the bogie the preset already looks at
    const roots = new Set(V.parts.map(p => p.bogieRoot).filter(Boolean));
    const rootOf = o => { for (let x = o; x; x = x.parent) if (roots.has(x)) return x; return null; };
    const near = new Map();
    fly.meshes.forEach(o => { const r = rootOf(o); if (r) near.set(r, Math.abs(r.getWorldPosition(v3).x - V.cam.tTgt.x)); });
    if (near.size > 1) {
      const best = [...near].sort((a, b) => a[1] - b[1])[0][0];
      fly.meshes = fly.meshes.filter(o => rootOf(o) === best);
    }
    // the pneumatic panels: fly to the brake skid, square-on to the side its cocks are on (a turned coach has it on the other side)
    const face = fly.meshes.filter(o => o.userData.face);
    if (face.length) {
      fly.meshes = face; box.makeEmpty(); face.forEach(o => box.expandByObject(o)); box.getCenter(mid);
      const yaw = mid.z < 0 ? Math.PI - .25 : -.25, turn = 2 * Math.PI;
      V.cam.tYaw = yaw + turn * Math.round((V.cam.tYaw - yaw) / turn); V.cam.tPitch = .05;
    }
    fly.until = performance.now() + 1600; fly.frames = 0;
    requestAnimationFrame(follow);
  }
  function follow() {
    // at least a few frames, however slow they come (software WebGL can take over a second for one)
    if (!fly.until || (performance.now() > fly.until && fly.frames >= 4)) return;
    fly.frames++;
    box.makeEmpty(); fly.meshes.forEach(o => box.expandByObject(o));
    box.getCenter(mid); box.getSize(size);
    V.cam.tTgt.copy(mid);
    V.cam.tDist = Math.max(4, Math.min(30, size.length() * (fly.meshes[0].userData.face ? 1.3 : 1.6) + (fly.meshes[0].userData.face ? 1.6 : 2.5)));
    requestAnimationFrame(follow);
  }

  /* pulse: the fault tint breathes while a scene shows it */
  let pulse = false, breathed = 0;
  (function breathe(t) {
    if (pulse && t - breathed > 60) { breathed = t; V.wake(1); }   // the viewer draws only when asked to: 15 times a second is enough here
    if (pulse) tinted.forEach((m, k) => { if (k.endsWith('fault') && m.emissive) m.emissiveIntensity = 0.55 + 0.45 * Math.sin(t / 260); });
    requestAnimationFrame(breathe);
  })(0);

  /* "This part in this case" card, shown when the user clicks a part while a case is loaded */
  const card = document.createElement('div');
  card.id = 'vbcase'; card.hidden = true;
  document.getElementById('stage').appendChild(card);
  function hideCard() { card.hidden = true; }
  function el(tag, text, attrs) { const e = document.createElement(tag); if (text) e.textContent = text; Object.assign(e, attrs || {}); return e; }
  function showCard(code) {
    if (!context || !code) return hideCard();
    const entries = (context.parts || []).filter(p => p.part_id === code);
    card.replaceChildren();
    const x = el('button', '✕', { title: 'Close', onclick: hideCard });
    card.append(x, el('div', entries.length ? STR.inCase : STR.otherPart, { className: 'k' }),
      el('b', `${code} · ${COMP_MAP[ID_OF[code]].name}`));
    entries.forEach(p => {
      const l = p.location || {}, where = [l.coach_position && coachLabel(+l.coach_position.slice(1)), l.bogie && `${STR.bogie} ${l.bogie}`, l.axle && `${STR.axle} ${l.axle}`, l.side].filter(Boolean).join(', ');
      card.append(el('p', [STR.roles[p.role] || p.role, where].filter(Boolean).join(' · ')));
      if (p.note) card.append(el('p', p.note));
    });
    const n = context.related && context.related[code];
    card.append(el('a', STR.related + (n != null ? ` (${n})` : ''), { href: '/cases?part=' + encodeURIComponent(code), target: '_top' }));
    card.style.setProperty('--vb-tone', TONES[ROLE_TONE[entries[0] && entries[0].role] || 'info']);
    card.hidden = false;
  }

  window.__vbOnTop = o => !!ON_TOP[tint.get(o)];
  window.__vbOnClick = id => {
    post({ type: 'vb:partSelected', part: CODE_OF[id] });
    showCard(CODE_OF[id]);
  };

  addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const d = e.data || {};
    if (d.type === 'vb:view') apply(d, d.context);
  });

  /* deep link (coach= alone is already handled by the viewer's own init) */
  const q = new URLSearchParams(location.search);
  if (q.get('ui') === 'min') document.body.classList.add('noside');
  try {
    const t = localStorage.getItem('cma.theme');   // follow the app's light/dark setting
    if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) V.setDark(true);
  } catch (e) { /* storage blocked: keep the light default */ }
  if (['pos', 'part', 'cam', 'iso', 'explode', 'look', 'hl'].some(k => q.has(k))) {
    const parseWhere = w => {
      if (!w) return null;
      const loc = {};
      w.split('-').forEach(t => {
        if (/^B[12]$/.test(t)) loc.bogie = +t[1];
        else if (/^A[1-4]$/.test(t)) loc.axle = +t[1];
        else if (/^(L|R|centre)$/.test(t)) loc.side = t;
      });
      if (loc.axle && !loc.bogie) loc.bogie = Math.ceil(loc.axle / 2);
      return loc;
    };
    apply({
      coach_type: (q.get('coach') || '').toUpperCase() || undefined,
      coach_position: q.get('pos') || undefined,
      focus_part: q.get('part') || undefined,
      camera: q.get('cam') || undefined,
      isolate_layers: q.get('iso') ? q.get('iso').split(',').map(Number) : undefined,
      explode: q.has('explode') ? +q.get('explode') : undefined,
      appearance: q.get('look') || undefined,
      highlight: q.get('hl') ? q.get('hl').split(',').map(s => {
        const [part_id, tone, where] = s.split(':');
        return { part_id, tone: TONES[tone] ? tone : 'fault', location: parseWhere(where) };
      }) : undefined
    });
  }

  window.__vb = { apply, get tint() { return tint; } };   // for the bridge tests
  post({ type: 'vb:ready' });
})();
