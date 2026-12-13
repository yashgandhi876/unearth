// Two visuals for the page: files scattered around the demo that fly into the results when found,
// and a scanned receipt being read word by word. Plain DOM and CSS, nothing loaded.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// A. Scattered files → found
// ---------------------------------------------------------------------------------------------
const PILE = [
  // name, kind, left %, top %, rotation. Top row above the panel, the rest peeking out from behind its sides.
  ['Cascade_Power_Mar_2026.pdf', 'PDF', 8, -6, -5],
  ['IMG_2041.HEIC', 'Image', 33, -8, 4],
  ['application.yml', 'Code', 58, -5, -3],
  ['Passport_scan.png', 'Image', 83, -7, 6],
  ['Lumen_Health_Plan_2026.pdf', 'PDF', 97, 10, 6],
  ['recipes.txt', 'Note', 99, 26, -5],
  ['PacificAir_Boarding_Pass_PDX-HNL.pdf', 'PDF', 96, 42, 4],
  ['Paystub_Feb_2026.pdf', 'PDF', 99, 58, -6],
  ['Tuition_Receipt_Fall_2026.pdf', 'PDF', 96, 74, 5],
  ['Northwind_Fiber_Mar_2026.pdf', 'PDF', 98, 90, -4],
  ['ShopMart_Invoice_Aurora_Headphones.pdf', 'PDF', 1, 18, -7],
  ['Lease_Agreement_Maple_Ave.docx', 'Document', 0, 40, 5],
  ['Prescription_Dr_Chen_Sep_2026.pdf', 'PDF', 1, 62, -4],
  ['Resume_Alex_Morgan_2026.docx', 'Document', 0, 84, 6],
];

