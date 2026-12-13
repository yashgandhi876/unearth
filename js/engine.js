// Unearth's search, in the browser. Same idea as the Mac app: words (with everyday synonyms) plus
// meaning (all-MiniLM-L6-v2 run on this device), dates and file types understood from the query.
// Nothing is sent anywhere: the index and the model are files served with this page.

const STOP = new Set(('a an the my our your of for from in on at to and or with that this i me we where is was are were ' +
  'find show get open file files about some any which what did do it its by copy latest please all had have has be been there').split(' '));
const MONTHS = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_ABBR = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const KIND_WORDS = { pdf: 'PDF', pdfs: 'PDF', photo: 'Image', photos: 'Image', picture: 'Image', pictures: 'Image', image: 'Image',
  images: 'Image', screenshot: 'Image', screenshots: 'Image', pic: 'Image', pics: 'Image', spreadsheet: 'Spreadsheet',
  spreadsheets: 'Spreadsheet', excel: 'Spreadsheet', csv: 'Spreadsheet', docx: 'Document', code: 'Code', script: 'Code',
  emails: 'Email', eml: 'Email', notes: 'Note' };
const KIND_PLURAL = { PDF: 'PDFs', Image: 'Photos', Spreadsheet: 'Spreadsheets', Document: 'Documents', Code: 'Code', Email: 'Emails', Note: 'Notes' };

export const tokenize = s => (s.toLowerCase().normalize('NFKD').match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || []);

export class Engine {
  constructor(index) {
    this.home = index.home;
    this.files = index.files;
    this.passages = index.passages.map(p => ({ ...p, vec: Float32Array.from(p.v), low: p.text.toLowerCase() }));
    this.fileLow = this.files.map(f => (f.path + ' ' + f.name.replace(/[_\-.]+/g, ' ')).toLowerCase());
    this.syn = new Map();
    for (const g of index.lexicon) {
      const head = g[0];
      this.syn.set(head, [...new Set([...(this.syn.get(head) || []), ...g.slice(1)])]);
    }
    this.embedder = null;
    this.saved = index.queries || {};
  }

  /** Loads the meaning model. Until it is ready, search still works on words alone. */
  async loadModel(onProgress) {
    const t = await import(new URL('../vendor/transformers.min.js', import.meta.url).href);
    t.env.allowRemoteModels = false;
    t.env.allowLocalModels = true;
    t.env.localModelPath = new URL('../models/', import.meta.url).href;
    t.env.backends.onnx.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
    const loaded = new Map();
    this.embedder = await t.pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
      dtype: 'q8',
      progress_callback: e => {
        if (e.status === 'progress' && e.total) {
          loaded.set(e.file, [e.loaded, e.total]);
          let a = 0, b = 0; for (const [x, y] of loaded.values()) { a += x; b += y; }
          onProgress?.(a / b, a, b);
        }
      },
    });
    await this.embedder('warm up', { pooling: 'mean', normalize: true });
    onProgress?.(1);
  }

  get meaningReady() { return !!this.embedder; }

  parse(raw, now = new Date()) {
    let words = tokenize(raw);
    const q = { raw, chips: [], kind: null, month: null, year: null, range: null, concepts: [] };
    const take = (i, n = 1) => words.splice(i, n);
    // Relative dates
    const rel = [['last month', () => monthRange(now, -1)], ['this month', () => monthRange(now, 0)],
                 ['last year', () => yearRange(now.getFullYear() - 1)], ['this year', () => yearRange(now.getFullYear())],
                 ['last week', () => [new Date(now - 14 * 864e5), new Date(now - 7 * 864e5)]],
                 ['yesterday', () => [new Date(now - 2 * 864e5), now]], ['today', () => [new Date(now - 864e5), now]]];
    for (const [phrase, fn] of rel) {
      const p = phrase.split(' '); const i = findSeq(words, p);
      if (i >= 0) { q.range = fn(); q.chips.push(cap(phrase)); take(i, p.length); break; }
    }
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (MONTHS[w] && !(w === 'may' && words.length > 2 && i !== words.length - 1 && !/^\d{4}$/.test(words[i + 1] || ''))) {
        q.month = MONTHS[w]; q.chips.push(MONTH_NAMES[q.month]); take(i); i--; continue;
      }
      if (/^(19|20)\d\d$/.test(w)) { q.year = +w; q.chips.push(w); take(i); i--; continue; }
      if (KIND_WORDS[w] && !q.kind) { q.kind = KIND_WORDS[w]; q.chips.push(KIND_PLURAL[q.kind]); take(i); i--; continue; }
    }
    words = words.filter(w => !STOP.has(w));
    // Concepts: two-word phrases that the lexicon knows, then single words; each with its synonyms.
    for (let i = 0; i < words.length; i++) {
      const two = words[i] + ' ' + (words[i + 1] || '');
      if (words[i + 1] && this.syn.has(two)) {
        // Each word stays its own concept, so "wifi bill" needs both an internet word and a bill word,
        // while the phrase's own synonyms ("internet bill") satisfy either.
        const phrase = [two, ...this.syn.get(two)];
        q.concepts.push({ word: words[i], variants: [words[i], ...(this.syn.get(words[i]) || []), ...phrase] });
        q.concepts.push({ word: words[i + 1], variants: [words[i + 1], ...(this.syn.get(words[i + 1]) || []), ...phrase] });
        i++; continue;
      }
      const w = words[i];
      const base = w.length > 3 && w.endsWith('s') && this.syn.has(w.slice(0, -1)) ? w.slice(0, -1) : w;
      q.concepts.push({ word: w, variants: [w, base, ...(this.syn.get(base) || [])] });
    }
    // The last word may still be being typed ("electric…"): let it match as a word prefix.
    if (q.concepts.length && !/\s$/.test(raw)) q.concepts[q.concepts.length - 1].prefix = true;
    q.text = [...q.concepts.map(c => c.word), q.month ? MONTH_NAMES[q.month] : '', q.year || ''].join(' ').trim() || raw;
    return q;
  }

  async search(raw, { limit = 12 } = {}) {
    const t0 = performance.now();
    const q = this.parse(raw);
    let qv = null;
    if (q.concepts.length && this.saved[q.text]) qv = this.saved[q.text];
    else if (this.embedder && q.concepts.length) {
      const out = await this.embedder(q.text, { pooling: 'mean', normalize: true });
      qv = out.data;
    }
    const best = new Map();
    for (const p of this.passages) {
      const f = this.files[p.f];
      if (q.kind && f.kind !== q.kind) continue;
      if (q.range) { const d = new Date(f.modified); if (d < q.range[0] || d > q.range[1]) continue; }
      const hay = p.low + ' ' + this.fileLow[p.f];
      let covered = 0;
      for (const c of q.concepts) if (c.variants.some(v => hasWord(hay, v)) || (c.prefix && c.word.length >= 3 && hasPrefix(hay, c.word))) covered++;
      const coverage = q.concepts.length ? covered / q.concepts.length : 1;
      let cos = 0;
      if (qv) { let s = 0; for (let i = 0; i < 384; i++) s += qv[i] * p.vec[i]; cos = s; }
      let score = qv ? 0.6 * cos + 0.4 * coverage : coverage;
      if (q.month) {
        const m = MONTH_ABBR[q.month];
        const inText = hasWord(hay, MONTH_NAMES[q.month].toLowerCase()) || hasWord(hay, m);
        score += inText ? 0.18 : (new Date(f.modified).getMonth() + 1 === q.month ? 0.06 : -0.05);
      }
      if (q.year) score += (p.low.includes(String(q.year)) || f.modified.startsWith(String(q.year))) ? 0.08 : -0.05;
      const minScore = qv ? 0.34 : 0.5;
      if (!q.concepts.length && !q.kind && !q.month && !q.year && !q.range) continue;
      if (score < minScore && q.concepts.length) continue;
      const prev = best.get(p.f);
      // A file's score is its best passage; a passage with real text beats the name entry on ties.
      if (!prev || score > prev.score + 1e-6 || (Math.abs(score - prev.score) < 1e-6 && p.ord > 0 && prev.p.ord === 0)) best.set(p.f, { score, p });
    }
    const terms = [...new Set(q.concepts.flatMap(c => c.prefix ? [...c.variants, c.word] : c.variants).concat(q.month ? [MONTH_NAMES[q.month].toLowerCase(), MONTH_ABBR[q.month]] : []))]
      .filter(t => t.length > 1).sort((a, b) => b.length - a.length);
    const results = [...best.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, limit).map(([fi, { score, p }]) => {
      const f = this.files[fi];
      const text = p.ord === 0 ? (this.passages.find(x => x.f === fi && x.ord === 1)?.text || f.how) : p.text;
      return { file: f, path: this.home + '/' + f.path, score, snippet: snippet(text, terms) };
    });
    return { query: q, results, ms: performance.now() - t0, meaning: !!qv };
  }
}

