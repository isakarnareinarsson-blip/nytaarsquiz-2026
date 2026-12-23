// Shared by the big screen and the phones.
const API = 'https://jyyzhvyblfpovyxzsqgi.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_cKLNSIwyWlMJ1t3iAhu4IQ_ixoxQHij'; // public by design, only opens the nytaar_* functions
const REVEAL_DELAY = 2000; // ms of suspense before the correct answer lights up
const LETTERS = ['A', 'B', 'C', 'D'];

async function rpc(fn, args) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(API + fn, {
      method: 'POST', signal: ctl.signal, cache: 'no-store',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(body?.message || 'Noget gik galt'); e.server = true; throw e; }
    return body;
  } finally { clearTimeout(t); }
}

// Phones and laptop rarely agree on the time, so everything follows the server clock.
let offset = null, bestTrip = Infinity;
function syncClock(state, sentAt) {
  const got = Date.now(), trip = got - sentAt;
  if (offset === null || trip <= bestTrip) { bestTrip = trip; offset = state.now + trip / 2 - got; }
  else bestTrip += 5;
}
const serverNow = () => Date.now() + (offset || 0);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}

function fmt(v, q) {
  const dec = String(q.step).includes('.') ? 1 : 0;
  return Number(v).toLocaleString('da-DK', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (q.unit ? ' ' + q.unit : '');
}
const answerText = (v, q) => v == null ? 'Intet svar' : q.kind === 'closest' ? fmt(v, q) : q.options[v];

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { class: 'toast', role: 'alert' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 5000);
}
