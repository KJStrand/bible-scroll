/* Scroll — a Bible-in-a-Year reader that follows the Great Adventure timeline.
 * No accounts, no analytics. All progress lives in this device's localStorage. */
'use strict';

// ------------------------------------------------------------------ periods

const PERIODS = {
  'Early World':           { color: '#2ec4b6', icon: '🌍', blurb: 'Creation, the fall, the flood, and Babel: the opening act of the whole story.' },
  'Patriarchs':            { color: '#c2416b', icon: '⛺', blurb: 'God calls Abraham, and a family promise passes to Isaac, Jacob, and Joseph.' },
  'Egypt and Exodus':      { color: '#ef4444', icon: '🌊', blurb: 'Slavery, plagues, Passover, and the sea. God sets His people free and gives the Law.' },
  'Desert Wanderings':     { color: '#d6a96a', icon: '🏜️', blurb: 'Forty years in the wilderness: grumbling, mercy, and a people learning to trust.' },
  'Conquest and Judges':   { color: '#4caf6a', icon: '⚔️', blurb: 'Into the Promised Land, then a cycle of forgetting, crisis, and rescue.' },
  'Messianic Checkpoint':  { color: '#f4d27a', icon: '✨', blurb: 'A pause to look ahead. A Gospel shows where the whole story is heading.' },
  'Royal Kingdom':         { color: '#9b7bf2', icon: '👑', blurb: 'Saul, David, and Solomon: Israel’s golden age, and the cracks beneath it.' },
  'Divided Kingdom':       { color: '#94a3b8', icon: '💔', blurb: 'The kingdom splits north and south while the prophets call both back.' },
  'Exile':                 { color: '#7cc4fa', icon: '⛓️', blurb: 'Assyria and Babylon carry the people away, yet hope survives in a foreign land.' },
  'Return':                { color: '#f5d90a', icon: '🧱', blurb: 'Home again: rebuilding the Temple, the walls, and the people’s identity.' },
  'Maccabean Revolt':      { color: '#fb8c3c', icon: '🔥', blurb: 'Under Greek rule, faithful families resist and the Temple is rededicated.' },
  'Messianic Fulfillment': { color: '#e8a93b', icon: '🕊️', blurb: 'Jesus arrives: every promise kept in one life, death, and resurrection.' },
  'The Church':            { color: '#e9eef5', icon: '⛪', blurb: 'The Spirit comes, and the good news runs from Jerusalem to the ends of the earth.' },
};
const KIND = {
  narrative: { label: '★ Story', cls: 'k-story' },
  gospel:    { label: 'Gospel', cls: 'k-gospel' },
  prayer:    { label: 'Psalm', cls: 'k-psalm' },
  wisdom:    { label: 'Wisdom', cls: 'k-wisdom' },
  reading:   { label: 'Reading', cls: 'k-reading' },
};
const SOURCES = { BSB: 'Berean Standard Bible', WEB: 'World English Bible' };

const DAY = 864e5;
const WINDOW = 365 * DAY;                    // "read" = completed within the last 365 days
const INTERVALS = [1, 3, 7, 16, 35, 90];     // flashback spacing in days (roughly ×2.2 each time)

// ------------------------------------------------------------------ tiny helpers

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n.toLocaleString();
const dash = (s) => s.replace(/(\d)-(\d)/g, '$1–$2');
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const dateKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const shortDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const minutes = (w) => Math.max(1, Math.round(w / 230));
const accentStyle = (p) => `--accent:${PERIODS[p]?.color || '#9b7bf2'}`;
const setGlow = (p) => document.documentElement.style.setProperty('--glow', PERIODS[p]?.color || '#9b7bf2');

// ------------------------------------------------------------------ state

const KEY = 'scroll.v1';
const defaults = () => ({
  v: 1,
  done: {},       // day -> [timestamps of completion]
  pos: {},        // day -> last card index viewed
  review: {},     // day -> { step, due, mastered }
  seen: {},       // one-time hints / milestone flags
  settings: { size: 19, mode: 'cards', theme: 'night' },
  created: Date.now(),
});
let S = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY)) || {};
    const d = defaults();
    return { ...d, ...raw, settings: { ...d.settings, ...(raw.settings || {}) } };
  } catch { return defaults(); }
}
let saveTimer;
function save(now = false) {
  clearTimeout(saveTimer);
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save progress: storage is full'); } };
  now ? write() : (saveTimer = setTimeout(write, 250));
}
addEventListener('pagehide', () => save(true));

let PLAN = [];          // [{d, p, r:[{ref,k,src}], w, h}]
let RUNS = [];          // contiguous period runs, in order
let GROUPS = [];        // periods grouped (checkpoints merged), in order of first appearance
const dayCache = new Map();

const last = (d) => { const a = S.done[d]; return a && a.length ? a[a.length - 1] : 0; };
const isRead = (d) => last(d) > Date.now() - WINDOW;
const readBefore = (d) => last(d) && !isRead(d);
const readCount = () => PLAN.reduce((n, x) => n + (isRead(x.d) ? 1 : 0), 0);
const plan = (d) => PLAN[d - 1];

function nextUnread(after = 0) {
  for (let i = 1; i <= 365; i++) {
    const d = ((after + i - 1) % 365) + 1;
    if (!isRead(d)) return d;
  }
  return null;
}
function randomUnread(exclude) {
  const pool = PLAN.filter((x) => !isRead(x.d) && x.d !== exclude).map((x) => x.d);
  const from = pool.length ? pool : PLAN.map((x) => x.d).filter((d) => d !== exclude);
  return from[Math.floor(Math.random() * from.length)];
}
function calendarDay() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  return clamp(Math.floor((now - start) / DAY) + 1, 1, 365);
}

