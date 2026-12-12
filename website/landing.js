// LocalPrice landing: narrated price-journey simulator + code tabs.
// The maths mirrors src/domain/pricing (pricing-engine.ts, constraints.ts, inr-rounding.ts).
// Keep CONFIG in sync with pricing.config.ts. FX rates are indicative only.

const CONFIG = {
  affordabilityFactor: 0.35,
  categoryFactors: { saas: 1.0, ai_tool: 1.0, developer_tool: 1.1, online_course: 0.85 },
  lowPricePoints: [99, 149, 199, 249, 299, 399, 499, 599, 699, 799, 899, 999],
  thousandPriceEndings: [99, 199, 299, 499, 699, 799, 999],
};
const FX = { USD: 84.7, EUR: 91.8, JPY: 0.565, KRW: 0.0605, AED: 23.06 };
const DEFAULT_PRICE = { USD: 49, EUR: 49, JPY: 7400, KRW: 65000, AED: 179 };
const COST_STEP = { USD: 1, EUR: 1, JPY: 50, KRW: 500, AED: 1 };
const CATEGORY = {
  saas: { label: 'software subscription', why: 'Software subscriptions keep their full value' },
  ai_tool: { label: 'AI tool', why: 'AI tools keep their full value' },
  developer_tool: { label: 'developer tool', why: 'Tools for developers hold their value a little better' },
  online_course: { label: 'online course', why: 'Courses sell on volume in India, so they go a little lower' },
};

/* ---------------- engine port ---------------- */
const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function nearbyPricePoints(target) {
  const set = new Set(CONFIG.lowPricePoints);
  const k = Math.floor(target / 1000);
  for (let t = Math.max(1, k - 2); t <= k + 2; t += 1) for (const e of CONFIG.thousandPriceEndings) set.add(t * 1000 + e);
  const f = Math.round((target + 1) / 500);
  for (let s = Math.max(1, f - 6); s <= f + 6; s += 1) set.add(s * 500 - 1);
  const th = Math.round((target + 1) / 1000);
  for (let s = Math.max(1, th - 4); s <= th + 4; s += 1) set.add(s * 1000 - 1);
  return [...set];
}
function roundToInrPricePoint(target, floor, ceiling) {
  const lo = Math.ceil(Math.max(floor, 0.01) * 100) / 100;
  const hi = Math.floor(ceiling * 100) / 100;
  if (lo > hi) return null;
  const best = nearbyPricePoints(target).filter((c) => c >= lo && c <= hi)
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0];
  return round2(best ?? clamp(target, lo, hi));
}
function calculate({ amount, currency, productType, cost, margin }) {
  const rate = FX[currency];
  const fxAmount = amount * rate;
  const ppp = fxAmount * CONFIG.affordabilityFactor;
  const categoryFactor = CONFIG.categoryFactors[productType];
  const raw = ppp * categoryFactor;
  const costInr = cost * rate;
  const floor = cost > 0 ? costInr / (1 - margin / 100) : 0;
  const ceiling = fxAmount;
  const base = { rate, fxAmount, ppp, categoryFactor, raw, costInr, floor, ceiling };
  if (floor > ceiling) return { ...base, error: true };
  const safe = clamp(raw, floor, ceiling);
  const price = roundToInrPricePoint(safe, floor, ceiling);
  if (price === null) return { ...base, error: true };
  return {
    ...base, error: false, safe, price, floorHit: floor > 0 && raw < floor,
    rangeMin: roundToInrPricePoint(clamp(safe * 0.9, floor, price), floor, price),
    rangeMax: roundToInrPricePoint(clamp(safe * 1.15, price, ceiling), price, ceiling),
  };
}

