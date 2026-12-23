// The phone: join, answer, watch the reveal.
const main = document.getElementById('main'), teamEl = document.getElementById('team'), statusEl = document.getElementById('status');
let token = localStorage.getItem('nytaar.token');
let S = null, drawn = '', joker = false, stake = null, num = null, sending = null, fails = 0;

const mid = (title, ...rest) => main.replaceChildren(el('div', { class: 'mid' }, title && el('h1', {}, title), ...rest));

function joinForm() {
  drawn = 'join'; S = null; teamEl.textContent = ''; statusEl.textContent = '';
  const code = new URLSearchParams(location.search).get('k') || '';
  const nameIn = el('input', { type: 'text', maxlength: 22, required: true, autocomplete: 'off', placeholder: 'Fx Champagnebrigaden' });
  const codeIn = el('input', { type: 'text', inputmode: 'numeric', maxlength: 4, required: true, autocomplete: 'off', value: code, placeholder: '4 tal fra skærmen' });
  const btn = el('button', { class: 'cta' }, 'Vær med');
  mid('Nytårs\u00adquiz 2026', el('form', { onsubmit: async e => {
    e.preventDefault(); btn.disabled = true;
    try {
      token = await rpc('nytaar_join', { p_code: codeIn.value, p_name: nameIn.value });
      localStorage.setItem('nytaar.token', token);
      stayAwake(); drawn = ''; poll();
    } catch (err) { toast(err.server ? err.message : 'Ingen forbindelse. Prøv igen.'); btn.disabled = false; }
  } }, el('label', {}, 'Holdnavn', nameIn), el('label', { hidden: !!code }, 'Kode', codeIn), btn),
  el('p', {}, 'Én telefon pr. hold.'));
}

async function send(value) {
  if (sending || S?.me?.mine) return;
  sending = { idx: S.idx, value }; draw(true);
  navigator.vibrate?.(40);
  for (let i = 0; i < 4 && sending; i++) {
    try {
      const at = Date.now();
      const st = await rpc('nytaar_answer', { p_token: token, p_idx: sending.idx, p_value: value, p_joker: joker, p_stake: stake ?? 0 });
      syncClock(st, at); take(st);
      if (!st.me.mine && st.idx === sending?.idx) toast('Tiden nåede at løbe ud');
      break;
    } catch (err) {
      if (err.server) { toast(err.message); break; }
      if (i === 3) toast('Svaret kom ikke igennem. Prøv igen.');
      await new Promise(r => setTimeout(r, 500));
    }
  }
  sending = null; draw(true);
}

function take(st) {
  if (S && st.game === S.game && st.version < S.version) return;
  if (!S || st.idx !== S.idx || st.game !== S.game) { joker = false; stake = null; num = null; }
  if (S && st.phase === 'read' && st.idx !== S.idx) navigator.vibrate?.(80);
  S = st;
}

