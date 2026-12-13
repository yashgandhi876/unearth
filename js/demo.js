// The live demo: a Mac-style Unearth panel searching a folder of made-up files, all in this browser.
import { Engine } from './engine.js';

const EXAMPLES = ['my March electricity bill', 'passport', 'wifi bill', 'rent agreement', 'beach photos', 'flight to hawaii',
  'kafka config', 'pay stub', 'mac and cheese recipe', 'headphones invoice'];
const PILLS = [['All', null], ['Documents', ['Document', 'Note', 'Email']], ['PDFs', ['PDF']], ['Photos', ['Image']],
  ['Sheets', ['Spreadsheet']], ['Code', ['Code']]];
const ICON = { PDF: '📄', Image: '🖼️', Document: '📝', Spreadsheet: '📊', Note: '🗒️', Code: '⌘', Email: '✉️', File: '📁' };

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
};

export async function mountDemo(root, { autoType = true } = {}) {
  // The page may be opened straight from Finder (file://), where fetch is blocked, so the data also ships as a script.
  const index = globalThis.UNEARTH_DEMO || await fetch(new URL('../demo/index.json', import.meta.url)).then(r => r.json());
  const engine = new Engine(index);
  let pill = 0, selected = 0, last = null, modelState = 'idle', seq = 0, typing = false;

  const input = h('input', { class: 'ud-input', type: 'search', placeholder: 'Type here: “passport”, “wifi bill”, anything…',
    'aria-label': 'Search the sample files', autocomplete: 'off', spellcheck: 'false' });
  const spinner = h('span', { class: 'ud-spin', 'aria-hidden': 'true' });
  const pills = h('div', { class: 'ud-pills', role: 'tablist', 'aria-label': 'File type' });
  const chips = h('div', { class: 'ud-chips', 'aria-live': 'polite' });
  const list = h('div', { class: 'ud-list', role: 'listbox', 'aria-label': 'Results' });
  const status = h('span', { class: 'ud-status' });
  const count = h('span', { class: 'ud-count', 'aria-live': 'polite' });
  const sheet = h('div', { class: 'ud-sheet', hidden: true });

  PILLS.forEach(([label], i) => pills.append(h('button', { class: 'ud-pill', role: 'tab', 'aria-selected': i === 0 ? 'true' : 'false',
    onclick: () => { pill = i; [...pills.children].forEach((b, j) => b.setAttribute('aria-selected', j === i)); run(); } }, label)));

  const panel = h('div', { class: 'ud-panel' },
    h('div', { class: 'ud-titlebar' }, h('i'), h('i'), h('i'), h('span', {}, 'Unearth — sample folder /Users/you')),
    h('div', { class: 'ud-field' }, h('span', { class: 'ud-glass', 'aria-hidden': 'true' }), input, spinner),
    pills, chips, list,
    h('div', { class: 'ud-footer' }, status, h('span', { class: 'ud-grow' }), count,
      h('span', { class: 'ud-keys' }, h('kbd', {}, '↩'), ' Open  ', h('kbd', {}, '⌘↩'), ' Show in Finder')),
    sheet);
  root.replaceChildren(panel);

  const setStatus = () => {
    status.replaceChildren(
      modelState === 'ready' ? h('span', { class: 'ud-dot ok' }) : h('span', { class: 'ud-dot' }),
      modelState === 'ready' ? 'Meaning model on this device · nothing sent anywhere'
        : modelState === 'loading' ? `Loading the meaning model · ${status.dataset.mb || 0} of 44 MB · only once`
        : modelState === 'failed' ? (location.protocol === 'file:' ? 'Words only when opened as a file · suggested searches still use meaning'
          : 'Words only (the meaning model could not load in this browser)')
        : modelState === 'waiting' ? h('span', {}, 'Words only for now · ',
            h('button', { class: 'ud-load', onclick: () => { modelState = 'idle'; loadModel(true); } }, 'Load meaning model (44 MB)'))
        : `${index.files.length} made-up files · your own search loads the model (44 MB, once)`);
  };
  setStatus();

  // The model is 44 MB, so it loads only when someone types their own search, and never by itself on a metered connection.
  const frugal = () => { const c = navigator.connection; return !!c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '')); };
  const loadModel = (asked = false) => {
    if (modelState !== 'idle' && modelState !== 'waiting') return;
    // Browsers block loading the model from a file:// page; say so instead of logging an error.
    if (location.protocol === 'file:') { modelState = 'failed'; setStatus(); return; }
    if (!asked && frugal()) { modelState = 'waiting'; setStatus(); return; }
    modelState = 'loading'; setStatus();
    engine.loadModel((p, got) => { status.dataset.mb = Math.round((got || 0) / 1e6); if (modelState === 'loading') setStatus(); })
      .then(() => { modelState = 'ready'; setStatus(); if (input.value.trim()) run(); })
      .catch(e => { console.warn('model failed', e); modelState = 'failed'; setStatus(); });
  };

  function renderExamples() {
    root.dispatchEvent(new CustomEvent('ud-results', { detail: { query: '', names: [] } }));
    chips.replaceChildren();
    count.textContent = '';
    list.replaceChildren(h('div', { class: 'ud-empty' },
      h('p', { class: 'ud-empty-title' }, 'Describe the file you want'),
      h('p', { class: 'ud-empty-sub' }, 'Search by what’s inside a file — words in PDFs, scans, photos, docs and code.'),
      h('div', { class: 'ud-examples' }, EXAMPLES.slice(0, 6).map(ex =>
        h('button', { class: 'ud-example', onclick: () => { input.value = ex; input.focus(); run(); } }, ex)))));
  }

  async function run() {
    const text = input.value.trim();
    const kinds = PILLS[pill][1];
    if (!text && !kinds) { last = null; renderExamples(); return; }
    const my = ++seq;
    spinner.classList.add('on');
    const raw = text || (kinds ? kinds[0].toLowerCase() + 's' : '');
    const r = await engine.search(raw.replace(/^documents$/, 'docx'), { limit: 20 });
    if (my !== seq) return;
    spinner.classList.remove('on');
    if (kinds) r.results = r.results.filter(x => kinds.includes(x.file.kind));
    // While the intro types itself, don't flash "No matches" for half-typed words.
    if (!r.results.length && typing) return;
    last = r; selected = 0;
    render();
  }

  function render() {
    const r = last;
    root.dispatchEvent(new CustomEvent('ud-results', { detail: { query: input.value.trim(), names: r.results.map(x => x.file.name) } }));
    chips.replaceChildren(...r.query.chips.map(c => h('span', { class: 'ud-chip' }, c)));
    if (r.query.chips.length) chips.prepend(h('span', { class: 'ud-chips-label' }, 'Understood'));
    count.textContent = r.results.length ? `${r.results.length} result${r.results.length === 1 ? '' : 's'}` : '';
    if (!r.results.length) {
      list.replaceChildren(h('div', { class: 'ud-none' }, h('p', { class: 'ud-empty-title' }, `No matches for “${input.value}”`),
        h('p', { class: 'ud-empty-sub' }, 'Try what the file is about, a company on it, or a month. Or pick an example below.'),
        h('div', { class: 'ud-examples' }, EXAMPLES.slice(4, 8).map(ex => h('button', { class: 'ud-example', onclick: () => { input.value = ex; run(); } }, ex)))));
      return;
    }
    list.replaceChildren(...r.results.map((res, i) => row(res, i)));
  }

  function row(res, i) {
    const f = res.file;
    const el = h('div', { class: 'ud-row' + (i === selected ? ' sel' : ''), role: 'option', 'aria-selected': i === selected, tabindex: -1,
      style: `--i:${i}`, onclick: () => { selected = i; [...list.children].forEach((c, j) => c.classList.toggle('sel', j === i)); },
      ondblclick: () => openFile(res) },
      h('div', { class: 'ud-thumb k-' + f.kind }, ICON[f.kind] || '📁'),
      h('div', { class: 'ud-body' },
        h('div', { class: 'ud-name' }, h('b', {}, f.name), h('span', { class: 'ud-badge k-' + f.kind }, f.kind),
          h('span', { class: 'ud-grow' }), h('span', { class: 'ud-date' }, fmtDate(f.modified))),
        h('div', { class: 'ud-snip' }, res.snippet.map(p => p.hit ? h('mark', {}, p.text) : p.text)),
        h('div', { class: 'ud-path' }, h('span', { 'aria-hidden': 'true' }, '📁 '), res.path.replace(index.home, '~'))),
      h('div', { class: 'ud-actions' },
        h('button', { class: 'ud-btn primary', onclick: e => { e.stopPropagation(); openFile(res); } }, 'Open'),
        h('button', { class: 'ud-btn', onclick: e => { e.stopPropagation(); reveal(res); } }, 'Show in Finder')));
    return el;
  }

  // "Open" shows what Unearth read inside the file; "Show in Finder" shows where it lives.
  function openFile(res) {
    const f = res.file;
    showSheet(h('div', { class: 'ud-doc' },
      h('div', { class: 'ud-doc-head' }, h('b', {}, f.name), h('span', {}, f.how)),
      h('pre', { class: 'ud-doc-text' }, f.text || 'No text in this file. Unearth found it by its name and folder.'),
      h('p', { class: 'ud-doc-note' }, 'On your Mac this opens the real file in its app.')));
  }

  function reveal(res) {
    const parts = res.path.split('/').filter(Boolean);
    showSheet(h('div', { class: 'ud-finder' },
      h('div', { class: 'ud-finder-bar' }, parts.slice(0, -1).map((p, i) => [h('span', {}, p), i < parts.length - 2 ? h('em', {}, '›') : null])),
      h('div', { class: 'ud-finder-file' }, h('span', { class: 'ud-thumb small k-' + res.file.kind }, ICON[res.file.kind] || '📁'), parts.at(-1)),
      h('code', { class: 'ud-finder-path' }, res.path),
      h('p', { class: 'ud-doc-note' }, 'On your Mac, Finder opens with this file selected.')));
  }

  function showSheet(content) {
    sheet.replaceChildren(h('div', { class: 'ud-sheet-card', role: 'dialog', 'aria-modal': 'true' },
      h('button', { class: 'ud-sheet-close', 'aria-label': 'Close', onclick: hideSheet }, '×'), content));
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('on'));
    sheet.querySelector('.ud-sheet-close').focus();
  }
  function hideSheet() { sheet.classList.remove('on'); setTimeout(() => { sheet.hidden = true; input.focus(); }, 160); }
  sheet.addEventListener('click', e => { if (e.target === sheet) hideSheet(); });

  let t;
  input.addEventListener('input', () => { if (!engine.saved[engine.parse(input.value).text]) loadModel(); clearTimeout(t); t = setTimeout(run, 70); stopAuto(); });
  input.addEventListener('keydown', e => {
    if (!sheet.hidden && e.key === 'Escape') { hideSheet(); return; }
    if (!last?.results.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      selected = Math.max(0, Math.min(last.results.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1)));
      [...list.children].forEach((c, j) => { c.classList.toggle('sel', j === selected); c.setAttribute('aria-selected', j === selected); });
      list.children[selected]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const res = last.results[selected];
      if (res) (e.metaKey || e.ctrlKey ? reveal : openFile)(res);
    } else if (e.key === 'Escape') { input.value = ''; run(); }
  });
  document.addEventListener('keydown', e => { if (!sheet.hidden && e.key === 'Escape') hideSheet(); });

  renderExamples();

  // A gentle self-typing intro once the demo scrolls into view, stopped by any interaction.
  let autoTimer = null, autoStopped = !autoType;
  function stopAuto() { autoStopped = true; typing = false; clearTimeout(autoTimer); }
  root.addEventListener('pointerdown', stopAuto);
  // After the example types itself, hand over: a "your turn" bubble on the search box until someone uses it.
  const nudge = h('button', { class: 'ud-nudge', type: 'button' }, '✍️  Your turn: click here and type any search');
  nudge.addEventListener('click', () => { input.value = ''; input.focus(); run(); hideNudge(); });
  root.querySelector('.ud-field').append(nudge);
  const hideNudge = () => { nudge.classList.remove('show'); root.classList.remove('ud-invite'); };
  const showNudge = () => { if (document.activeElement !== input) { nudge.classList.add('show'); root.classList.add('ud-invite'); } };
  input.addEventListener('focus', hideNudge);
  input.addEventListener('keydown', hideNudge);
  if (!autoType || matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(showNudge, 800);
  if (autoType && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || autoStopped) return;
      io.disconnect();
      const phrase = EXAMPLES[0];
      let i = 0;
      typing = true;
      const step = () => {
        if (autoStopped) return;
        input.value = phrase.slice(0, ++i);
        if (i >= phrase.length) typing = false;
        run();
        if (i < phrase.length) autoTimer = setTimeout(step, 55 + Math.random() * 50);
        else autoTimer = setTimeout(showNudge, 900);
      };
      autoTimer = setTimeout(step, 600);
    }, { threshold: 0.5 });
    io.observe(root);
  }

  // Proof, not a promise: count network requests made while searching (model files excluded, they're a one-time download).
  const sent = document.getElementById('sent');
  if (sent && 'PerformanceObserver' in window) {
    let n = 0;
    new PerformanceObserver(list => {
      // Only requests a script makes (fetch, XHR, beacons) count; the page's own images, fonts and icons don't.
      for (const e of list.getEntries())
        if (/^(fetch|xmlhttprequest|beacon)$/.test(e.initiatorType) && !(new URL(e.name).origin === location.origin && /\/(models|vendor|demo)\//.test(e.name))) sent.textContent = String(++n);
    }).observe({ type: 'resource' });
  }

  return { engine, input, search: q => { input.value = q; stopAuto(); return run(); } };
}

function fmtDate(iso) {
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