/* ---------------- formatting ---------------- */
const inr = (v, d) => {
  const x = round2(v); const digits = d ?? (Number.isInteger(x) ? 0 : 2);
  return `₹${x.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
const money = (v, c, decimals = true) => {
  const whole = c === 'JPY' || c === 'KRW' || !decimals;
  const n = v.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  return { USD: `$${n}`, EUR: `€${n}`, JPY: `¥${n}`, KRW: `₩${n}`, AED: `AED ${n}` }[c];
};
const short = (v, c) => money(v, c, !Number.isInteger(v));
const rateText = (c) => `1 ${c} = ₹${FX[c] < 1 ? FX[c].toFixed(4) : FX[c].toFixed(2)}`;
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

function quoteIdFor(input) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const seed = JSON.stringify(input); let h = 2166136261; let id = '';
  for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  for (let i = 0; i < 24; i += 1) { h ^= i * 2654435761; h = Math.imul(h, 16777619) >>> 0; id += abc[(h >>> 7) % 64]; }
  return `quote_${id}`;
}

/* ---------------- narrative ---------------- */
// Each step: which stage row, what the big ticker shows, the row value, and narration lines.
function buildStory(input, r) {
  const { currency: c, amount, productType, cost, margin } = input;
  const cat = CATEGORY[productType];
  const steps = [
    { stage: 'source', label: 'Your price today', value: amount, fmt: (v) => money(v, c), row: short(amount, c),
      log: [['info', `Starting with your <b>${short(amount, c)}/month</b> ${cat.label}.`]] },
    { stage: 'fx', label: 'Straight conversion', value: r.fxAmount, fmt: (v) => inr(v, 2), row: inr(r.fxAmount, 0),
      log: [['info', `Converted at today's rate (${rateText(c)}) → <b>${inr(r.fxAmount, 0)}</b>`],
            ['warn', 'Too expensive: in India this reads like enterprise software, not a monthly plan.']] },
    { stage: 'ppp', label: 'Adjusted for India', value: r.ppp, fmt: (v) => inr(v, 2), row: inr(r.ppp, 0),
      log: [['info', `Adjusted to what people in India typically pay for software → <b>${inr(r.ppp, 0)}</b>`]] },
    { stage: 'category', label: 'Adjusted for your product', value: r.raw, fmt: (v) => inr(v, 2), row: inr(r.raw, 0),
      log: [['info', `${cat.why} → <b>${inr(r.raw, 0)}</b>`]] },
  ];

  const floorLog = [];
  const lowest = inr(Math.ceil(r.floor), 0);
  if (cost > 0) {
    floorLog.push(['info', `You spend ${short(cost, c)} per customer and want at least ${margin}% profit, so the lowest safe price is <b>${lowest}</b>.`]);
    if (r.error) {
      floorLog.push(['hit', `Your costs are higher than even the straight-conversion price (${inr(r.ceiling, 0)}).`]);
      floorLog.push(['hit', 'LocalPrice won’t offer a price that loses you money, so it stops here and tells you.']);
    } else if (r.floorHit) {
      floorLog.push(['hit', `Profit protected: ${inr(r.raw, 0)} would earn you less than ${margin}%, so the price goes up to ${lowest}.`]);
    } else {
      floorLog.push(['ok', `Safe: ${inr(r.raw, 0)} already gives you more than ${margin}% profit.`]);
    }
  } else {
    floorLog.push(['info', 'No costs entered, so there is no minimum price to protect.']);
  }
  steps.push({ stage: 'floor', label: r.error ? 'No safe price' : 'Protecting your profit', value: r.error ? r.floor : r.safe,
    fmt: (v) => inr(v, 2), row: cost > 0 ? `min ${lowest}` : 'not set', hit: r.error || r.floorHit, log: floorLog });
  if (r.error) return { steps, error: true };

  const off = Math.round((1 - r.price / r.fxAmount) * 100);
  steps.push({ stage: 'round', label: 'Final Indian price', value: r.price, fmt: (v) => inr(Math.round(v), 0), row: inr(r.price),
    log: [['ok', `Rounded to a price Indian shoppers are used to seeing → <b>${inr(r.price)}</b>`]] });
  const id = quoteIdFor(input);
  steps.push({ stage: 'lock', label: 'Locked for checkout', value: r.price, fmt: (v) => inr(Math.round(v), 0), row: '✓ locked',
    log: [['ok', `Price locked: the buyer pays exactly ${inr(r.price)}, and nobody can change it on the way to checkout.`],
          ['ok', `Result: <b>${off}% cheaper than straight conversion</b>${cost > 0 ? `, with ${((1 - r.costInr / r.price) * 100).toFixed(1)}% profit kept` : ''}.`]] });
  return { steps, error: false, id };
}

