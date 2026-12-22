/* part-panel.js — Nidaan: what the library says about the part being inspected.
   When a part is opened in the Inspector, this adds
     - an action row under its title: ask the Maintenance Assistant about it, its related
       cases, and how many library passages name it;
     - "From the library": the troubleshooting tables, instructions, schedules and manual
       sections that name the part, grouped by kind, each opening its PDF at the page.
   The references come from part-refs.json, built by ingest/build_part_refs.py from the
   knowledge base with the same part names the chat uses. They point to where to read;
   values and steps are on the page itself. Loaded after coach.js, called through the
   window.__vbOnInspect hook in its select(). */
(function () {
  'use strict';
  const V = window.__coach;
  if (window.__NO3D || !V) return;

  const KIND = {
    troubleshooting: 'Troubleshooting',
    instruction: 'Instructions, alterations and corrections',
    schedule: 'Schedules',
    manual: 'Manuals',
    report: 'Reports and studies'
  };
  const STR = {
    card: 'Component card', trouble: 'Troubleshoot', ask: 'Ask about this part', related: 'Related cases', refs: n => `${n} library reference${n === 1 ? '' : 's'}`,
    none: 'No library passage names this part yet.',
    head: 'From the library', loading: 'Loading library references…', failed: 'Library references could not be loaded.',
    count: (p, d) => `${p} passage${p === 1 ? '' : 's'} in ${d} document${d === 1 ? '' : 's'} name this part. Each link opens the PDF at that page: read values and steps there.`,
    page: 'p.', also: 'also', draft: 'draft'
  };

  let data = null, failed = false, cards = {}, trouble = {};
  fetch('part-refs.json').then(r => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(d => { data = d; render(); }, () => { failed = true; render(); });
  // parts with a component card (built by ingest/build_cards.py): code -> short name
  fetch('cards-index.json').then(r => (r.ok ? r.json() : {})).then(d => { cards = d || {}; render(); }, () => {});
  // parts in the troubleshooting explorer (ingest/build_troubleshoot.py): code -> its place there
  fetch('troubleshoot-index.json').then(r => (r.ok ? r.json() : {})).then(d => { trouble = d || {}; render(); }, () => {});

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'cls') e.className = v; else if (v != null) e.setAttribute(k, v); });
    kids.flat(Infinity).forEach(k => k != null && e.append(k));
    return e;
  }
  const pageUrl = (u, p) => (u ? `${u}#page=${p}` : null);
  const shortName = name => name.replace(/\s*\(.*?\)/g, '').split(/,|:/)[0].trim();
  const askUrl = (code, name) => '/ask?ask=' + encodeURIComponent(`Vande Bharat ${shortName(name)} (${code}): common defects, their causes and the checks to do`);

  let cur = null;   // { code, name }
  window.__vbOnInspect = (code, name) => { cur = { code, name }; render(); };

  function render() {
    const pane = document.getElementById('tab-inspect');
    if (!cur || !pane || !pane.querySelector('.hd')) return;
    pane.querySelectorAll('.vbrefs-bar,.vbrefs').forEach(n => n.remove());
    const refs = (data && data.parts[cur.code]) || [];
    const count = data && data.counts[cur.code];

    const bar = el('div', { cls: 'vbrefs-bar' },
      cards[cur.code] ? el('a', { href: '/parts/' + encodeURIComponent(cur.code), target: '_top', cls: 'vb-act vb-card' }, STR.card) : null,
      trouble[cur.code] ? el('a', { href: '/troubleshoot#' + trouble[cur.code], target: '_top', cls: 'vb-act vb-trouble' }, STR.trouble) : null,
      el('a', { href: askUrl(cur.code, cur.name), target: '_top', cls: 'vb-act' }, STR.ask),
      el('a', { href: '/cases?part=' + encodeURIComponent(cur.code), target: '_top', cls: 'vb-act' }, STR.related),
      data && refs.length ? el('a', { href: '#vbrefs', cls: 'vb-act vb-ghost' }, STR.refs(refs.length)) : null);
    bar.querySelector('.vb-ghost') && bar.querySelector('.vb-ghost').addEventListener('click', e => {
      e.preventDefault(); pane.querySelector('#vbrefs').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    pane.querySelector('.hd').after(bar);

    const sec = el('section', { cls: 'vbrefs', id: 'vbrefs' }, el('h4', null, STR.head));
    if (failed) sec.append(el('p', { cls: 't' }, STR.failed));
    else if (!data) sec.append(el('p', { cls: 't' }, STR.loading));
    else if (!refs.length) sec.append(el('p', { cls: 't' }, STR.none));
    else {
      sec.append(el('p', { cls: 'vbrefs-n' }, STR.count(count.passages, count.documents)));
      (data.kinds || Object.keys(KIND)).forEach(k => {
        const rs = refs.filter(r => r.k === k);
        if (!rs.length) return;
        sec.append(el('div', { cls: 'vbrefs-k', 'data-kind': k }, KIND[k] || k));
        rs.forEach(r => {
          const d = data.docs[r.d] || { t: r.d, u: '' };
          const sect = r.s && r.s.split(' › ').pop(), same = sect && d.t.toLowerCase().startsWith(sect.toLowerCase().slice(0, 40));
          const where = [STR.page + ' ' + r.p, !same && sect].filter(Boolean).join(' · ');
          const item = el('a', { cls: 'vbref', href: pageUrl(d.u, r.p), target: '_blank', rel: 'noopener' },
            el('b', null, d.t, d.draft ? el('span', { cls: 'vbdraft' }, STR.draft) : null),
            el('span', { cls: 'vbwhere' }, where),
            el('q', null, r.x));
          const more = (r.more || []).length ? el('div', { cls: 'vbmore' }, STR.also + ' ',
            r.more.map((p, i) => [i ? ', ' : '', el('a', { href: pageUrl(d.u, p), target: '_blank', rel: 'noopener' }, STR.page + ' ' + p)])) : null;
          sec.append(el('div', { cls: 'vbref-w' }, item, more));
        });
      });
    }
    pane.append(sec);
  }

  // the part shown before this script loaded (the viewer opens with one selected)
  if (V.state.sel) {
    const c = COMPONENTS.find(x => x.id === V.state.sel);
    if (c) window.__vbOnInspect(c.code, c.name);
  }
  window.__vbRefs = { get data() { return data; } };   // for the tests
})();
