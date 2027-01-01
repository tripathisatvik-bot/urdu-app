const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('rv.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('rv.' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const settings = { size: 24, rate: 0.9, voice: 'auto', goal: 90, gloss: 'en',
  theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', ...store.get('settings', {}) };
let data = store.get('articles', { day: '', items: [] });
let saved = store.get('saved', []);
let tab = 'read', filter = 'All', article = null, words = [];

const today = () => new Date().toLocaleDateString('en-CA');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = w => w.replace(/[\u064B-\u065F\u0670\u0610-\u061A]/g, '').replace(/[^\u0621-\u06D3\u06D5A-Za-z0-9\u06F0-\u06F9]/g, '');
async function getJSON(url, ms = 9000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

/* ---------- Sources ---------- */
const WIKI = 'https://ur.wikipedia.org';
const SUBJECTS = [
  ['Science', 'سائنس'], ['Physics', 'طبیعیات'], ['Biology', 'حیاتیات'], ['Astronomy', 'فلکیات'],
  ['Mathematics', 'ریاضی'], ['History', 'تاریخ'], ['Geography', 'جغرافیہ'], ['Philosophy', 'فلسفہ'],
  ['Economics', 'معاشیات'], ['Psychology', 'نفسیات'], ['Literature', 'اردو ادب'], ['Medicine', 'طب'],
  ['Computing', 'کمپیوٹر'], ['Environment', 'ماحولیات'],
];
const api = (base, p) => getJSON(base + '/w/api.php?' + new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...p }));
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]);

function paragraphs(text, minLine = 40, maxWords = 600) {
  const out = []; let n = 0;
  for (const raw of text.split(/\n+/)) {
    const p = raw.replace(/\{[^{}]*\}|\[\d+\]/g, '').replace(/\(\s*[;،,]*\s*\)/g, '').trim();
    if (/^=+\s*(حوالہ جات|مزید دیکھیے|بیرونی روابط|حواشی)/.test(p)) break;
    if (p.startsWith('=') || p.length < minLine || !/[\u0600-\u06FF]/.test(p)) continue;
    out.push(p); n += p.split(/\s+/).length;
    if (n >= maxWords) break;
  }
  return out;
}

async function fullArticle(base, pageid, extra, minLine = 40, minWords = 80) {
  const j = await api(base, { action: 'query', prop: 'extracts|info', explaintext: '1', inprop: 'url', pageids: pageid });
  const p = j.query.pages[0];
  const body = paragraphs(p.extract || '', minLine);
  if (body.join(' ').split(/\s+/).length < minWords) return null;
  return { id: base + '#' + pageid, title: p.title, body, link: p.fullurl, ...extra };
}

async function wikipedia(seen) {
  const picks = shuffle(SUBJECTS).slice(0, 10);
  return Promise.allSettled(picks.map(async ([subject, q]) => {
    const j = await api(WIKI, { action: 'query', list: 'search', srsearch: q, srlimit: '50', srprop: 'size' });
    const good = shuffle(j.query.search.filter(s => s.size > 6000 && !seen.has(WIKI + '#' + s.pageid)));
    for (const s of good.slice(0, 3)) {
      const a = await fullArticle(WIKI, s.pageid, { subject, source: 'Urdu Wikipedia', licence: 'CC BY-SA' });
      if (a) return a;
    }
    return null;
  }));
}

async function wikisource() {
  for (const base of ['https://wikisource.org', 'https://ur.wikisource.org']) {
    try {
      // the multilingual site holds many languages, so search it for common Urdu words
      const q = base.includes('ur.')
        ? { action: 'query', list: 'random', rnnamespace: '0', rnlimit: '12' }
        : { action: 'query', list: 'search', srsearch: shuffle(['نہیں ہیں', 'کیونکہ', 'ہوئے تھے'])[0], srnamespace: '0', srlimit: '50' };
      const j = await api(base, q);
      const list = shuffle(j.query.random || j.query.search || []).slice(0, 10);
      const got = await Promise.allSettled(list.map(s => fullArticle(base, s.id || s.pageid,
        { subject: 'Classics', source: 'Wikisource', licence: 'see source page' }, 3, 30)));
      const items = got.map(r => r.value).filter(Boolean).slice(0, 4);
      if (items.length) return items;
    } catch { /* try the other site */ }
  }
  return [];
}