/* ---------------- simulator ---------------- */
function initJourney() {
  const root = document.getElementById('simulator');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const form = $('[data-controls]');
  const el = {
    headline: $('[data-headline]'), status: $('[data-status]'), tickerLabel: $('[data-ticker-label]'), ticker: $('[data-ticker]'),
    progress: $('[data-progress]'), log: $('[data-log]'), raw: $('[data-raw]'), local: $('[data-local]'), margin: $('[data-margin]'),
    json: $('[data-json]'), costLabel: $('[data-cost-label]'), turn: $('[data-turn]'),
    rows: Object.fromEntries([...root.querySelectorAll('[data-stage]')].map((li) => [li.dataset.stage, li])),
  };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const f = form.elements;
  let run = 0; let shown = 0;

  const readInput = () => ({ amount: Number(f.amount.value), currency: f.currency.value, productType: f.productType.value,
    cost: Number(f.cost.value), margin: Number(f.margin.value) });

  const wait = (ms, id) => new Promise((resolve, reject) => setTimeout(() => (id === run ? resolve() : reject(new Error('cancelled'))), document.hidden ? 0 : ms));
  const countTo = (to, fmt, ms, id) => new Promise((resolve) => {
    const from = shown; const t0 = performance.now();
    if (ms <= 0 || document.hidden) { shown = to; el.ticker.textContent = fmt(to); return resolve(); }
    let finished = false;
    const finish = () => { if (finished) return; finished = true; if (id === run) { shown = to; el.ticker.textContent = fmt(to); } resolve(); };
    setTimeout(finish, ms + 80); // rAF can be paused (background tab, throttled device)
    const frame = (t) => {
      if (finished) return;
      if (id !== run) return finish();
      const p = Math.min(1, (t - t0) / ms); const e = 1 - (1 - p) ** 3;
      shown = from + (to - from) * e; el.ticker.textContent = fmt(shown);
      if (p < 1) requestAnimationFrame(frame); else finish();
    };
    requestAnimationFrame(frame);
  });
  const say = ([type, html]) => {
    const p = document.createElement('p'); p.className = type;
    p.innerHTML = `<i>${{ info: '›', warn: '!', hit: '⚑', ok: '✓' }[type]}</i><span>${html}</span>`;
    el.log.append(p); el.log.scrollTop = el.log.scrollHeight;
  };
  const setStatus = (playing, text) => {
    el.status.classList.toggle('is-done', !playing);
    el.status.innerHTML = `<i></i>${text}`;
  };

  const renderOutcome = (input, r, story) => {
    if (!el.json) el.json = document.createElement('code');
    el.raw.textContent = inr(r.fxAmount, 0);
    if (story.error) {
      el.local.textContent = 'No quote'; el.margin.textContent = 'Protected';
      el.json.innerHTML = jsonHtml({ error: { code: 'PRICING_CONSTRAINT_ERROR',
        message: `Seller constraints cannot be satisfied: effective floor ${r.floor.toFixed(2)} INR exceeds effective ceiling ${r.ceiling.toFixed(2)} INR` } });
      return;
    }
    el.local.textContent = inr(r.price);
    el.margin.textContent = input.cost > 0 ? `${((1 - r.costInr / r.price) * 100).toFixed(1)}%` : 'Not set';
    el.json.innerHTML = jsonHtml({
      quoteId: story.id, status: 'ACTIVE', mode: 'TEST', pricingMode: 'localized',
      sourceAmount: input.amount.toFixed(4), sourceCurrency: input.currency,
      localizedAmount: r.price.toFixed(2), localizedCurrency: 'INR', productType: input.productType,
      fx: { rate: r.rate.toFixed(10), convertedAmount: r.fxAmount.toFixed(2) },
      adjustments: { affordabilityFactor: CONFIG.affordabilityFactor.toFixed(6), categoryFactor: r.categoryFactor.toFixed(6), rawRecommendedAmount: r.raw.toFixed(2) },
      constraints: {
        effectiveFloor: r.floor.toFixed(2), effectiveCeiling: r.ceiling.toFixed(2),
        effectiveFloorConstraint: r.floor > 0 ? 'minimum_gross_margin' : null,
        appliedConstraints: [
          ...(r.floor > 0 ? [{ type: 'minimum_gross_margin', amount: r.floor.toFixed(2) }] : []),
          { type: 'direct_fx_ceiling', amount: r.ceiling.toFixed(2) }],
        constraintsSatisfied: true,
      },
      recommendation: { amount: r.price.toFixed(2), currency: 'INR', range: { min: r.rangeMin.toFixed(2), max: r.rangeMax.toFixed(2) } },
      rounding: { strategy: 'nearest_local_price_point' },
    });
  };

  // speed: 'tour' (first visit), 'quick' (after an edit), 'instant' (reduced motion)
  async function play(speed) {
    const id = ++run;
    const input = readInput();
    const cat = CATEGORY[input.productType];
    el.headline.textContent = `A ${short(input.amount || 0, input.currency)}/month ${cat.label}, step by step`;
    el.costLabel.textContent = short(input.cost, input.currency);
    Object.values(el.rows).forEach((li) => { li.className = ''; li.querySelector('[data-v]').textContent = ''; });
    el.log.replaceChildren(); el.progress.style.width = '0%';

    if (!(input.amount > 0)) {
      el.ticker.textContent = '—'; el.tickerLabel.textContent = 'Enter a price';
      say(['warn', 'Enter a price above zero to see it travel.']); setStatus(false, 'Your turn');
      return;
    }
    const r = calculate(input);
    const story = buildStory(input, r);
    const t = { tour: { step: 350, count: 550, line: 470 }, quick: { step: 120, count: 220, line: 90 }, instant: { step: 0, count: 0, line: 0 } }[speed];
    setStatus(speed !== 'instant', speed === 'tour' ? 'Playing' : 'Re-pricing');
    form.classList.toggle('is-locked', speed === 'tour');
    shown = 0;

    try {
      for (const [i, s] of story.steps.entries()) {
        const li = el.rows[s.stage];
        li.classList.add('is-active');
        el.tickerLabel.textContent = s.label;
        await countTo(s.value, s.fmt, t.count, id);
        if (id !== run) return;
        li.querySelector('[data-v]').textContent = s.row;
        for (const line of s.log) { say(line); if (t.line) await wait(t.line, id); }
        li.classList.remove('is-active'); li.classList.add(s.hit ? 'is-hit' : 'is-done');
        el.progress.style.width = `${((i + 1) / 7) * 100}%`;
        if (t.step) await wait(t.step, id);
      }
      if (story.error) { el.ticker.textContent = 'No quote'; el.tickerLabel.textContent = 'Below your cost — refused'; }
      renderOutcome(input, r, story);
      setStatus(false, 'Your turn');
      form.classList.remove('is-locked');
      if (speed === 'tour') { form.classList.add('is-ready'); el.turn.textContent = 'Your turn — change anything and watch it re-price.'; }
    } catch { /* superseded by a newer run */ }
  }

  const syncCostRange = (reset) => {
    const c = f.currency.value; const step = COST_STEP[c];
    const price = Math.max(Number(f.amount.value) || 0, 0);
    f.cost.step = String(step);
    f.cost.max = String(Math.max(step, Math.ceil(price / step) * step));
    if (reset) f.cost.value = String(Math.round((price * 0.285) / step) * step);
  };

  let debounce;
  const onEdit = (event) => {
    if (event.target === f.currency) { f.amount.value = String(DEFAULT_PRICE[f.currency.value]); syncCostRange(true); }
    if (event.target === f.amount) syncCostRange(false);
    el.costLabel.textContent = short(Number(f.cost.value), f.currency.value);
    clearTimeout(debounce);
    debounce = setTimeout(() => play(reduce ? 'instant' : 'quick'), event.target === f.cost ? 120 : 260);
  };
  form.addEventListener('input', onEdit);
  form.addEventListener('submit', (e) => e.preventDefault());
  $('[data-replay]').addEventListener('click', () => play(reduce ? 'instant' : 'tour'));

  syncCostRange(false);
  if (reduce) { play('instant'); return; }
  // Start the tour once the simulator is on screen (it is, on most first loads).
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(() => play('tour'), 500); }
  }, { threshold: 0.25 });
  io.observe(root);
}

function jsonHtml(obj) {
  return esc(JSON.stringify(obj, null, 2))
    .replace(/&quot;([^&]+)&quot;:/g, '<span class="k">"$1"</span>:')
    .replace(/: &quot;(.*?)&quot;/g, ': <span class="s">"$1"</span>')
    .replace(/: (-?\d+(?:\.\d+)?|true|false|null)/g, ': <span class="n">$1</span>');
}

/* ---------------- tabs + copy ---------------- */
function initTabs(list) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const select = (tab, focus) => {
    tabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on; });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });
}
function initCopy() {
  document.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', async () => {
    const panel = [...btn.closest('[data-code-tabs]').querySelectorAll('[role="tabpanel"]')].find((p) => !p.hidden);
    try { await navigator.clipboard.writeText(panel.innerText.trim()); btn.textContent = 'Copied'; } catch { btn.textContent = 'Press Ctrl+C'; }
    setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
  }));
}

initJourney();
document.querySelectorAll('[role="tablist"]').forEach(initTabs);
initCopy();