function streak() {
  const dates = new Set();
  for (const ts of Object.values(S.done).flat()) dates.add(dateKey(ts));
  if (!dates.size) return { cur: 0, best: 0, shields: 0, today: false };
  const first = Math.min(...Object.values(S.done).flat());
  const d = new Date(first); d.setHours(12, 0, 0, 0);
  const todayKey = dateKey(Date.now());
  let cur = 0, best = 0, shields = 0;
  for (; ; d.setDate(d.getDate() + 1)) {
    const k = dateKey(d);
    if (dates.has(k)) {
      cur++; best = Math.max(best, cur);
      if (cur % 7 === 0) shields = Math.min(2, shields + 1);   // earn a rest-day shield every 7 days
    } else if (k !== todayKey) {
      if (shields > 0) shields--; else cur = 0;              // a shield covers one missed day
    }
    if (k === todayKey) break;
  }
  return { cur, best, shields, today: dates.has(todayKey) };
}

function wordsRead() {
  let w = 0;
  for (const x of PLAN) w += (S.done[x.d]?.length || 0) * x.w;
  return w;
}

// ------------------------------------------------------------------ boot

async function boot() {
  applySettings();
  $('#app').innerHTML = `<div class="boot"><div class="boot-orb"></div><p>Unrolling the scroll…</p></div>`;
  try {
    PLAN = await (await fetch('data/plan.json')).json();
  } catch {
    $('#app').innerHTML = `<div class="boot"><p>Couldn’t load the reading plan. Check your connection and try again.</p></div>`;
    return;
  }
  for (const x of PLAN) {
    const r = RUNS[RUNS.length - 1];
    if (r && r.p === x.p) r.days.push(x.d); else RUNS.push({ p: x.p, days: [x.d] });
    let g = GROUPS.find((g) => g.p === x.p);
    if (!g) GROUPS.push(g = { p: x.p, days: [] });
    g.days.push(x.d);
  }
  addEventListener('hashchange', route);
  bindCommon(document);
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

// ------------------------------------------------------------------ routing + "back"

const NAV_KEY = 'scroll.nav';
const navStack = JSON.parse(sessionStorage.getItem(NAV_KEY) || '[]');
const saveNav = () => sessionStorage.setItem(NAV_KEY, JSON.stringify(navStack.slice(-50)));
function go(hash) {
  const cur = location.hash || '#/';
  if (cur === hash) return route();
  navStack.push(cur); saveNav();
  location.hash = hash;
}
function back() {
  const prev = navStack.pop(); saveNav();
  const target = prev || '#/';
  if (target === (location.hash || '#/')) route(); else location.hash = target;
}
function backLabel() {
  const prev = navStack[navStack.length - 1];
  const m = prev && prev.match(/^#\/day\/(\d+)/);
  return m ? `Day ${m[1]}` : prev === '#/progress' ? 'Progress' : 'Home';
}

let cleanup = () => {};
function route() {
  cleanup(); cleanup = () => {};
  closeSheet();
  const h = location.hash.slice(1) || '/';
  const m = h.match(/^\/day\/(\d+)/);
  if (m) return renderReader(clamp(+m[1], 1, 365));
  if (h.startsWith('/progress')) return renderProgress();
  renderHome();
}

// ------------------------------------------------------------------ home

function renderHome() {
  document.title = 'Scroll · Bible in a Year';
  const next = nextUnread(0) || 1;
  const x = plan(next);
  setGlow(x.p);
  const st = streak();
  const count = readCount();
  const due = dueFlashbacks();
  const cal = calendarDay();
  const started = Object.keys(S.done).length > 0;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone;

  $('#app').innerHTML = `
  <div class="screen home" style="${accentStyle(x.p)}">
    <header class="topbar">
      <div class="brand"><span class="brand-mark"></span>Scroll</div>
      <div class="top-actions">
        <button class="pill streak ${st.today ? 'lit' : ''}" data-act="streak" aria-label="Streak">
          <span class="flame">🔥</span><b>${st.cur}</b>${st.shields ? `<span class="shield" title="Rest-day shields">🛡️${st.shields > 1 ? '×2' : ''}</span>` : ''}
        </button>
        <button class="iconbtn" data-act="settings" aria-label="Settings">${ICON.gear}</button>
      </div>
    </header>

    ${ios && !S.seen.installHint ? `
    <div class="install-tip">
      <span>📲 Install: tap <b>Share</b> → <b>Add to Home Screen</b> for the full-screen app.</span>
      <button class="x" data-act="dismiss-install" aria-label="Dismiss">✕</button>
    </div>` : ''}

    <section class="hero" data-go="#/day/${next}">
      <div class="hero-aurora"></div>
      <div class="hero-top">
        <span class="eyebrow">${started ? 'Continue the adventure' : 'Begin the adventure'}</span>
        ${ring(count / 365, `<b>${count}</b><small>/365</small>`)}
      </div>
      <div class="hero-day">Day ${next}</div>
      <div class="hero-period">${PERIODS[x.p].icon} ${esc(x.p)}</div>
      <ul class="hero-reads">${x.r.map((r) => `<li><span class="chip ${KIND[r.k].cls}">${KIND[r.k].label}</span>${esc(dash(r.ref))}</li>`).join('')}</ul>
      <div class="hero-foot">
        <span>~${minutes(x.w)} min</span>
        <span class="cta">${S.pos[next] ? 'Resume' : 'Start'} reading <span class="arrow">→</span></span>
      </div>
    </section>

    <div class="quick">
      <button class="qbtn" data-act="random"><span>🎲</span>Surprise me</button>
      <button class="qbtn" data-go="#/day/${cal}"><span>📅</span>Day ${cal}<small>today’s date</small></button>
      <button class="qbtn" data-go="#/progress"><span>🗺️</span>Progress</button>
    </div>

    ${due.length ? flashbackCard(due) : ''}

    <section class="panel">
      <div class="panel-head"><h2>The timeline</h2><button class="link" data-go="#/progress">Full map →</button></div>
      ${ribbon(next)}
      <p class="ribbon-caption">You’re in <b style="color:var(--accent)">${esc(x.p)}</b>. ${esc(PERIODS[x.p].blurb)}</p>
    </section>

    <section class="stats">
      ${stat(count, 'days this year', `${Math.round((count / 365) * 100)}% of the Bible`)}
      ${stat(st.best, 'best streak', st.cur ? `current: ${st.cur}` : 'start one today')}
      ${stat(fmt(wordsRead()), 'words read', `≈ ${fmt(Math.round(wordsRead() / 230 / 60))} hours`)}
      ${stat(Object.values(S.review).filter((r) => r.mastered).length, 'days mastered', 'via flashbacks')}
    </section>

    <footer class="foot">
      Text: Berean Standard Bible & World English Bible (public domain).<br>
      Reading plan: Ascension’s <i>Bible in a Year</i>, following The Great Adventure Bible Timeline.
    </footer>
  </div>`;
  bindFlashback($('#app'));
}

function ring(frac, inner) {
  const r = 26, c = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="${r}" class="ring-bg"/>
    <circle cx="32" cy="32" r="${r}" class="ring-fg" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - clamp(frac, 0, 1))}"/>
  </svg><div class="ring-inner">${inner}</div></div>`;
}
function stat(v, label, sub) {
  return `<div class="stat"><b>${v}</b><span>${label}</span><small>${sub}</small></div>`;
}
function ribbon(current) {
  return `<div class="ribbon" role="img" aria-label="Timeline progress">${RUNS.map((run) => {
    const read = run.days.filter(isRead).length;
    const here = run.days.includes(current);
    return `<button class="seg ${here ? 'here' : ''}" style="flex:${run.days.length};--c:${PERIODS[run.p].color}" data-go="#/progress?p=${encodeURIComponent(run.p)}" title="${esc(run.p)}: ${read}/${run.days.length}">
      <i style="width:${(read / run.days.length) * 100}%"></i>${here ? `<span class="you" style="left:${((run.days.indexOf(current) + 0.5) / run.days.length) * 100}%"></span>` : ''}
    </button>`;
  }).join('')}</div>`;
}

// ------------------------------------------------------------------ flashbacks (spaced recall)

function scheduleReview(d) {
  const r = S.review[d];
  if (r && r.mastered) return;
  if (!r) S.review[d] = { step: 0, due: Date.now() + INTERVALS[0] * DAY - 3 * 36e5 };
}
function dueFlashbacks() {
  const now = Date.now();
  return Object.entries(S.review)
    .filter(([d, r]) => !r.mastered && r.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([d]) => +d);
}
function grade(d, remembered) {
  const r = S.review[d];
  if (!r) return;
  if (remembered) {
    r.step++;
    if (r.step >= INTERVALS.length) { r.mastered = true; toast(`Day ${d} mastered 🧠`); }
    else r.due = Date.now() + INTERVALS[r.step] * DAY;
  } else {
    r.step = 0;
    r.due = Date.now() + DAY;
  }
  save();
}
function flashbackCard(due) {
  const d = due[0], x = plan(d);
  return `<section class="flash" style="${accentStyle(x.p)}" data-day="${d}">
    <div class="flash-head"><span class="eyebrow">⚡ Flashback${due.length > 1 ? ` · ${due.length} due` : ''}</span><span class="flash-step">${dots(S.review[d].step)}</span></div>
    <h3>Day ${d} · ${esc(dash(x.r[0].ref))}</h3>
    <p class="flash-q">What happened here? Try to recall it before you reveal.</p>
    <div class="flash-a" hidden><ul>${x.h.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>
    <div class="flash-btns">
      <button class="btn" data-flash="reveal">Reveal</button>
      <button class="btn good" data-flash="good" hidden>Got it ✓</button>
      <button class="btn meh" data-flash="meh" hidden>Fuzzy ↺</button>
      <button class="btn ghost" data-flash="read" hidden>Re-read</button>
    </div>
  </section>`;
}
const dots = (step) => INTERVALS.map((_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('');
function bindFlashback(root) {
  const card = $('.flash', root);
  if (!card) return;
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-flash]');
    if (!b) return;
    const d = +card.dataset.day;
    const act = b.dataset.flash;
    if (act === 'reveal') {
      $('.flash-a', card).hidden = false;
      $$('[data-flash]', card).forEach((x) => (x.hidden = x.dataset.flash === 'reveal'));
      return;
    }
    if (act === 'read') return go(`#/day/${d}`);
    grade(d, act === 'good');
    card.classList.add(act === 'good' ? 'out-good' : 'out-meh');
    setTimeout(() => {
      const due = dueFlashbacks();
      if (due.length) { card.outerHTML = flashbackCard(due); bindFlashback(root); }
      else card.outerHTML = `<section class="flash done"><p>All caught up on flashbacks ✨</p></section>`;
    }, reduceMotion() ? 0 : 380);
  });
}