function draw(force) {
  if (!S) return;
  const mine = S.me.mine || (sending && sending.idx === S.idx ? { value: sending.value, joker, stake } : null);
  const shown = S.phase === 'reveal' && serverNow() >= S.phaseAt + REVEAL_DELAY;
  const sig = [S.game, S.phase, S.idx, S.q?.parts.length, !!S.me.mine, !!sending, shown].join();
  if (!force && sig === drawn) return;
  drawn = sig;
  teamEl.textContent = S.me.name;
  const live = ['read', 'timer', 'closed'].includes(S.phase);
  statusEl.textContent = live || S.phase === 'reveal' ? `${S.idx + 1} af ${S.total}` : '';
  const q = S.q;

  if (S.phase === 'lobby') return mid('I er med!', el('p', {}, 'Læg telefonen midt på bordet. Quizzen starter på skærmen om lidt.'),
    el('p', {}, 'Første tryk er endeligt, så lyt spørgsmålet færdigt. Eller tag chancen: Det første rigtige svar giver 25 ekstra point.'));
  if (S.phase === 'intro') return mid('Så er svarene inde', el('p', {}, 'Kig op på skærmen. Nu kommer afsløringen.'));
  if (S.phase === 'end') {
    const me = S.teams.find(t => t.name === S.me.name), top = Math.max(...S.teams.map(t => t.score));
    return mid(me.score === top ? (S.teams.filter(t => t.score === top).length > 1 ? 'Uafgjort!' : 'I vandt!') : 'Godt kæmpet!',
      el('div', { class: 'num' }, `${me.score} point`), el('p', {}, `${me.right} rigtige ud af ${S.total}. Godt nytår!`));
  }
  if (S.phase === 'reveal') {
    const me = S.teams.find(t => t.name === S.me.name);
    return mid(null, el('p', {}, 'I svarede'), el('div', { class: 'big', style: 'font-size:1.9rem' }, answerText(me.value, q)),
      shown ? el('div', { class: 'num', style: `color:var(--${me.pts > 0 ? 'good' : me.pts < 0 ? 'bad' : 'mute'})` }, (me.pts > 0 ? '+' : '') + me.pts)
            : el('p', {}, 'Var det rigtigt?'));
  }

  const open = S.phase !== 'closed' && !mine;
  const kids = [];
  if (S.phase === 'timer') kids.push(el('div', { class: 'tline' }, el('i', { id: 'tbar' })));
  kids.push(el('div', { class: 'ptext' }, q.parts.map(p => el('p', {}, p))));
  const box = el('div', { class: 'answers' });

  if (q.kind === 'wager') {
    box.append(el('div', { class: 'lead' }, 'Hvor meget satser I? Forkert svar koster indsatsen.'),
      el('div', { class: 'stakes' }, [0, 100, 200, 300].map(n => el('button', {
        'aria-pressed': String((mine ? mine.stake : stake) === n), disabled: !open, onclick: () => { stake = n; draw(true); } }, String(n)))));
  } else if (open && !S.me.jokerUsed) {
    box.append(el('button', { class: 'joker', 'aria-pressed': String(joker), onclick: () => { joker = !joker; draw(true); } },
      joker ? 'Jokeren er klar: Dobbelt op!' : 'Brug jeres ene joker (dobbelt point)'));
  }
  if (q.kind === 'closest') {
    if (num === null) num = q.start;
    const val = mine ? mine.value : num;
    const out = el('div', { class: 'num' }, fmt(val, q));
    box.append(out);
    if (open) {
      const range = el('input', { type: 'range', min: q.min, max: q.max, step: q.step, value: num, 'aria-label': 'Jeres bud' });
      const set = v => { num = Math.min(q.max, Math.max(q.min, Math.round(v / q.step) * q.step)); num = Number(num.toFixed(1)); range.value = num; out.textContent = fmt(num, q); };
      range.addEventListener('input', () => set(Number(range.value)));
      box.append(el('div', { class: 'dial' }, el('button', { 'aria-label': 'Mindre', onclick: () => set(num - q.step) }, '−'), range,
        el('button', { 'aria-label': 'Mere', onclick: () => set(num + q.step) }, '+')),
        el('button', { class: 'cta', onclick: () => send(num) }, 'Lås svaret'));
    }
  } else {
    q.options.forEach((o, i) => box.append(el('button', {
      class: `opt ${'abcd'[i]}${mine?.value == i ? ' mine' : ''}`, disabled: !open || (q.kind === 'wager' && stake === null), onclick: () => send(i),
    }, el('span', { class: 'l' }, LETTERS[i]), el('span', {}, o))));
  }
  box.append(el('div', { class: 'locked' }, mine ? (S.me.mine ? `Svaret er låst${mine.joker ? ' med joker' : ''}` : 'Sender …') : S.phase === 'closed' ? 'Tiden er gået' : ''));
  kids.push(box);
  main.replaceChildren(...kids);
}

function frame() {
  const bar = document.getElementById('tbar');
  if (bar && S?.deadline) bar.style.width = Math.max(0, Math.min(100, (S.deadline - serverNow()) / ((S.q.kind === 'closest' || S.q.kind === 'wager') ? 450 : 300))) + '%';
  if (S?.phase === 'timer' && serverNow() > S.deadline + 300) { S.phase = 'closed'; }
  if (S) draw();
  requestAnimationFrame(frame);
}

let timer;
async function poll() {
  clearTimeout(timer);
  if (token) {
    try {
      const at = Date.now(), st = await rpc('nytaar_state', { p_token: token });
      if (!st) { token = null; localStorage.removeItem('nytaar.token'); joinForm(); }
      else { syncClock(st, at); take(st); draw(); }
      fails = 0; statusEl.classList.remove('offline');
    } catch { if (++fails > 2) { statusEl.textContent = 'Forbinder igen …'; statusEl.classList.add('offline'); drawn = ''; } }
  }
  timer = setTimeout(poll, 700);
}

let lock;
async function stayAwake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { stayAwake(); if (token) poll(); } });
document.addEventListener('click', () => { if (!lock || lock.released) stayAwake(); });

if (!token) joinForm(); else mid(null, el('p', {}, 'Finder jeres hold …'));
poll(); frame();
