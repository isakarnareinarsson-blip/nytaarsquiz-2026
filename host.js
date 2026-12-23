// The big screen. One button (or the space bar) drives the whole show.
const $ = id => document.getElementById(id);
const stage = $('stage'), nextBtn = $('next'), hint = $('hint');
const hash = new URLSearchParams(location.hash.slice(1)).get('k');
if (hash) { localStorage.setItem('nytaar.host', hash); history.replaceState(null, '', location.pathname); }
const hostKey = localStorage.getItem('nytaar.host');
const joinBase = new URL('./', location.href).href;
let S = null, drawn = '', busy = false, locksSig = null;

/* ---------- Sound ---------- */
let ac, muted = localStorage.getItem('nytaar.mute') === '1';
function audio() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; }
function tone(freq, start, dur, { type = 'sine', vol = .2, to } = {}) {
  if (muted || !ac) return;
  const t = ac.currentTime + start, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + .05);
}
function noise(start, dur, vol, freq = 900) {
  if (muted || !ac) return;
  const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(ac.destination); s.start(ac.currentTime + start);
}
const sfx = {
  part: () => { tone(520, 0, .12, { type: 'triangle', vol: .12 }); tone(780, .07, .16, { type: 'triangle', vol: .1 }); },
  tick: hot => tone(hot ? 1250 : 900, 0, .05, { type: 'square', vol: hot ? .09 : .04 }),
  lock: () => { tone(440, 0, .09, { type: 'triangle', vol: .2 }); tone(880, .08, .14, { type: 'triangle', vol: .2 }); },
  bell: (at = 0) => [1, 2, 2.76, 4.1].forEach((m, i) => tone(220 * m, at, 2.4 / (i + 1), { vol: .22 / (i + 1) })),
  drum: () => { const n = 24; for (let i = 0; i < n; i++) noise(i * (REVEAL_DELAY - 1100) / 1000 / n, .09, .1 + .3 * i / n, 420); },
  right: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .4, { type: 'triangle', vol: .2 })),
  nobody: () => [392, 370, 349, 330].forEach((f, i) => tone(f, i * .26, i === 3 ? .8 : .24, { type: 'sawtooth', vol: .09 })),
  fanfare: () => { [[523, 0], [523, .16], [523, .32], [698, .48], [880, .8], [784, 1.12], [880, 1.28], [1047, 1.5]].forEach(([f, t], i) => { tone(f, t, i === 7 ? 1.6 : .28, { type: 'sawtooth', vol: .1 }); tone(f / 2, t, i === 7 ? 1.6 : .28, { type: 'triangle', vol: .16 }); }); },
  boom: () => noise(0, .9, .35, 260),
};

/* ---------- Fireworks ---------- */
const cv = $('sky'), cx = cv.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let sparks = [], rockets = [], stars = [], show = 0, nextShot = 0;
function size() { cv.width = innerWidth; cv.height = innerHeight; stars = Array.from({ length: 90 }, () => [Math.random() * cv.width, Math.random() * cv.height * .8, Math.random() * 1.3 + .3]); }
addEventListener('resize', size); size();
function burst(x, y) {
  const c = ['#f6c453', '#ff6b5e', '#38b6ff', '#3ddc97', '#fbf3df'][Math.random() * 5 | 0], n = 70, r = 2.5 + Math.random() * 3.5;
  for (let i = 0; i < n; i++) { const a = i / n * 6.283, v = r * (.75 + Math.random() * .35); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c }); }
  if (show === 2) sfx.boom();
}
function sky(t) {
  cx.clearRect(0, 0, cv.width, cv.height);
  cx.fillStyle = '#fbf3df'; cx.globalAlpha = .45; for (const [x, y, r] of stars) { cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); }
  if (show && !calm && t > nextShot && !document.hidden) { rockets.push({ x: cv.width * (.08 + Math.random() * .84), y: cv.height, to: cv.height * (.1 + Math.random() * .35) }); nextShot = t + (show === 2 ? 450 : 2600); }
  rockets = rockets.filter(r => { r.y -= cv.height / 70; cx.globalAlpha = .9; cx.fillRect(r.x, r.y, 2, 12); if (r.y <= r.to) { burst(r.x, r.y); return false; } return true; });
  sparks = sparks.filter(s => { s.x += s.vx; s.y += s.vy; s.vy += .045; s.vx *= .985; s.vy *= .985; s.life -= .013; if (s.life <= 0) return false; cx.globalAlpha = s.life * (show === 2 ? 1 : .55); cx.fillStyle = s.c; cx.fillRect(s.x, s.y, 3, 3); return true; });
  cx.globalAlpha = 1;
}