// ------------------------------------------------------------------ reader

async function getDay(d) {
  if (dayCache.has(d)) return dayCache.get(d);
  const res = await fetch(`data/days/${String(d).padStart(3, '0')}.json`);
  if (!res.ok) throw new Error(res.status);
  const json = await res.json();
  dayCache.set(d, json);
  return json;
}
function prefetch(...days) {
  for (const d of days) if (d >= 1 && d <= 365 && !dayCache.has(d)) getDay(d).catch(() => {});
}

async function renderReader(d) {
  const x = plan(d);
  document.title = `Day ${d} · Scroll`;
  setGlow(x.p);
  const app = $('#app');
  app.innerHTML = `<div class="screen reader mode-${S.settings.mode}" style="${accentStyle(x.p)}">
    <header class="rhead">
      <button class="iconbtn back" data-act="back" aria-label="Back to ${esc(backLabel())}">${ICON.back}<span>${esc(backLabel())}</span></button>
      <div class="rtitle"><b>Day ${d}</b><span>${esc(x.p)}</span></div>
      <button class="iconbtn" data-act="text" aria-label="Text settings">Aa</button>
      <div class="rprog"><i></i></div>
    </header>
    <main class="feed" tabindex="-1"><div class="card loading"><div class="shimmer"></div><div class="shimmer short"></div><div class="shimmer"></div></div></main>
  </div>`;
  let data;
  try { data = await getDay(d); } catch {
    $('.feed', app).innerHTML = `<div class="card"><p class="empty">This day isn’t saved offline yet. Connect to the internet once to load it.</p></div>`;
    return;
  }
  if (!location.hash.startsWith(`#/day/${d}`)) return; // navigated away while loading
  S.last = d; save();

  const feed = $('.feed', app);
  const bar = $('.rprog i', app);
  let current = 0, total = 0;

  const draw = (keepFrac) => {
    const cards = buildCards(d, x, data, feed);
    total = cards.length;
    feed.replaceChildren(...cards);
    bindEnd(feed, d);
    observe();
    const target = keepFrac != null ? Math.round(keepFrac * (total - 1)) : clamp(S.pos[d] || 0, 0, total - 1);
    if (target > 0) {
      feed.children[target]?.scrollIntoView({ block: 'start' });
      if (keepFrac == null && target < total - 1) toast(`Picked up where you left off`);
    }
  };

  let io;
  const observe = () => {
    io?.disconnect();
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('in');
        const i = +e.target.dataset.i;
        if (e.intersectionRatio >= 0.5 || e.target.offsetHeight > feed.clientHeight) {
          current = i;
          bar.style.width = `${((i + 1) / total) * 100}%`;
          if (S.pos[d] !== i) { S.pos[d] = i; save(); }
        }
      }
    }, { root: feed, threshold: [0.01, 0.5] });
    $$('.card', feed).forEach((c) => io.observe(c));
  };

  draw();
  prefetch(d + 1, d + 2, nextUnread(d));

  // re-flow cards on rotate / resize / text-size change, keeping your place
  let rt;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => draw(current / Math.max(1, total - 1)), 200); };
  addEventListener('resize', onResize);
  const onRelayout = () => draw(current / Math.max(1, total - 1));
  addEventListener('scroll:relayout', onRelayout);
  const onKey = (e) => {
    if (e.target.closest('input,textarea') || document.querySelector('.sheet.open')) return;
    const step = { ArrowDown: 1, j: 1, ' ': 1, PageDown: 1, ArrowUp: -1, k: -1, PageUp: -1 }[e.key];
    if (e.key === 'Escape' || e.key === 'Backspace') return back();
    if (!step) return;
    e.preventDefault();
    feed.children[clamp(current + step, 0, total - 1)]?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  };
  addEventListener('keydown', onKey);
  cleanup = () => { io?.disconnect(); removeEventListener('resize', onResize); removeEventListener('scroll:relayout', onRelayout); removeEventListener('keydown', onKey); };
}