function hasWord(hay, w) {
  let i = hay.indexOf(w);
  while (i >= 0) {
    const a = hay[i - 1], b = hay[i + w.length];
    if (!isWordChar(a) && !isWordChar(b)) return true;
    i = hay.indexOf(w, i + 1);
  }
  return false;
}
function hasPrefix(hay, w) {
  let i = hay.indexOf(w);
  while (i >= 0) { if (!isWordChar(hay[i - 1])) return true; i = hay.indexOf(w, i + 1); }
  return false;
}
const isWordChar = c => !!c && /[\p{L}\p{N}]/u.test(c);
const findSeq = (arr, seq) => { for (let i = 0; i + seq.length <= arr.length; i++) if (seq.every((s, j) => arr[i + j] === s)) return i; return -1; };
const cap = s => s[0].toUpperCase() + s.slice(1);
const monthRange = (now, off) => { const s = new Date(now.getFullYear(), now.getMonth() + off, 1); return [s, new Date(s.getFullYear(), s.getMonth() + 1, 0, 23, 59)]; };
const yearRange = y => [new Date(y, 0, 1), new Date(y, 11, 31, 23, 59)];

/** Up to ~200 characters around the first match, as [{text, hit}] parts. */
function snippet(text, terms) {
  const flat = text.replace(/\s*\n\s*/g, ' · ').replace(/\s+/g, ' ').trim();
  const low = flat.toLowerCase();
  let first = -1;
  for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (first < 0 || i < first)) first = i; }
  let start = first > 70 ? flat.lastIndexOf(' ', first - 50) + 1 : 0;
  let body = flat.slice(start, start + 210);
  if (start + 210 < flat.length) body = body.slice(0, body.lastIndexOf(' ')) + '…';
  if (start > 0) body = '…' + body;
  const parts = [];
  const lowBody = body.toLowerCase();
  const marks = new Array(body.length).fill(false);
  for (const t of terms) {
    let i = lowBody.indexOf(t);
    while (i >= 0) {
      if (!isWordChar(lowBody[i - 1]) && !isWordChar(lowBody[i + t.length])) for (let k = i; k < i + t.length; k++) marks[k] = true;
      i = lowBody.indexOf(t, i + 1);
    }
  }
  let cur = '', hit = marks[0];
  for (let i = 0; i < body.length; i++) {
    if (marks[i] !== hit) { if (cur) parts.push({ text: cur, hit }); cur = ''; hit = marks[i]; }
    cur += body[i];
  }
  if (cur) parts.push({ text: cur, hit });
  return parts;
}