/* ---------- Views ---------- */
function clock() {
  let ticks = '';
  for (let i = 0; i < 12; i++) ticks += `<line x1="100" y1="${i % 3 ? 20 : 16}" x2="100" y2="30" stroke="#f6c453" stroke-width="${i % 3 ? 3 : 6}" transform="rotate(${i * 30} 100 100)"/>`;
  const d = el('div', { class: 'clock', id: 'clock' });
  d.innerHTML = `<svg viewBox="0 0 200 200" role="img" aria-label="Nedtælling til midnat"><circle class="rim" cx="100" cy="100" r="92" fill="#151f55" stroke="#f6c453" stroke-width="7"/>${ticks}
    <line x1="100" y1="100" x2="100" y2="58" stroke="#fbf3df" stroke-width="9" stroke-linecap="round" transform="rotate(-4 100 100)"/>
    <line class="hand" id="hand" x1="100" y1="112" x2="100" y2="28" stroke="#f6c453" stroke-width="5" stroke-linecap="round"/><circle cx="100" cy="100" r="7" fill="#f6c453"/></svg>`;
  return d;
}
const head = right => el('div', { class: 'qhead' }, el('span', {}, el('b', {}, `Spørgsmål ${S.idx + 1} af ${S.total}`), ` · ${S.q.category}`), right);

function lobby() {
  const url = `${joinBase}?k=${S.code}`, qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const box = el('div'); box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  stage.replaceChildren(el('div', { class: 'lobby' },
    el('div', {}, el('h1', {}, 'Nytårsquiz 2026'),
      el('ul', { class: 'rules' },
        el('li', {}, el('b', {}, 'Første tryk er endeligt.'), ' I må svare, mens der læses op. Men pas på: Nogle spørgsmål drejer til sidst.'),
        el('li', {}, el('b', {}, '100 point'), ' for rigtigt svar og 25 ekstra til det første rigtige hold.'),
        el('li', {}, el('b', {}, 'Én joker'), ' pr. hold giver dobbelt point. Vælg den, før I svarer.'),
        el('li', {}, el('b', {}, 'Tættest på vinder'), ', når svaret er et tal.'),
        el('li', {}, el('b', {}, 'Ingen facit undervejs.'), ' Alt bliver afsløret til sidst.')),
      el('div', { class: 'crew', id: 'crew' })),
    el('div', { class: 'join' }, box, el('p', { style: 'margin-top:1em' }, 'Scan med én telefon pr. hold'), el('div', { class: 'code' }, S.code))));
}

function question(fresh) {
  const q = S.q, n = q.parts.length;
  const locks = el('div', { class: 'locks', id: 'locks' });
  stage.replaceChildren(head(locks),
    el('div', { class: 'qbody' },
      el('div', { class: 'parts' }, q.parts.map((p, i) => el('p', { class: (i === n - 1 ? 'now' : '') + (fresh && i === n - 1 ? ' in' : '') }, p))),
      el('div', { class: 'side' }, clock(), el('div', { class: 'count', id: 'count' }))),
    q.kind === 'closest' ? el('div', { class: 'guess' }, 'Skriv jeres bud på telefonen. Tættest på får 100 point.')
      : el('div', { class: 'opts' }, q.options.map((o, i) => el('div', { class: 'opt ' + 'abcd'[i] }, el('span', { class: 'l' }, LETTERS[i]), el('span', {}, o)))));
}