async function news() {
  const j = await getJSON('api/feed', 15000);
  return j.items.map(i => ({ id: i.link, title: i.title, body: [i.title, i.summary].filter((t, n, a) => t && a.indexOf(t) === n),
    link: i.link, source: i.source, subject: 'News', date: i.date }));
}

let loading = false;
async function refresh() {
  if (loading) return;
  loading = true;
  $('status').textContent = 'Fetching fresh articles…';
  $('refreshBtn').disabled = true;
  const seen = new Set(store.get('seen', []));
  const [w, s, n] = await Promise.allSettled([wikipedia(seen), wikisource(), news()]);
  const wiki = (w.value || []).map(r => r.value).filter(Boolean);
  const source = s.value || [], latest = n.value || [];
  const items = [...wiki, ...source, ...latest];
  const missing = [!wiki.length && 'Wikipedia', !source.length && 'Wikisource', !latest.length && 'news feeds'].filter(Boolean);
  if (items.length) {
    // keep yesterday's copy of any source that failed this time
    const old = data.items.filter(a => (!wiki.length && a.source === 'Urdu Wikipedia') || (!source.length && a.source === 'Wikisource') || (!latest.length && a.subject === 'News'));
    data = { day: today(), items: [...items, ...old] };
    store.set('articles', data);
    store.set('seen', [...seen, ...wiki.map(a => a.id)].slice(-600));
    $('status').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${items.length} new articles` + (missing.length ? ` · could not load: ${missing.join(', ')}` : '');
  } else {
    $('status').textContent = 'Could not reach any source. Check your connection and press ↻.';
  }
  loading = false;
  $('refreshBtn').disabled = false;
  renderList();
}
const daily = () => { if (data.day !== today()) refresh(); };

/* ---------- Views ---------- */
function show(view) {
  stopAll(); closePop();
  for (const v of ['list', 'reader', 'page']) $(v).hidden = v !== view;
  $('dock').hidden = view !== 'reader';
  if (view !== 'reader') exitFull();
  scrollTo(0, 0);
}

function card(a) {
  const b = document.createElement('button');
  b.className = 'card';
  b.innerHTML = `<small>${esc(a.subject)} · ${esc(a.source)}</small><h3 lang="ur" dir="rtl">${esc(a.title)}</h3><p lang="ur" dir="rtl">${esc(a.body[a.subject === 'News' ? a.body.length - 1 : 0] || '')}</p>`;
  b.onclick = () => open(a);
  return b;
}

function renderList() {
  const subjects = ['All', ...new Set(data.items.map(a => a.subject))];
  if (!subjects.includes(filter)) filter = 'All';
  $('chips').replaceChildren(...subjects.map(s => {
    const b = document.createElement('button');
    b.className = 'pill' + (s === filter ? ' on' : '');
    b.textContent = s;
    b.onclick = () => { filter = s; renderList(); };
    return b;
  }));
  $('cards').replaceChildren(...data.items.filter(a => filter === 'All' || a.subject === filter).map(card));
}

const wrap = text => text.split(/\s+/).filter(Boolean).map(t => `<span class="w">${esc(t)}</span>`).join(' ');

function open(a) {
  article = a;
  show('reader');
  $('title').innerHTML = wrap(a.title);
  $('body').innerHTML = a.body.map(p => `<p>${wrap(p)}</p>`).join('');
  words = [...$('body').querySelectorAll('.w')];
  const mins = Math.max(1, Math.round(words.length / settings.goal));
  $('meta').textContent = `${a.subject} · ${a.source} · ${words.length} words · about ${mins} min aloud`;
  $('credit').innerHTML = (a.subject === 'News'
    ? `Headline and summary from ${esc(a.source)}. ` : `From ${esc(a.source)} (${esc(a.licence)}), shortened for practice. `)
    + `<a href="${esc(/^https?:/.test(a.link) ? a.link : '#')}" target="_blank" rel="noopener">Read the original</a>`;
  $('save').textContent = saved.some(s => s.id === a.id) ? '★ Saved' : '☆ Save';
  resetSpeech();
}

/* ---------- Word meanings ---------- */
const meanings = new Map(Object.entries(store.get('meanings', {})));
let current = null;

const stems = w => [...new Set([w, w.replace(/(وں|یں|ؤں|ئیں)$/, ''), w.replace(/(وں|یں)$/, 'ہ'), w.replace(/ے$/, 'ا'), w.replace(/(یاں|یوں)$/, 'ی')])].filter(x => x.length > 1);

async function translate(w) {
  const j = await getJSON('https://api.mymemory.translated.net/get?' + new URLSearchParams({ q: w, langpair: 'ur|' + settings.gloss }), 6000);
  const t = j.responseData?.translatedText;
  if (j.responseStatus != 200 || !t || t === w) throw new Error('none');
  return t;
}
async function dictionary(w) {
  for (const s of stems(w)) {
    try {
      const j = await getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(s), 5000);
      const defs = Object.values(j).flat().filter(e => e.language === 'Urdu')
        .flatMap(e => e.definitions.map(d => ({ pos: e.partOfSpeech, text: d.definition.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').trim() })))
        .filter(d => d.text).slice(0, 3);
      if (defs.length) return { base: s, defs };
    } catch { /* not listed under this form */ }
  }
  throw new Error('none');
}

async function lookup(el) {
  const w = clean(el.textContent);
  if (!w) return;
  document.querySelector('.sel')?.classList.remove('sel');
  el.classList.add('sel');
  current = { word: w, gloss: '' };
  const mine = current;
  $('word').textContent = w;
  $('pop').hidden = false;
  const key = settings.gloss + ':' + w;
  const found = meanings.get(key) || {};
  const paint = busy => {
    if (current !== mine) return;
    $('meaning').innerHTML = (found.t ? `<p><b>${esc(found.t)}</b> <small>(automatic translation)</small></p>` : '')
      + (found.d ? `<p><small>Wiktionary, <span lang="ur">${esc(found.d.base)}</span></small></p>` + found.d.defs.map(d => `<p><i>${esc(d.pos)}</i> — ${esc(d.text)}</p>`).join('') : '')
      + (busy ? '<p><small>Looking up…</small></p>' : (!found.t && !found.d ? '<p>No meaning found.</p>' : ''))
      + (!busy ? `<p><a target="_blank" rel="noopener" href="https://ur.wiktionary.org/wiki/${encodeURIComponent(w)}">اردو لغت ↗</a></p>` : '');
    mine.gloss = found.t || found.d?.defs[0].text || '';
  };
  if (meanings.has(key)) return paint(false);
  paint(true);
  // show whichever source answers first, then add the other
  await Promise.allSettled([
    translate(w).then(t => { found.t = t; paint(true); }),
    dictionary(w).then(d => { found.d = d; paint(true); }),
  ]);
  if (found.t || found.d) {
    meanings.set(key, found);
    store.set('meanings', Object.fromEntries([...meanings].slice(-400)));
  }
  paint(false);
}
function closePop() { $('pop').hidden = true; current = null; document.querySelector('.sel')?.classList.remove('sel'); }

/* ---------- Listening ---------- */
const synth = window.speechSynthesis;
const audio = new Audio();
let playing = false, paused = false, run = 0;

const urduVoices = () => (synth?.getVoices() || []).filter(v => /^ur/i.test(v.lang));
function fillVoices() {
  const list = [['auto', 'Automatic'], ...urduVoices().map(v => [v.name, v.name]), ['online', 'Online voice (backup)']];
  $('voice').replaceChildren(...list.map(([v, t]) => new Option(t, v)));
  $('voice').value = list.some(x => x[0] === settings.voice) ? settings.voice : 'auto';
}
function deviceVoice() {
  const v = urduVoices();
  if (settings.voice === 'online') return null;
  return v.find(x => x.name === settings.voice) || v.find(x => /natural|neural|online/i.test(x.name)) || v[0] || null;
}

// group the on-screen words into sentence-sized pieces, so highlighting stays in step
function chunks() {
  const out = []; let group = [], len = 0;
  words.forEach((el, i) => {
    group.push(el); len += el.textContent.length + 1;
    const next = words[i + 1];
    if (!next || /[۔؟!]$/.test(el.textContent) || next.parentNode !== el.parentNode || len + next.textContent.length > 180) {
      out.push(group); group = []; len = 0;
    }
  });
  return out;
}

function speakOne(text) {
  return new Promise((ok, fail) => {
    const voice = deviceVoice();
    if (voice) {
      const u = new SpeechSynthesisUtterance(text);
      Object.assign(u, { voice, lang: voice.lang, rate: +settings.rate });
      u.onend = ok;
      u.onerror = e => (e.error === 'interrupted' || e.error === 'canceled') ? ok() : fail(e);
      synth.speak(u);
    } else {
      audio.src = 'api/tts?q=' + encodeURIComponent(text);
      audio.playbackRate = +settings.rate;
      audio.onended = ok;
      audio.onerror = fail;
      audio.play().catch(fail);
    }
  });
}

async function listen() {
  if (playing) { // pause / resume
    paused = !paused;
    if (deviceVoice()) paused ? synth.pause() : synth.resume();
    else paused ? audio.pause() : audio.play();
    $('play').textContent = paused ? '▶ Resume' : '⏸ Pause';
    return;
  }
  stopAll();
  const mine = run;
  playing = true;
  $('play').textContent = '⏸ Pause';
  try {
    for (const span of chunks()) {
      if (mine !== run) return;
      span.forEach(s => s.classList.add('now'));
      span[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
      await speakOne(span.map(s => s.textContent).join(' ').slice(0, 200));
      span.forEach(s => s.classList.remove('now'));
    }
  } catch {
    if (mine === run) alert('No Urdu voice is available right now. Install an Urdu text-to-speech voice in your device settings, or try again while online.');
  }
  if (mine === run) stopListening();
}
function stopListening() {
  run++; playing = false; paused = false;
  synth?.cancel(); audio.pause();
  $('play').textContent = '▶ Listen';
  words.forEach(s => s.classList.remove('now'));
}

/* ---------- Speaking practice ---------- */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const isAppleMobile = /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const SPEECH_LANGS = ['ur-PK', 'ur-IN', 'ur'];
let rec = null, session = null, tick = null, restartTimer = null;

const norm = w => clean(w).replace(/[آأإ]/g, 'ا').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[هۃة]/g, 'ہ').replace(/ۂ/g, 'ہ').replace(/ں/g, 'ن');
function similar(a, b) {
  if (a === b) return true;
  const maxDiff = Math.min(a.length, b.length) >= 6 ? 2 : 1;
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > maxDiff) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > maxDiff) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return diff + (a.length - i) + (b.length - j) <= maxDiff;
}
// follow the reader through the text; tolerate skipped or misheard words
export function follow(target, spoken, from) {
  let at = from; const hits = [];
  for (const s of spoken) {
    for (let i = at; i < Math.min(at + 15, target.length); i++) {
      if (similar(target[i], s)) { hits.push(i); at = i + 1; break; }
    }
  }
  return { hits, at };
}

function setHeard(text, rtl = false) {
  $('heard').dir = rtl ? 'rtl' : 'ltr';
  $('heard').textContent = text;
}

function resetSpeech() {
  words.forEach(s => s.classList.remove('read', 'now'));
  $('wpm').textContent = '0'; $('time').textContent = '0:00'; $('done').textContent = '0%'; $('pauses').textContent = '0';
  setHeard('', true);
}

function update() {
  if (!session) return;
  const secs = (Date.now() - session.start) / 1000;
  $('time').textContent = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
  if (session.mic) {
    if (session.last && !session.gap && Date.now() - session.last > 3000) { session.gap = true; session.pauses++; }
    const spoken = Math.max(session.read.size, session.finalWords + session.interimWords);
    const span = session.last ? (Date.now() - session.start) / 1000 : 0;
    $('wpm').textContent = span > 2 && spoken ? Math.round(spoken / span * 60) : 0;
    $('done').textContent = words.length ? Math.round(session.read.size / words.length * 100) + '%' : '0%';
    $('pauses').textContent = session.pauses;
  }
}

function startSession(mic) {
  stopAll(); resetSpeech();
  if (mic && !Recognition) {
    setHeard('This browser cannot recognise speech. Open in Chrome, Edge or Safari, or use “Timer only”.');
    return;
  }
  session = { mic, start: Date.now(), last: 0, gap: false, pauses: 0, at: 0, read: new Set(), finalWords: 0, interimWords: 0 };
  tick = setInterval(update, 500);
  $(mic ? 'mic' : 'timerBtn').textContent = mic ? '■ Finish' : '■ I finished';
  if (!mic) { setHeard('Timer running — read aloud, then tap “■ I finished”.'); return; }

  const s = session, target = words.map(w => norm(w.textContent));
  let langIdx = 0;
  setHeard('Starting microphone…');

  function launchRec() {
    if (session !== s || !s.mic) return;
    let done = 0;
    rec = new Recognition();
    rec.lang = SPEECH_LANGS[langIdx];
    rec.continuous = !isAppleMobile;
    rec.interimResults = true;

    rec.onstart = () => {
      done = 0;
      if (!s.last) setHeard('Listening… start reading aloud.');
    };
    rec.onresult = e => {
      if (session !== s) return;
      s.last = Date.now(); s.gap = false;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal && i >= done) {
          done = i + 1;
          const toks = text.split(/\s+/).map(norm).filter(Boolean);
          s.finalWords += toks.length;
          const r = follow(target, toks, s.at);
          s.at = r.at;
          r.hits.forEach(h => { s.read.add(h); words[h].classList.add('read'); });
        } else {
          interim += text + ' ';
        }
      }
      const interimToks = interim.split(/\s+/).map(norm).filter(Boolean);
      s.interimWords = interimToks.length;
      if (words.length) {
        const live = follow(target, interimToks, s.at);
        words.forEach(w => w.classList.remove('now'));
        const pos = words[Math.min(live.at, words.length - 1)];
        pos.classList.add('now'); pos.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      const latest = (interim || e.results[e.results.length - 1][0].transcript).trim();
      setHeard(latest.split(/\s+/).slice(-8).join(' '), true);
      update();
    };
    rec.onerror = e => {
      if (session !== s) return;
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'language-not-supported' && langIdx + 1 < SPEECH_LANGS.length) {
        langIdx++;
        return;
      }
      const why = {
        'not-allowed': 'Microphone permission was refused.',
        'service-not-allowed': 'Speech recognition is blocked here. On iPad/iPhone, enable Keyboard Dictation in Settings and try opening the link in Safari directly (not the Home Screen icon).',
        'audio-capture': 'No microphone was detected on this device.',
        'language-not-supported': 'This browser has no Urdu speech recognition. Try Chrome or Edge, or use “Timer only”.',
        network: 'Speech recognition needs an internet connection.',
      };
      setHeard(why[e.error] || 'Recognition error: ' + e.error);
      endSession(false);
    };
    rec.onend = () => {
      if (session === s && s.mic) {
        clearTimeout(restartTimer);
        restartTimer = setTimeout(launchRec, 250);
      }
    };

    try {
      rec.start();
    } catch (err) {
      setHeard('Could not start microphone: ' + (err.message || err.name));
      endSession(false);
    }
  }

  launchRec();
}

function endSession(keep = true) {
  if (!session) return;
  const s = session;
  update();
  session = null;
  clearInterval(tick);
  clearTimeout(restartTimer);
  if (rec) {
    rec.onend = rec.onerror = rec.onresult = rec.onstart = null;
    try { rec.abort(); } catch { /* ignore */ }
    rec = null;
  }
  $('mic').textContent = '🎤 Start speaking'; $('timerBtn').textContent = '⏱ Timer only';
  words.forEach(w => w.classList.remove('now'));
  if (!keep) return;
  const secs = (Date.now() - s.start) / 1000;
  const count = s.mic ? Math.max(s.read.size, s.finalWords + s.interimWords) : words.length;
  if (secs < 5 || !count) {
    setHeard(s.mic ? 'No speech captured yet — speak for at least 5 seconds.' : 'Read for at least 5 seconds to calculate WPM.');
    return;
  }
  const wpm = Math.round(count / secs * 60);
  const coverage = s.mic && words.length ? Math.round(s.read.size / words.length * 100) : null;
  const match = s.mic ? Math.round(s.read.size / Math.max(s.at, 1) * 100) : null;
  $('wpm').textContent = wpm;
  const goal = wpm >= settings.goal ? 'Goal reached! 🎉' : `Goal: ${settings.goal} WPM.`;
  setHeard(`${wpm} WPM${s.mic && s.read.size ? ` · ${match}% text match` : ''}. ${goal}`);
  store.set('sessions', [...store.get('sessions', []), { day: today(), title: article.title, wpm, match, coverage, secs: Math.round(secs) }].slice(-200));
}
function stopAll() { stopListening(); endSession(false); setHeard('', true); }

/* ---------- Menu pages ---------- */
function page(name) {
  closeMenu(); show('page');
  const p = $('page');
  p.innerHTML = '<button class="pill" id="home">← Articles</button>';
  p.querySelector('#home').onclick = () => { show('list'); renderList(); };
  const add = html => p.insertAdjacentHTML('beforeend', html);
  if (name === 'saved') {
    add('<h2>Saved articles</h2>' + (saved.length ? '' : '<p>Press ☆ Save on an article to keep it.</p>'));
    p.append(...saved.map(card));
  } else if (name === 'words') {
    const list = store.get('words', []);
    add('<h2>My words</h2>' + (list.length ? '<table>' + list.map(w => `<tr><td>${esc(w.gloss)}</td><td lang="ur" dir="rtl">${esc(w.word)}</td></tr>`).join('') + '</table>' : '<p>Tap a word, then “＋ My words”.</p>'));
  } else if (name === 'progress') {
    const s = store.get('sessions', []);
    if (!s.length) return add('<h2>Speaking progress</h2><p>Finish a speaking session of at least 10 seconds to see it here.</p>');
    const last = s.slice(-20), max = Math.max(...last.map(x => x.wpm));
    const days = new Set(s.map(x => x.day));
    let streak = 0; const d = new Date();
    if (!days.has(today())) d.setDate(d.getDate() - 1);
    while (days.has(d.toLocaleDateString('en-CA'))) { streak++; d.setDate(d.getDate() - 1); }
    add(`<h2>Speaking progress</h2><p>Best <b>${Math.max(...s.map(x => x.wpm))} WPM</b> · ${s.length} sessions · ${streak}-day streak</p>
      <div class="spark">${last.map(x => `<i style="height:${x.wpm / max * 100}%" title="${x.wpm} WPM"></i>`).join('')}</div>
      <table>${[...last].reverse().map(x => `<tr><td>${x.day}</td><td>${x.wpm} WPM</td><td>${x.match == null ? 'timer' : x.match + '% match'}</td><td lang="ur" dir="rtl">${esc(x.title)}</td></tr>`).join('')}</table>`);
  } else {
    add(`<h2>Sources and help</h2>
      <p>Full articles: Urdu Wikipedia (CC BY-SA) and Wikisource. News: the publisher’s own headline and summary from BBC Urdu, DW Urdu and Independent Urdu, with a link to the full story.</p>
      <p>Meanings: MyMemory automatic translation and Wiktionary. Single-word machine translation can be wrong, so check important words.</p>
      <p>Speaking scores come from your browser’s speech recognition, which may send audio to the browser maker and can mishear. Treat the match figure as a guide, not a grade.</p>
      <p>Articles refresh the first time you open the app each day, or when you press ↻.</p>`);
  }
}

/* ---------- Controls ---------- */
function apply() {
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.style.setProperty('--size', settings.size + 'px');
  store.set('settings', settings);
}
const closeMenu = () => { $('menu').classList.remove('open'); $('shade').hidden = true; };
$('menuBtn').onclick = () => { $('menu').classList.add('open'); $('shade').hidden = false; };
$('closeMenu').onclick = $('shade').onclick = closeMenu;
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => page(b.dataset.view));
for (const k of ['size', 'rate', 'voice', 'goal', 'gloss']) {
  $(k).value = settings[k];
  $(k).oninput = () => { settings[k] = k === 'goal' ? (+$(k).value || 90) : $(k).value; apply(); };
}
$('themeBtn').onclick = () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; apply(); };
$('refreshBtn').onclick = () => { show('list'); refresh(); };
$('back').onclick = () => { show('list'); renderList(); };
$('save').onclick = () => {
  const has = saved.some(s => s.id === article.id);
  saved = has ? saved.filter(s => s.id !== article.id) : [article, ...saved];
  store.set('saved', saved);
  $('save').textContent = has ? '☆ Save' : '★ Saved';
};

document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
  stopAll(); closePop();
  $('listenDock').hidden = tab !== 'read';
  $('speakDock').hidden = tab !== 'speak';
});

// full screen: hide the chrome everywhere, use the browser's full screen where it exists
function exitFull() {
  document.body.classList.remove('focus');
  $('full').textContent = '⛶ Full screen';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('full').onclick = () => {
  if (document.body.classList.contains('focus')) return exitFull();
  document.body.classList.add('focus');
  $('full').textContent = '✕ Exit full screen';
  document.documentElement.requestFullscreen?.().catch(() => {});
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) exitFull(); });

$('reader').addEventListener('click', e => { if (e.target.classList.contains('w') && !session) lookup(e.target); });
$('closePop').onclick = closePop;
$('say').onclick = () => { stopListening(); speakOne(current.word).catch(() => {}); };
$('keep').onclick = () => {
  const list = store.get('words', []).filter(w => w.word !== current.word);
  store.set('words', [{ word: current.word, gloss: current.gloss }, ...list]);
  $('keep').textContent = '✓ Added';
  setTimeout(() => $('keep').textContent = '＋ My words', 1200);
};
$('play').onclick = () => { closePop(); listen(); };
$('stopPlay').onclick = stopListening;
$('mic').onclick = () => { closePop(); session ? endSession() : startSession(true); };
$('timerBtn').onclick = () => { closePop(); session ? endSession() : startSession(false); };

// install
let prompt = null;
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (!installed) $('installBtn').hidden = false;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('installBtn').hidden = false; });
addEventListener('appinstalled', () => $('installBtn').hidden = true);
$('installBtn').onclick = async () => {
  if (prompt) { prompt.prompt(); await prompt.userChoice; prompt = null; return; }
  alert(ios ? 'In Safari, tap the Share button, then “Add to Home Screen”.' : 'Open your browser menu and choose “Install app” or “Add to Home screen”.');
};

if (synth) synth.onvoiceschanged = fillVoices;
fillVoices();
apply();
renderList();
daily();
document.addEventListener('visibilitychange', () => { if (!document.hidden) daily(); });
setInterval(daily, 15 * 60 * 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