export function mountScatter(host, demoRoot) {
  if (reduced()) return;
  const layer = el('div', 'scatter');
  layer.setAttribute('aria-hidden', 'true');
  const cards = PILE.map(([name, kind, x, y, r], i) => {
    const card = el('div', 'fcard k-' + kind);
    card.style.left = x + '%'; card.style.top = y + '%';
    if (x < 10) card.classList.add('left');
    card.style.setProperty('--r', r + 'deg');
    card.style.setProperty('--d', (5 + (i % 5)) + 's');
    card.style.setProperty('--delay', (i * 60) + 'ms');
    const inner = el('div', 'fcard-in');
    inner.append(el('i'), el('span', null, name.length > 26 ? name.slice(0, 24) + '…' : name));
    card.append(inner);
    card.dataset.name = name;
    layer.append(card);
    return card;
  });
  host.prepend(layer);
  requestAnimationFrame(() => layer.classList.add('in'));

  let lastKey = '';
  demoRoot.addEventListener('ud-results', async e => {
    const { names, query } = e.detail;
    const key = query + '|' + names.slice(0, 3).join();
    if (key === lastKey) return;
    lastKey = key;
    layer.classList.toggle('searching', !!query);
    const top = new Set(names.slice(0, 3));
    for (const card of cards) {
      card.classList.remove('hit', 'gone');
      card.style.transform = '';
      if (top.has(card.dataset.name)) card.classList.add('hit');
    }
    if (!query || !top.size) return;
    await sleep(30);
    // Fly each found file into its row, then let the row glow.
    for (const card of cards.filter(c => c.classList.contains('hit'))) {
      const row = [...demoRoot.querySelectorAll('.ud-row')].find(r => r.querySelector('b')?.textContent === card.dataset.name);
      if (!row) continue;
      const a = card.getBoundingClientRect(), b = row.getBoundingClientRect();
      const dx = (b.left + 56) - a.left, dy = (b.top + b.height / 2) - (a.top + a.height / 2);
      card.style.transform = `translate(${dx}px, ${dy}px) scale(.7)`;
      card.classList.add('gone');
      setTimeout(() => { row.classList.remove('found'); void row.offsetWidth; row.classList.add('found'); }, 520);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// B. A scanned receipt, read word by word
// ---------------------------------------------------------------------------------------------
const RECEIPT = [
  ['h', 'OAKRIDGE ELEMENTARY'],
  ['s', 'Portland, Oregon'],
  ['t', 'TUITION RECEIPT · FALL 2026'],
  ['-'],
  ['r', 'Student', 'Maya Morgan'],
  ['r', 'Grade', 'Grade 2 · Room 14'],
  ['-'],
  ['r', 'Fall tuition', '$6,250'],
  ['r', 'School bus', '$900'],
  ['r', 'Total paid', '$7,150'],
  ['p'],
  ['-'],
  ['s', 'Receipt no. OES-2026-08812'],
  ['s', 'Paid by bank transfer on 10/03/2026'],
];
const QUERY = 'school tuition receipt';
const MATCH = /^(school|fee|fees|receipt|tuition)$/i;

export function mountReceipt(stage) {
  const paper = el('div', 'receipt');
  const scan = el('div', 'scanline');
  const out = el('div', 'ocr-out');
  const outHead = el('div', 'ocr-head');
  outHead.append(el('span', 'ocr-dot'), el('span', 'ocr-label', 'Reading the scan…'));
  const outText = el('div', 'ocr-text');
  const search = el('div', 'ocr-search');
  const q = el('span', 'ocr-q');
  search.append(el('span', 'ocr-glass'), q);
  const found = el('div', 'ocr-found');
  const replay = el('button', 'ocr-replay', '↻ Replay');
  replay.type = 'button';
  out.append(outHead, outText, search, found);

  const lines = [];
  for (const [type, a, b] of RECEIPT) {
    if (type === '-') { paper.append(el('hr')); continue; }
    if (type === 'p') { paper.append(el('div', 'stamp', 'PAID')); continue; }
    const line = el('div', 'rl rl-' + type);
    const words = [];
    for (const part of b ? [a, b] : [a]) {
      const cell = el('span', 'rc');
      for (const w of part.split(' ')) { const s = el('span', 'w', w); words.push(s); cell.append(s, ' '); }
      line.append(cell);
    }
    paper.append(line);
    lines.push({ line, words, text: b ? `${a}  ${b}` : a });
  }
  paper.append(scan);
  stage.append(paper, out, replay);

  let run = 0;
  async function play() {
    const me = ++run;
    stage.classList.remove('done', 'searching');
    outText.replaceChildren(); q.textContent = ''; found.replaceChildren();
    outHead.lastChild.textContent = 'Reading the scan…';
    for (const { words } of lines) for (const w of words) w.classList.remove('seen', 'match');
    if (reduced()) { finish(true); return; }
    paper.style.setProperty('--h', paper.offsetHeight + 'px');
    void stage.offsetWidth;
    stage.classList.add('scanning');
    const total = 2600, t0 = performance.now(), paperBox = paper.getBoundingClientRect();
    // Each line is "seen" as the scan line passes it.
    for (const { line, words, text } of lines) {
      const at = (line.offsetTop + line.offsetHeight / 2) / paperBox.height;
      await sleep(Math.max(0, t0 + at * total - performance.now()));
      if (me !== run) return;
      words.forEach((w, i) => setTimeout(() => w.classList.add('seen'), i * 45));
      const l = el('div', 'ocr-line', text);
      outText.append(l);
    }
    await sleep(Math.max(0, t0 + total - performance.now()) + 300);
    if (me !== run) return;
    stage.classList.remove('scanning');
    outHead.lastChild.textContent = `Text found · ${lines.reduce((n, l) => n + l.words.length, 0)} words`;
    await sleep(500);
    stage.classList.add('searching');
    for (let i = 1; i <= QUERY.length; i++) { if (me !== run) return; q.textContent = QUERY.slice(0, i); await sleep(45 + Math.random() * 40); }
    await sleep(250);
    if (me !== run) return;
    finish(false);
  }
  function finish(instant) {
    stage.classList.add('done', 'searching');
    stage.classList.remove('scanning');
    q.textContent = QUERY;
    outHead.lastChild.textContent = `Text found · ${lines.reduce((n, l) => n + l.words.length, 0)} words`;
    if (instant) outText.replaceChildren(...lines.map(l => el('div', 'ocr-line', l.text)));
    for (const { words } of lines) for (const w of words) { w.classList.add('seen'); if (MATCH.test(w.textContent)) w.classList.add('match'); }
    for (const l of outText.children) l.innerHTML = l.textContent.replace(/\b(school|fees?|receipt|tuition)\b/gi, '<mark>$1</mark>');
    found.replaceChildren(el('span', 'ocr-tick', '✓'), el('b', null, 'Tuition_Receipt_Fall_2026.pdf'), el('small', null, '~/Documents/School'));
  }

  replay.addEventListener('click', play);
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); play(); } }, { threshold: 0.45 });
  io.observe(stage);
}