function reveal() {
  const q = S.q, last = S.idx === S.total - 1, max = Math.max(500, ...S.teams.map(t => Math.max(t.before, t.before + t.pts)));
  const chip = t => t.name + (t.joker ? ' ×2' : '') + (q.kind === 'wager' && t.value != null ? ` satser ${t.stake}` : '');
  const body = q.kind === 'closest'
    ? el('div', { class: 'guesses' }, S.teams.map(t => el('div', { 'data-win': t.correct ? 1 : null }, el('span', {}, chip(t)), el('span', {}, answerText(t.value, q)))))
    : el('div', { class: 'opts', style: 'padding:0' }, q.options.map((o, i) => el('div', { class: 'opt ' + 'abcd'[i], 'data-ok': i == S.answer ? 1 : 0 },
        el('span', { class: 'l' }, LETTERS[i]), el('span', {}, o), el('span', { class: 'who' }, S.teams.filter(t => t.value != null && t.value == i).map(t => el('span', {}, chip(t)))))));
  stage.replaceChildren(head(), el('div', { class: 'rev' },
    el('h2', {}, q.parts.slice(-2).join(' ')), body,
    el('p', { class: 'fact hide' }, el('b', {}, answerText(S.answer, q) + '. '), S.fact),
    el('div', { class: 'scores' }, S.teams.map(t => el('div', { class: 'score' }, el('span', {}, t.name),
      el('div', { class: 'track' }, el('div', { class: 'fill', 'data-to': last ? 0 : Math.max(0, t.before + t.pts) / max * 100, style: `width:${last ? 0 : Math.max(0, t.before) / max * 100}%` })),
      el('span', { class: 'n', 'data-to': t.before + t.pts }, last ? '?' : String(t.before)),
      el('span', { class: 'd hide ' + (t.pts > 0 ? 'up' : t.pts < 0 ? 'down' : 'zero') }, (t.pts > 0 ? '+' : '') + t.pts))))));
}
function light() {
  const last = S.idx === S.total - 1;
  stage.querySelectorAll('[data-ok]').forEach(n => n.classList.add(n.dataset.ok === '1' ? 'right' : 'wrong'));
  stage.querySelectorAll('[data-win]').forEach(n => n.classList.add('win'));
  stage.querySelectorAll('.hide').forEach(n => n.classList.remove('hide'));
  if (!last) { stage.querySelectorAll('.fill').forEach(n => { n.style.width = n.dataset.to + '%'; }); stage.querySelectorAll('.score .n').forEach(n => { n.textContent = n.dataset.to; }); }
  else stage.querySelectorAll('.score .d').forEach(n => { n.textContent = n.classList.contains('up') ? 'Rigtigt!' : 'Av!'; });
  S.teams.some(t => t.correct) ? sfx.right() : sfx.nobody();
}
function finish() {
  const r = [...S.teams].sort((a, b) => b.score - a.score), win = r.filter(t => t.score === r[0].score);
  stage.replaceChildren(el('div', { class: 'center' }, el('p', {}, win.length > 1 ? 'Uafgjort! Delt førsteplads til' : 'Vinderen af 2026 er'),
    el('h1', { style: `font-size:${Math.min(7, 74 / win.map(t => t.name).join(' og ').length).toFixed(2)}em` }, win.map(t => t.name).join(' og ')),
    el('div', { class: 'podium' }, r.map(t => el('div', {}, el('span', {}, `${t.name}, ${t.right} rigtige`), el('span', {}, `${t.score} point`)))),
    el('p', {}, 'Skål og godt nytår!')));
}

// While a question is read aloud, each line stays up for about as long as it takes to say it.
// Then the next line appears by itself, and after the last line the clock starts.
const readTime = text => Math.max(2500, 1200 + text.length * 70);
let autoTry = 0;
function autoRead(now) {
  if (S.phase !== 'read' || busy || Date.now() < autoTry) return;
  if (now >= S.phaseAt + readTime(S.q.parts.at(-1))) { autoTry = Date.now() + 2000; next(true); }
}

let lit = false, lastTick = -1;
function draw() {
  const sig = [S.game, S.phase, S.idx, S.q?.parts.length, S.code].join();
  if (sig !== drawn) {
    const prev = drawn.split(','); drawn = sig; locksSig = null; lastTick = -1;
    const samePart = prev[2] === String(S.idx) && prev[3] === String(S.q?.parts.length) && prev[1] !== 'reveal';
    show = S.phase === 'end' ? 2 : S.phase === 'lobby' || S.phase === 'intro' ? 1 : 0;
    if (S.phase === 'lobby') lobby();
    else if (S.phase === 'intro') { stage.replaceChildren(el('div', { class: 'center' }, el('h1', {}, 'Den store afsløring'), el('p', {}, 'Alle svar er låst. Fyld glassene, for nu gennemgår vi det hele fra begyndelsen.'))); sfx.bell(); }
    else if (S.phase === 'reveal') { lit = false; reveal(); if (serverNow() < S.phaseAt + 1500) sfx.drum(); }
    else if (S.phase === 'end') { finish(); sfx.fanfare(); }
    else { if (S.phase === 'closed') sfx.bell(); else if (!samePart) sfx.part(); question(!samePart); }
    button();
  }
  const ls = S.teams.map(t => t.name + t.answered).join('|');
  if (ls !== locksSig) {
    const old = locksSig; locksSig = ls;
    if (S.phase === 'lobby') { $('crew').replaceChildren(...(S.teams.length ? S.teams.map(t => el('span', {}, t.name)) : [el('em', {}, 'Venter på hold …')])); if (old !== null && S.teams.length) sfx.lock(); button(); }
    const box = $('locks');
    if (box) { box.replaceChildren(...S.teams.map(t => el('div', { class: t.answered ? 'yes' : null }, `${t.name}: ${t.answered ? 'låst' : S.phase === 'closed' ? 'intet svar' : 'tænker'}`))); if (old !== null && S.teams.some(t => t.answered)) sfx.lock(); button(); }
  }
}
function button() {
  const last = S.idx === S.total - 1;
  const [label, tip] = {
    lobby: ['Start quizzen', S.teams.length ? `${S.teams.length} hold er klar` : 'Holdene skal scanne koden først'],
    read: ['', ''], // nothing to press while reading, it runs by itself (the space bar still skips ahead)
    timer: ['Stop uret', 'Uret stopper selv, når alle har svaret'],
    closed: last ? ['Videre til finalen', 'Alle spørgsmål er stillet'] : ['Næste spørgsmål', 'Svarene er låst'],
    intro: ['Start afsløringen', ''], reveal: last ? ['Kår vinderen', ''] : ['Næste svar', ''], end: ['Spil igen', 'Tak for i år'],
  }[S.phase];
  nextBtn.textContent = label; nextBtn.style.visibility = S.phase === 'read' ? 'hidden' : '';
  hint.textContent = S.phase === 'read' ? 'Læs højt. Teksten og uret kører af sig selv.' : S.phase === 'end' ? tip : tip ? `${tip}. Mellemrum virker også.` : 'Mellemrum virker også.';
  nextBtn.disabled = busy || (S.phase === 'lobby' && !S.teams.length) || (S.phase === 'reveal' && !lit);
}