/* Split a day's text into cards that each fill one screen. Verses are poured into an
 * off-screen card and measured, so it adapts to any font size, screen, or rotation. */
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

function buildCards(d, x, data, feed) {
  const out = [el(coverCard(d, x, data))];
  const sandbox = el('<div class="measure" aria-hidden="true"></div>');
  feed.appendChild(sandbox);
  const flow = S.settings.mode === 'flow';

  const made = [];
  let card, body, limit = Infinity, lineH = 30, padB = 8;
  const next = (reading) => {
    if (card) sandbox.removeChild(card);
    const poetic = reading.kind === 'prayer' || reading.kind === 'wisdom';
    card = el(`<article class="card text${poetic ? ' poetic' : ''}"><div class="card-body"></div>
      <footer class="card-foot"><span>${esc(dash(reading.ref))}</span><span class="cf-r"></span></footer></article>`);
    card._srcs = new Set();
    sandbox.appendChild(card);
    body = card.firstElementChild;
    const cs = getComputedStyle(body);
    if (!flow) limit = body.clientHeight;
    lineH = parseFloat(cs.lineHeight) || lineH;
    padB = parseFloat(cs.paddingBottom) || 0;
    made.push(card);
  };
  // how far down the card the content reaches (the body itself stretches to fill the card)
  const used = () => {
    const l = body.lastElementChild;
    return l ? l.offsetTop + l.offsetHeight + padB + (parseFloat(getComputedStyle(l).marginBottom) || 0) : 0;
  };

  // headings/titles left dangling at the bottom of a card travel with the text that follows
  const STICKY = '.sh, .ch, .sup, .r-title, .r-sep, .qb';
  const breakCard = (reading) => {
    const carry = [];
    const kids = [...body.children];
    let keep = kids.length;
    while (keep > 0 && kids[keep - 1].matches(STICKY)) keep--;
    // (if the card holds nothing but headings, move all of it; the empty card is dropped later)
    for (const n of kids.slice(keep)) { carry.push(n); n.remove(); }
    next(reading);
    carry.filter((n) => !n.matches('.r-sep, .qb')).forEach((n) => body.appendChild(n));
  };

  for (const reading of data.readings) {
    const over = () => used() > limit + 1;
    const place = (node, src, keepRoom = 0) => {
      body.appendChild(node);
      if (used() + keepRoom > limit + 1 && body.childElementCount > 1) {
        node.remove();
        breakCard(reading); body.appendChild(node);
      }
      card._srcs.add(src);
    };
    // start each reading on a fresh card, unless the last one is mostly empty
    if (!card || flow || used() > limit * 0.5) next(reading);
    else body.appendChild(el('<hr class="r-sep">'));
    const srcs = [...new Set(reading.parts.map((p) => p.src))];
    const k = KIND[reading.kind];
    place(el(`<div class="r-title"><span class="chip ${k.cls}">${k.label}</span><h2>${esc(dash(reading.ref))}</h2>
      <p>${srcs.map((s) => SOURCES[s]).join(' + ')}${srcs.length > 1 ? ' <span class="muted">(Greek additions in WEB)</span>' : ''}</p></div>`), srcs[0], lineH * 4);

    for (const part of reading.parts) {
      const poetry = part.blocks.some((b) => b[0] === 'q');
      for (const b of part.blocks) {
        const t = b[0];
        if (t === 'c') {
          if (used() > limit * 0.4 && !body.lastElementChild?.classList.contains('r-title')) next(reading);
          const m = b[1].match(/^(.*?)\s+(\d+)$/);
          place(el(m ? `<div class="ch"><span>${esc(m[1])}</span><b>${m[2]}</b></div>` : `<div class="ch"><span>${esc(b[1])}</span></div>`), part.src, lineH * 2);
        } else if (t === 'h') {
          place(el(`<h3 class="sh">${esc(b[1])}</h3>`), part.src, lineH * 2.2);
        } else if (t === 'd') {
          place(el(`<p class="sup">${esc(b[1])}</p>`), part.src, lineH);
        } else if (t === 'b') {
          if (poetry && body.lastElementChild && !body.lastElementChild.classList.contains('qb')) body.appendChild(el('<div class="qb"></div>'));
        } else if (t === 'q') {
          const line = el(`<div class="q q${b[1]}"></div>`);
          for (const seg of b[2]) line.append(...segNodes(seg));
          place(line, part.src);
        } else if (t === 'p') {
          let para = el('<p class="pr"></p>');
          body.appendChild(para);
          for (const seg of b[1]) {
            const nodes = segNodes(seg);
            para.append(...nodes);
            if (over() && (body.childElementCount > 1 || para.childNodes.length > nodes.length)) {
              nodes.forEach((n) => n.remove());
              if (!para.childNodes.length) para.remove();
              breakCard(reading);
              para = el('<p class="pr cont"></p>');
              body.appendChild(para);
              para.append(...nodes);
            }
          }
          card._srcs.add(part.src);
        }
      }
    }
  }
  // tidy: drop trailing stanza gaps, fill footers
  if (card) sandbox.removeChild(card);
  sandbox.remove();
  const cards = made.filter((c) => c.firstElementChild.childElementCount);
  cards.forEach((c, i) => {
    const lastEl = c.firstElementChild.lastElementChild;
    if (lastEl?.classList.contains('qb')) lastEl.remove();
    $('.cf-r', c).textContent = `${[...c._srcs].join(' · ')} · ${i + 1}/${cards.length}`;
  });
  out.push(...cards);
  out.push(el(endCard(d, x, data)));
  out.forEach((c, i) => (c.dataset.i = i));
  return out;
}
function segNodes([v, t]) {
  const nodes = [];
  if (v) { const sup = document.createElement('sup'); sup.className = 'vn'; sup.textContent = v; nodes.push(sup); }
  nodes.push(document.createTextNode(t));
  return nodes;
}