// ---------------------------------------------------------------------------------------------
// C. Small interactions: reveal on scroll, cursor glow, tilt, counting numbers
// ---------------------------------------------------------------------------------------------
export function mountInteractions() {
  const motion = !reduced();
  // Reveal: each section's pieces rise in, one after another.
  const groups = ['.how h2', '.steps article', '.reads-copy > *', '.formats li', '.ocr', '.shot-copy > *', '.numbers div',
    '.privacy .lock', '.privacy h2', '.checks li', '.faq h2', '.faq details', '.get > *',
    '.features h2', '.fgrid article', '.safety h2', '.sgrid article', '.save h2', '.race', '.why h2', '.why-table', '.calc'];
  if (motion) {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('shown'); io.unobserve(e.target); }
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    for (const sel of groups) document.querySelectorAll(sel).forEach((n, i) => {
      n.classList.add('reveal'); n.style.setProperty('--rd', Math.min(i, 6) * 70 + 'ms'); io.observe(n);
    });
  }
  // Cursor glow on cards.
  for (const n of document.querySelectorAll('.numbers div, .faq details, .steps article, .formats li, .checks li')) {
    n.classList.add('glow');
    n.addEventListener('pointermove', e => {
      const r = n.getBoundingClientRect();
      n.style.setProperty('--mx', e.clientX - r.left + 'px'); n.style.setProperty('--my', e.clientY - r.top + 'px');
    });
  }
  // A gentle 3D tilt on the receipt stage, following the pointer.
  if (motion && matchMedia('(pointer: fine)').matches) for (const n of document.querySelectorAll('.ocr')) {
    n.classList.add('tilt');
    n.addEventListener('pointermove', e => {
      const r = n.getBoundingClientRect();
      n.style.setProperty('--tx', ((e.clientX - r.left) / r.width - .5) * 6 + 'deg');
      n.style.setProperty('--ty', -((e.clientY - r.top) / r.height - .5) * 6 + 'deg');
    });
    n.addEventListener('pointerleave', () => { n.style.setProperty('--tx', '0deg'); n.style.setProperty('--ty', '0deg'); });
  }
  // Numbers count up the first time they're seen.
  const counters = [...document.querySelectorAll('.numbers b')].filter(b => /\d/.test(b.textContent));
  if (motion && counters.length) {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const b = e.target, text = b.textContent, m = text.match(/[\d,]+/);
        const target = parseInt(m[0].replace(/,/g, ''), 10), t0 = performance.now(), dur = 1100;
        const tick = now => {
          const p = Math.min(1, (now - t0) / dur), v = Math.round(target * (1 - Math.pow(1 - p, 3)));
          b.textContent = text.replace(m[0], v.toLocaleString('en-US'));
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }, { threshold: 0.6 });
    counters.forEach(b => io.observe(b));
  }
}