function frame(t) {
  sky(t);
  if (S) {
    const now = serverNow();
    autoRead(now);
    if (S.phase === 'timer') {
      const left = Math.max(0, S.deadline - now), full = S.q.kind === 'closest' || S.q.kind === 'wager' ? 45000 : 30000, sec = Math.ceil(left / 1000);
      $('hand')?.setAttribute('transform', `rotate(${-180 * Math.min(1, left / full)} 100 100)`);
      if (sec !== lastTick && sec > 0) { lastTick = sec; $('count').textContent = `${sec} sek.`; $('clock').classList.toggle('hot', sec <= 10); sfx.tick(sec <= 10); }
      if (left <= 0) { S.phase = 'closed'; draw(); }
    } else if ($('hand')) { $('hand').setAttribute('transform', `rotate(${S.phase === 'closed' ? 0 : -180} 100 100)`); $('count').textContent = S.phase === 'closed' ? 'Lukket' : 'Lyt efter'; }
    if (S.phase === 'reveal' && !lit && now >= S.phaseAt + REVEAL_DELAY) { lit = true; light(); button(); }
  }
  requestAnimationFrame(frame);
}

/* ---------- Talking to the server ---------- */
async function call(action, version = null) {
  const at = Date.now(), st = await rpc('nytaar_host', { p_key: hostKey, p_action: action, p_version: version });
  if (!st) return call('new');
  syncClock(st, at);
  if (!S || st.game !== S.game || st.version >= S.version) { S = st; draw(); }
}
async function next(auto = false) {
  audio();
  if (busy || nextBtn.disabled || !S) return;
  if (S.phase === 'end') return newGame();
  // ignore an accidental double press, or a press just as something moved on by itself
  if (auto !== true && serverNow() < S.phaseAt + (S.phase === 'timer' ? 1500 : S.phase === 'read' ? 800 : 0)) return;
  busy = true; button();
  try { await call('next', S.version); } catch (e) { toast(e.server ? e.message : 'Ingen forbindelse. Prøv igen.'); }
  busy = false; button();
}
async function newGame() {
  if (S?.teams.length && !confirm('Start et nyt spil? Resultatet forsvinder, og holdene skal scanne koden igen.')) return;
  try { drawn = ''; await call('new'); } catch (e) { toast(e.message); }
}
nextBtn.onclick = () => next(); $('new').onclick = newGame;
$('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
const muteLabel = () => { $('mute').textContent = muted ? 'Lyd fra' : 'Lyd til'; };
$('mute').onclick = () => { muted = !muted; localStorage.setItem('nytaar.mute', muted ? '1' : '0'); audio(); muteLabel(); }; muteLabel();
addEventListener('keydown', e => { if (!e.repeat && ['Space', 'ArrowRight', 'PageDown', 'Enter'].includes(e.code)) { e.preventDefault(); if (S?.phase !== 'end') next(); } });
addEventListener('pointerdown', audio, { once: true });
async function awake() { try { await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });

(async function loop() {
  if (!hostKey) { stage.replaceChildren(el('div', { class: 'center' }, el('h1', {}, 'Værtslink mangler'), el('p', {}, 'Åbn det private værtslink. Holdene skal bruge QR-koden på skærmen.'))); return; }
  awake();
  let fails = 0;
  for (;;) {
    if (!busy) try { await call('state'); if (fails > 2) button(); fails = 0; }
      catch (e) { if (e.server) { hint.textContent = e.message; } else if (++fails > 2) hint.textContent = 'Mistede forbindelsen, prøver igen …'; }
    await new Promise(r => setTimeout(r, 600));
  }
})();
requestAnimationFrame(frame);