function coverCard(d, x, data) {
  const words = data.readings.reduce((n, r) => n + r.words, 0);
  const lastRead = last(d);
  return `<article class="card cover">
    <div class="cover-aurora"></div>
    <div class="cover-body">
      <p class="eyebrow">Day ${d} of 365</p>
      <div class="cover-icon">${PERIODS[x.p].icon}</div>
      <h1 class="cover-period">${esc(x.p)}</h1>
      <p class="cover-blurb">${esc(PERIODS[x.p].blurb)}</p>
      <ul class="cover-list">${data.readings.map((r) => `<li><span class="chip ${KIND[r.kind].cls}">${KIND[r.kind].label}</span><span>${esc(dash(r.ref))}</span><small>${minutes(r.words)} min</small></li>`).join('')}</ul>
      <p class="cover-meta">~${minutes(words)} min · ${fmt(words)} words${lastRead ? ` · <span class="ok">✓ read ${shortDate(lastRead)}</span>` : ''}</p>
    </div>
    <div class="swipe-hint"><span>Swipe up</span>${ICON.chev}</div>
  </article>`;
}

function endCard(d, x, data) {
  const heads = data.readings.flatMap((r) => r.heads).slice(0, 9);
  return `<article class="card end">
    <div class="end-aurora"></div>
    <div class="end-body">
      <p class="eyebrow">Day ${d} · ${esc(x.p)}</p>
      <h2 class="end-title">That’s the day ✨</h2>
      ${heads.length ? `<div class="recap"><p class="recap-label">Today in headlines</p><ol>${heads.map((h) => `<li>${esc(h)}</li>`).join('')}</ol></div>` : ''}
      <div class="complete-slot">${completeButton(d)}</div>
      <div class="next-grid" ${isRead(d) ? '' : 'data-pending'}>${nextButtons(d)}</div>
    </div>
  </article>`;
}
function completeButton(d) {
  return isRead(d)
    ? `<button class="big-btn done" data-act="complete"><span>✓ Completed ${shortDate(last(d))}</span><small>Tap to log a re-read</small></button>`
    : `<button class="big-btn" data-act="complete"><span>Mark Day ${d} complete</span><small>Amen 🙏</small></button>`;
}
function nextButtons(d) {
  const nx = d < 365 ? d + 1 : 1;
  const nxPlan = plan(nx);
  return `
    <button class="nbtn primary" data-go="#/day/${nx}"><span>Next · Day ${nx}</span><small>${esc(dash(nxPlan.r[0].ref))}</small>${ICON.arrow}</button>
    <button class="nbtn" data-act="random"><span>🎲 Surprise me</span><small>a random unread day</small></button>
    ${d > 1 ? `<button class="nbtn" data-go="#/day/${d - 1}"><span>← Day ${d - 1}</span><small>${esc(dash(plan(d - 1).r[0].ref))}</small></button>` : ''}
    <button class="nbtn" data-go="#/progress"><span>🗺️ Progress</span><small>${readCount()}/365 this year</small></button>`;
}