// ---------------------------------------------------------------------------------------------
// D. The race: hunting through folders vs. asking Unearth. Plays when scrolled into view.
// ---------------------------------------------------------------------------------------------
const HUNT = [
  [0, 'Open Finder, try ~/Downloads…'],
  [18, 'Scroll 214 files. Not here.'],
  [41, 'Try ~/Documents › Bills…'],
  [63, 'Open Statement (3).pdf: February. Wrong one.'],
  [92, 'Open scan_0412.pdf: unreadable name, it’s the gas bill.'],
  [131, 'Search “electricity”: 0 results (the PDF says “Power & Light”).'],
  [170, 'Check email attachments…'],
  [207, 'Found it: Cascade_Power_Mar_2026.pdf ✓'],
];
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function mountRace(stage) {
  if (!stage) return;
  const left = stage.querySelector('[data-hunt]'), right = stage.querySelector('.lane.ask');
  const lt = stage.querySelector('[data-hunt-time]'), rt = stage.querySelector('[data-ask-time]');
  const verdict = stage.querySelector('[data-verdict]'), replay = stage.querySelector('[data-replay]');
  const q = right.querySelector('.race-q'), resAll = [...right.querySelectorAll('.race-res')];
  const res = { classList: { add: c => resAll.forEach(r => r.classList.add(c)), remove: c => resAll.forEach(r => r.classList.remove(c)) } };
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  function reset() {
    timers.forEach(clearTimeout); timers = [];
    left.replaceChildren(); q.textContent = ''; res.classList.remove('show'); verdict.classList.remove('show');
    lt.textContent = '0:00'; rt.textContent = '0.00 s'; stage.classList.remove('done');
  }
  function play() {
    reset();
    if (reduced()) {   // no motion: show the end state
      for (const [, t] of HUNT) left.append(el('li', null, t));
      q.textContent = 'march electricity bill'; res.classList.add('show');
      lt.textContent = fmtT(207); rt.textContent = '0.03 s'; verdict.classList.add('show'); stage.classList.add('done'); return;
    }
    // 207 simulated seconds play in ~7 real seconds; the right side finishes almost at once.
    const SPEED = 30;
    HUNT.forEach(([s, text]) => later(() => {
      const li = el('li', null, text); left.append(li); requestAnimationFrame(() => li.classList.add('in'));
    }, s * 1000 / SPEED));
    const t0 = performance.now();
    const tick = () => {
      const sim = Math.min(207, (performance.now() - t0) / 1000 * SPEED);
      lt.textContent = fmtT(sim);
      if (sim < 207) timers.push(requestAnimationFrame(tick)); else { verdict.classList.add('show'); stage.classList.add('done'); }
    };
    tick();
    const phrase = 'march electricity bill';
    [...phrase].forEach((ch, i) => later(() => { q.textContent = phrase.slice(0, i + 1); }, 300 + i * 45));
    later(() => { res.classList.add('show'); rt.textContent = '0.03 s'; }, 300 + phrase.length * 45 + 120);
  }
  replay?.addEventListener('click', play);
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); play(); } }, { threshold: 0.45 });
  io.observe(stage);
}

// ---------------------------------------------------------------------------------------------
// E. Time-saved calculator
// ---------------------------------------------------------------------------------------------
export function mountSavings(box) {
  if (!box) return;
  const per = box.querySelector('[data-per]'), mins = box.querySelector('[data-mins]');
  const out = box.querySelector('[data-hours]'), perOut = box.querySelector('[data-per-out]'), minOut = box.querySelector('[data-mins-out]');
  const calc = () => {
    perOut.textContent = per.value; minOut.textContent = mins.value;
    out.textContent = Math.round(per.value * mins.value * 52 / 60);
  };
  per.addEventListener('input', calc); mins.addEventListener('input', calc); calc();
}

// ---------------------------------------------------------------------------------------------
// F. Nav: highlight the section you're reading
// ---------------------------------------------------------------------------------------------
export function mountNavSpy() {
  const links = [...document.querySelectorAll('.nav nav a')];
  const map = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      const on = map.get(e.target.id);   // sections without a nav link clear the highlight
      links.forEach(a => a.classList.toggle('on', a === on));
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  for (const s of document.querySelectorAll('section[id], #demo')) io.observe(s);
  // Buying switches on when the pricing button carries a checkout link (data-checkout).
  const buy = document.getElementById('buy');
  const url = buy?.dataset.checkout?.trim();
  if (buy && /^https:\/\//.test(url || '')) {
    buy.href = url; buy.removeAttribute('aria-disabled'); buy.textContent = 'Buy for $9.99';
    buy.rel = 'noopener';
    const note = document.getElementById('get'); if (note) note.innerHTML = 'Download the app any time, it\'s free. After paying you get an email with your license key; paste it into Unearth to unlock it. <a href="help.html#start">How to install</a>.';
  } else buy?.addEventListener('click', e => e.preventDefault());
}
