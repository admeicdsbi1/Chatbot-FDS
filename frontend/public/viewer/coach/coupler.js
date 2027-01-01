/* NIDAAN 2027-01-01: shows how the front coupler (DTC) couples and uncouples. The movement is from RNCC Patna's version of this viewer;
   the words are ours. It gives no speeds, distances or torques: those we could not find in the manuals in Nidaan's library. */
(function () {
  const V = window.__coach; if (!V) return;
  const $ = id => document.getElementById(id), stage = $('stage'), btn = $('btnCbc'); if (!stage || !btn) return;
  const IDS = ['front_coupler', 'cbc_knuckle', 'cbc_lock', 'cbc_lift', 'cbc_support', 'cbc_silent', 'cbc_draft'];
  const TINT = { front_coupler: 0xA3A3C8, cbc_knuckle: 0x3F8FC4, cbc_lock: 0xE6C619, cbc_lift: 0x8A3FC0, cbc_support: 0x2FB04A, cbc_silent: 0xC08A50, cbc_draft: 0xC9803A };
  const OPEN = -.75, XC = 12.0, MATE = ['front_coupler', 'cbc_knuckle', 'cbc_lock'], S = { d: 1.2, a: 0, b: 0, la: 0, lb: 0, h: 0 };
  let panel = null, open = false, tinted = true, mate = null, raf = 0, wasCone = false; const mats = {}, mateMats = new Map();
  const part = id => V.parts.find(p => p.id === id), ready = () => V.state.type === 'DTC' && part('cbc_lock');
  const piece = (g, n) => g && g.children.find(c => c.userData.move === n);

  function paint(on) {                                  // one colour for each item, so they can be told apart
    IDS.forEach(id => { const p = part(id); if (!p) return; const m = mats[id] || (mats[id] = new THREE.MeshStandardMaterial({ color: new THREE.Color(TINT[id]).convertSRGBToLinear(), metalness: .2, roughness: .5 }));
      p.g.traverse(o => { if (!o.isMesh || !o.userData.m0) return; if (!o.userData.steel) o.userData.steel = o.userData.m0; o.userData.m0 = on ? m : o.userData.steel; }); });
    V.applyMaterials();
  }
  function dropMate() { if (mate && mate.parent) mate.parent.remove(mate); mate = null; mateMats.forEach(m => m.dispose()); mateMats.clear(); }
  function buildMate() {                                // the other vehicle's coupler: a copy of this one, turned half round
    dropMate(); mate = new THREE.Group(); mate.rotation.y = Math.PI;
    const brown = m => { if (!mateMats.has(m)) { const c = m.clone(); c.color.lerp(new THREE.Color(0x7A3A12).convertSRGBToLinear(), .6); mateMats.set(m, c); } return mateMats.get(m); };
    const copy = o => { const n = o.isMesh ? new THREE.Mesh(o.geometry, brown(o.userData.m0 || o.material)) : new THREE.Group(); n.position.copy(o.position); n.quaternion.copy(o.quaternion); n.scale.copy(o.scale); n.userData.move = o.userData.move; o.children.forEach(k => { if (!k.userData.edge) n.add(copy(k)); }); return n; };
    MATE.forEach(id => { const g = copy(part(id).g); g.userData.id = id; g.position.set(0, 0, 0); g.visible = true; mate.add(g); });
    part(MATE[0]).g.parent.add(mate);
  }
  function pose() {
    if (!ready()) return;
    const k = piece(part('cbc_knuckle').g, 'knuckle'), lift = part('cbc_lift').g, h = piece(lift, 'handle'), s = piece(lift, 'slide');
    if (k) k.rotation.y = S.a; if (h) h.rotation.z = S.h * Math.PI / 2; if (s) s.position.y = S.h * .048;
    part('cbc_lock').g.children.forEach(m => { m.position.y = S.la * .085; });
    if (mate) { mate.position.x = 2 * XC + S.d; mate.children.forEach(g => { if (g.userData.id === 'cbc_knuckle') { const q = piece(g, 'knuckle'); if (q) q.rotation.y = S.b; } if (g.userData.id === 'cbc_lock') g.children.forEach(m => { m.position.y = S.lb * .085; }); }); }
    V.wake();
  }
  /* each step: [seconds, what it says, end values, 'lin' for a steady movement] */
  const COUPLE = { start: { d: 1.2, a: 0, b: 0, la: 0, lb: 0, h: 0 }, steps: [
    [2.2, 'Two vehicles stand apart. First check that the two couplers are in line.', {}],
    [2.0, 'The knuckles are opened. A knuckle must be open to let the other one in.', { a: OPEN, b: OPEN, la: 1, lb: 1 }],
    [3.8, 'The vehicles move together slowly. The arm of each head leads the other head to its place.', { d: .12 }, 'lin'],
    [2.0, 'The knuckles push each other shut. Each one is now hooked behind the other.', { d: 0, a: 0, b: 0 }, 'lin'],
    [1.8, 'A lock drops behind each knuckle, so it cannot open.', { la: 0, lb: 0 }],
    [.4, 'The draft gear takes the small knock.', { d: -.012 }], [1.2, 'The draft gear takes the small knock.', { d: 0 }],
    [1.6, 'A gentle pull: the knuckles hold.', { d: .014 }],
    [1.2, 'Coupled. Check the telltale recess and see that the handle is locked. The air hoses are joined separately.', { d: 0 }]] };
  const UNCOUPLE = { start: { d: 0, a: 0, b: 0, la: 0, lb: 0, h: 0 }, steps: [
    [2.0, 'Coupled. The couplers must not be pulling on each other, or the lock will stay jammed.', {}],
    [1.6, 'The vehicles are pressed together a little. That frees the lock.', { d: -.012 }],
    [2.2, 'The locking screw is loosened and the handle is turned up.', { h: 1 }],
    [1.8, 'The rod lifts the lock. This knuckle is now free to turn.', { la: 1 }],
    [2.0, 'The vehicles move apart. The free knuckle swings open and lets the other one out.', { d: .12, a: OPEN }, 'lin'],
    [3.2, 'They are apart. This knuckle stays open, ready to couple again.', { d: 1.2 }, 'lin'],
    [1.2, 'The handle goes back down and is locked.', { h: 0 }]] };
  const OPENING = [[1.1, 'The handle is turned up.', { h: 1 }], [.7, 'The lock is lifted clear.', { la: 1 }], [1.1, 'The knuckle swings open on its pin.', { a: OPEN }], [.9, 'The knuckle is open.', { h: 0 }]];
  const CLOSING = [[1.1, 'The knuckle is pushed shut.', { a: 0, h: 0 }], [.7, 'The lock drops behind it. It is closed and locked.', { la: 0 }]];
  const say = t => { const e = panel && panel.querySelector('[data-a=step]'); if (e && e.textContent !== t) e.textContent = t; };
  function stop(reset) { cancelAnimationFrame(raf); raf = 0; dropMate(); if (reset) { Object.assign(S, { d: 0, a: 0, b: 0, la: 0, lb: 0, h: 0 }); open = false; pose(); say(''); labels(); } }
  function run(steps, start) {
    cancelAnimationFrame(raf); Object.assign(S, start || {}); let i = 0, t0 = performance.now(), from = Object.assign({}, S);
    const tick = now => {
      if (!ready() || V.state.run) { hide(); return; }
      const [sec, text, to, lin] = steps[i], u = Math.min(1, Math.max(0, (now - t0) / (sec * 1000))), e = lin ? u : u * u * (3 - 2 * u);
      for (const k in to) S[k] = from[k] + (to[k] - from[k]) * e;
      say(text); pose();
      if (u >= 1) { i++; t0 = now; from = Object.assign({}, S); if (i >= steps.length) { raf = 0; open = S.a < -.1; labels(); return; } }
      raf = requestAnimationFrame(tick);
    };
    pose(); raf = requestAnimationFrame(tick);
  }
  const look = (yaw, pitch, dist, x, z) => { Object.assign(V.cam, { tYaw: yaw, tPitch: pitch, tDist: dist }); V.cam.tTgt.set(x, 1.1, z); V.wake(); };
  function play(seq) { stop(true); buildMate(); look(.28, 1.18, 5.4, XC - .1, .5); run(seq.steps, seq.start); }
  const cone = off => { const c = $('tCone'); if (c && c.checked !== off) { c.checked = off; c.dispatchEvent(new Event('change')); } };
  function labels() { if (!panel) return; panel.querySelector('[data-a=knuckle]').textContent = open ? 'Close the knuckle' : 'Open the knuckle'; panel.querySelector('[data-a=tint]').textContent = tinted ? 'Show as steel' : 'Show in colours'; }
  function show() {
    if (V.state.run) V.setRun(false);
    if (V.state.type !== 'DTC') V.setCoach('DTC');
    V.preset('assembled'); V.deselect();
    if (!panel) {
      panel = document.createElement('aside'); panel.id = 'cbcPanel'; panel.setAttribute('aria-label', 'Front coupler');
      panel.innerHTML = '<div class="cph"><b>Front coupler: how it works</b><button data-a="close" aria-label="Close">&times;</button></div><p data-a="step" aria-live="polite"></p><div class="cpr"><button data-a="couple">Play coupling</button><button data-a="uncouple">Play uncoupling</button><button data-a="knuckle"></button><button data-a="tint"></button></div><p class="cps">The colours only tell the parts apart. Follow the maintenance manual for the real work.</p>';
      stage.appendChild(panel);
      panel.onclick = e => { const a = (e.target.closest('button') || { dataset: {} }).dataset.a; if (a === 'close') hide(); else if (a === 'couple') play(COUPLE); else if (a === 'uncouple') play(UNCOUPLE);
        else if (a === 'knuckle') { const w = !open; if (mate) stop(true); open = w; run(w ? OPENING : CLOSING); labels(); } else if (a === 'tint') { tinted = !tinted; if (mate) stop(true); paint(tinted); labels(); } };
    }
    if (panel.hidden !== false || !panel.dataset.on) wasCone = !!V.state.noCone;
    panel.hidden = false; panel.dataset.on = '1'; V.state.cbc = true; stage.classList.add('cbc'); cone(true); stop(true); paint(tinted); look(1.0, .8, 4.6, 11.9, .1);
    say('The hooked jaw is the knuckle. Press “Play coupling” to see two couplers join.');
  }
  function hide() { stop(true); if (!panel || !panel.dataset.on) return; panel.hidden = true; delete panel.dataset.on; V.state.cbc = false; stage.classList.remove('cbc'); paint(false); cone(wasCone); }
  btn.onclick = show;
  window.__cbc = { show, hide, play: n => play(n === 'uncouple' ? UNCOUPLE : COUPLE), set: o => { cancelAnimationFrame(raf); Object.assign(S, o); pose(); }, S };
})();