function bindEnd(feed, d) {
  const end = $('.card.end', feed);
  end?.addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="complete"]')) return;
    const wasRead = isRead(d);
    complete(d);
    $('.complete-slot', end).innerHTML = completeButton(d);
    $('.next-grid', end).innerHTML = nextButtons(d);
    $('.next-grid', end).removeAttribute('data-pending');
    const btn = $('.big-btn', end);
    btn.classList.add('pop');
    confetti(btn, PERIODS[plan(d).p].color);
    if (wasRead) toast('Re-read logged 📖');
  });
}

function complete(d) {
  const beforeCount = readCount();
  const beforeStreak = streak().cur;
  (S.done[d] ||= []).push(Date.now());
  scheduleReview(d);
  delete S.pos[d];
  save(true);
  const count = readCount();
  const st = streak();
  const msgs = [];
  const g = GROUPS.find((g) => g.p === plan(d).p);
  if (g && g.days.every(isRead) && count > beforeCount) msgs.push(`${PERIODS[g.p].icon} ${g.p} complete!`);
  if (count > beforeCount && [1, 7, 30, 50, 100, 150, 183, 250, 300, 365].includes(count)) {
    msgs.push(count === 1 ? 'First day done. Welcome to the adventure!' : count === 183 ? 'Halfway through the Bible! 🎉' : count === 365 ? 'The whole Bible in a year. Incredible. 🏆' : `${count} days read! 🎉`);
  }
  if (st.cur > beforeStreak && [3, 7, 14, 30, 50, 100, 200, 365].includes(st.cur)) msgs.push(`${st.cur}-day streak 🔥`);
  if (st.cur > beforeStreak && st.cur % 7 === 0 && st.shields) msgs.push('Earned a rest-day shield 🛡️');
  if (msgs.length) setTimeout(() => toast(msgs.join(' · '), 3600), 500);
  else toast(`Day ${d} complete 🙌`);
}

// ------------------------------------------------------------------ progress

function renderProgress() {
  document.title = 'Progress · Scroll';
  const count = readCount();
  const st = streak();
  const focus = new URLSearchParams(location.hash.split('?')[1] || '').get('p');
  const next = nextUnread(0) || 1;
  setGlow(plan(next).p);

  $('#app').innerHTML = `<div class="screen progress" style="${accentStyle(plan(next).p)}">
    <header class="topbar sub">
      <button class="iconbtn back" data-act="back">${ICON.back}<span>${esc(backLabel())}</span></button>
      <div class="brand small">Your journey</div>
      <button class="iconbtn" data-act="settings" aria-label="Settings">${ICON.gear}</button>
    </header>

    <section class="prog-hero">
      ${ring(count / 365, `<b>${Math.round((count / 365) * 100)}%</b><small>${count}/365</small>`)}
      <div>
        <h2>${count ? `${count} day${count === 1 ? '' : 's'} read in the last year` : 'Your map is waiting'}</h2>
        <p>${st.cur ? `🔥 ${st.cur}-day streak · best ${st.best}` : 'Read today to start a streak.'}${st.shields ? ` · 🛡️ ${st.shields} shield${st.shields > 1 ? 's' : ''}` : ''}</p>
        <p class="muted">A day counts as read for 365 days, then it’s fresh again for next year.</p>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Periods</h2></div>
      <div class="periods">${GROUPS.map((g) => {
        const read = g.days.filter(isRead).length;
        const pct = read / g.days.length;
        return `<details class="period ${pct === 1 ? 'complete' : ''}" style="--c:${PERIODS[g.p].color}" ${focus === g.p ? 'open' : ''}>
          <summary>
            <span class="p-icon">${PERIODS[g.p].icon}</span>
            <span class="p-name">${esc(g.p)}<small>Days ${rangeText(g.days)}</small></span>
            <span class="p-count">${read}/${g.days.length}</span>
            <span class="p-bar"><i style="width:${pct * 100}%"></i></span>
          </summary>
          <p class="p-blurb">${esc(PERIODS[g.p].blurb)}</p>
          <div class="p-days">${g.days.map((d) => dayCell(d, d === next)).join('')}</div>
        </details>`;
      }).join('')}</div>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>All 365 days</h2><span class="legend"><i class="lg read"></i>read <i class="lg old"></i>last year <i class="lg"></i>unread</span></div>
      <div class="grid365">${PLAN.map((x) => dayCell(x.d, x.d === next, true)).join('')}</div>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Last 12 months</h2><span class="muted">${Object.values(S.done).flat().filter((t) => t > Date.now() - WINDOW).length} readings</span></div>
      ${heatmap()}
    </section>
  </div>`;
  if (focus) $('details[open]')?.scrollIntoView({ block: 'center' });
}
function rangeText(days) {
  const out = [];
  let a = days[0], b = days[0];
  for (const d of days.slice(1).concat([null])) {
    if (d === b + 1) { b = d; continue; }
    out.push(a === b ? `${a}` : `${a}–${b}`);
    a = b = d;
  }
  return out.join(', ');
}
function dayCell(d, here, mini = false) {
  const x = plan(d);
  const cls = isRead(d) ? 'read' : readBefore(d) ? 'old' : '';
  return `<button class="dc ${cls} ${here ? 'here' : ''} ${mini ? 'mini' : ''}" style="--c:${PERIODS[x.p].color}" data-go="#/day/${d}" title="Day ${d}: ${esc(x.r.map((r) => r.ref).join(' · '))}">${mini ? '' : `<b>${d}</b><small>${esc(dash(x.r[0].ref))}</small>`}</button>`;
}
function heatmap() {
  const counts = {};
  for (const t of Object.values(S.done).flat()) counts[dateKey(t)] = (counts[dateKey(t)] || 0) + 1;
  const end = new Date(); end.setHours(12, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - 7 * 52 - end.getDay());
  const cols = [];
  let col = [];
  const months = [];
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getDate() === 1 && cols.length < 51) months.push({ col: cols.length, m: d.toLocaleDateString(undefined, { month: 'short' }) });
    const n = counts[dateKey(d)] || 0;
    col.push(`<i class="h${Math.min(n, 3)}" title="${d.toDateString()}: ${n}"></i>`);
    if (d.getDay() === 6) { cols.push(col); col = []; }
  }
  if (col.length) cols.push(col);
  return `<div class="heat-wrap"><div class="heat-months" style="grid-template-columns:repeat(${cols.length},1fr)">${months.map((m) => `<span style="grid-column:${m.col + 1}">${m.m}</span>`).join('')}</div>
    <div class="heat" style="grid-template-columns:repeat(${cols.length},1fr)">${cols.map((c) => `<div>${c.join('')}</div>`).join('')}</div></div>`;
}

// ------------------------------------------------------------------ shared bindings

function bindCommon(root) {
  root.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); return go(g.dataset.go); }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    switch (a.dataset.act) {
      case 'back': return back();
      case 'random': return go(`#/day/${randomUnread(currentDay())}`);
      case 'settings': return openSettings();
      case 'text': return openTextSheet();
      case 'streak': {
        const st = streak();
        return toast(st.cur
          ? `🔥 ${st.cur}-day streak (best ${st.best}). Every 7 days earns a 🛡️ shield that covers one missed day.`
          : 'Read a day to start your streak. Every 7 days earns a 🛡️ rest-day shield.', 4200);
      }
      case 'dismiss-install': S.seen.installHint = 1; save(); return a.closest('.install-tip').remove();
    }
  });
}
const currentDay = () => +(location.hash.match(/^#\/day\/(\d+)/)?.[1] || 0);

// ------------------------------------------------------------------ sheets (settings, text)

function openSheet(html, cls = '') {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="scrim"></div><div class="sheet ${cls}" role="dialog" aria-modal="true"><div class="grabber"></div>${html}</div>`;
  requestAnimationFrame(() => root.classList.add('show'));
  $('.scrim', root).addEventListener('click', closeSheet);
  return $('.sheet', root);
}
function closeSheet() {
  const root = $('#sheet-root');
  if (!root.classList.contains('show')) return;
  root.classList.remove('show');
  setTimeout(() => { if (!root.classList.contains('show')) root.innerHTML = ''; }, 300);
}

function textControls() {
  const s = S.settings;
  return `
    <div class="row"><span>Text size</span>
      <div class="stepper"><button data-size="-1" aria-label="Smaller">A−</button><b>${s.size}</b><button data-size="1" aria-label="Larger">A+</button></div></div>
    <div class="row"><span>Layout</span>
      <div class="seg-ctl">${[['cards', 'Cards'], ['flow', 'Scroll']].map(([v, l]) => `<button data-mode="${v}" class="${s.mode === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row"><span>Theme</span>
      <div class="seg-ctl">${[['night', 'Night'], ['paper', 'Paper']].map(([v, l]) => `<button data-theme="${v}" class="${s.theme === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
}
function bindTextControls(sheet, rerender) {
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const s = S.settings;
    if (b.dataset.size) s.size = clamp(s.size + +b.dataset.size, 15, 28);
    else if (b.dataset.mode) s.mode = b.dataset.mode;
    else if (b.dataset.theme) s.theme = b.dataset.theme;
    else return;
    save(); applySettings(); rerender();
    const reader = $('.reader');
    if (reader) {
      reader.classList.toggle('mode-cards', s.mode === 'cards');
      reader.classList.toggle('mode-flow', s.mode === 'flow');
      dispatchEvent(new Event('scroll:relayout'));
    }
  });
}
function openTextSheet() {
  const sheet = openSheet(`<h2>Reading</h2><div class="text-ctl">${textControls()}</div>`);
  bindTextControls(sheet, () => ($('.text-ctl', sheet).innerHTML = textControls()));
}

async function openSettings() {
  const sheet = openSheet(`
    <h2>Settings</h2>
    <div class="text-ctl">${textControls()}</div>
    <h3>Offline</h3>
    <div class="row"><span id="offline-status">Checking…</span><button class="btn small" data-x="download">Save all 365 days</button></div>
    <h3>Your data</h3>
    <p class="muted">Progress is stored only on this device. Nothing is tracked or sent anywhere. Back it up now and then: iOS can clear website data.</p>
    <div class="row wrap">
      <button class="btn small" data-x="export">Export backup</button>
      <label class="btn small">Import backup<input type="file" accept="application/json,.json" hidden data-x="import"></label>
      <button class="btn small danger" data-x="reset">Reset…</button>
    </div>
    <h3>About</h3>
    <p class="muted">Scripture: <b>Berean Standard Bible</b> (public domain). Tobit, Judith, Wisdom, Sirach, Baruch, 1–2 Maccabees and the Greek parts of Esther & Daniel: <b>World English Bible</b> (public domain).
    Day-by-day plan: Ascension’s <i>The Bible in a Year</i> reading plan, inspired by Jeff Cavins’s <i>The Great Adventure Bible Timeline</i>. This is an unofficial personal project, not affiliated with Ascension.</p>`, 'settings');
  bindTextControls(sheet, () => ($('.text-ctl', sheet).innerHTML = textControls()));
  updateOfflineStatus();
  sheet.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'download') downloadAll(e.target.closest('button'));
    if (x === 'export') exportData();
    if (x === 'reset') {
      if (confirm('Erase all progress, streaks and flashbacks on this device? Export a backup first if you might want it back.')) {
        const settings = S.settings;
        S = defaults(); S.settings = settings; save(true);
        closeSheet(); route(); toast('Progress reset');
      }
    }
  });
  $('[data-x="import"]', sheet).addEventListener('change', importData);
}

async function cachedDayCount() {
  if (!('caches' in window)) return 0;
  const names = (await caches.keys()).filter((n) => n.startsWith('scroll-days'));
  let n = 0;
  for (const name of names) n += (await (await caches.open(name)).keys()).length;
  return n;
}
async function updateOfflineStatus() {
  const el = $('#offline-status');
  if (!el) return;
  const n = await cachedDayCount();
  el.textContent = n >= 365 ? '✓ All days saved offline' : `${n}/365 days saved offline`;
}
async function downloadAll(btn) {
  if (!navigator.serviceWorker?.controller) return toast('Offline saving starts after the app reloads once.');
  btn.disabled = true;
  const el = $('#offline-status');
  let done = 0;
  const queue = PLAN.map((x) => x.d);
  const worker = async () => {
    while (queue.length) {
      const d = queue.shift();
      try { await fetch(`data/days/${String(d).padStart(3, '0')}.json`); } catch {}
      done++;
      if (el) el.textContent = `Saving… ${done}/365`;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  btn.disabled = false;
  updateOfflineStatus();
  toast('Saved for offline reading ✈️');
}
async function exportData() {
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const name = `scroll-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Scroll backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importData(e) {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || typeof data.done !== 'object') throw new Error('not a backup');
    for (const [d, ts] of Object.entries(data.done)) {
      S.done[d] = [...new Set([...(S.done[d] || []), ...ts])].sort((a, b) => a - b);
    }
    for (const [d, r] of Object.entries(data.review || {})) if (!S.review[d] || r.step > S.review[d].step) S.review[d] = r;
    save(true); closeSheet(); route(); toast('Backup imported ✓');
  } catch { toast('That file doesn’t look like a Scroll backup'); }
}

function applySettings() {
  const s = S.settings;
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.style.setProperty('--read-size', `${s.size}px`);
  $('meta[name="theme-color"]')?.setAttribute('content', s.theme === 'paper' ? '#f6f0e4' : '#0b0d12');
}

// ------------------------------------------------------------------ toast + confetti

let toastTimer;
function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function confetti(fromEl, color) {
  if (reduceMotion()) return;
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  const dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const r = fromEl.getBoundingClientRect();
  const ox = r.left + r.width / 2, oy = r.top + r.height / 2;
  const palette = [color, '#ffffff', '#ffd166', '#7cc4fa', '#f472b6', color];
  const parts = Array.from({ length: 140 }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const v = 6 + Math.random() * 9;
    return { x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 4 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: palette[(Math.random() * palette.length) | 0], shape: Math.random() < 0.3 ? 'c' : 'r' };
  });
  const t0 = performance.now();
  cv.classList.add('on');
  (function frame(t) {
    const age = t - t0;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - age / 1900);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.c;
      if (p.shape === 'c') { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 7); ctx.fill(); }
      else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (age < 1900) requestAnimationFrame(frame);
    else { ctx.clearRect(0, 0, innerWidth, innerHeight); cv.classList.remove('on'); }
  })(t0);
}

// ------------------------------------------------------------------ icons

const ICON = {
  gear: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  chev: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
  arrow: '<svg class="arr" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

boot();
