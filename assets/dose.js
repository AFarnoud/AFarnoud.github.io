// "Find a dose": a population pharmacokinetic simulation of an invented drug.
// One-compartment model with first-order absorption, 200 virtual patients.
(() => {
  const form = document.getElementById('dose-form');
  if (!form) return;
  const $ = (id) => document.getElementById(id);

  const PATIENTS = 200;
  const DAYS = 5;
  const STEP = 0.5; // hours between plotted points
  const LOW = 1; // target range, mg/L
  const HIGH = 5;
  const Y_MAX = 8;
  const TYPICAL = { cl: 5, v: 50, ka: 1 }; // CL/F in L/h, V/F in L, absorption rate in 1/h
  const CV = { cl: 0.35, v: 0.2, ka: 0.4 }; // variability between patients
  const TIMES_A_DAY = { 1: 'once', 2: 'twice', 3: 'three times' };

  // A fixed seed, so every visitor meets the same 200 patients.
  let seed = 11;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const vary = (name) => TYPICAL[name] * Math.exp(normal() * Math.sqrt(Math.log(1 + CV[name] ** 2)));

  const patients = Array.from({ length: PATIENTS }, () => {
    const cl = vary('cl'), v = vary('v'), ka = vary('ka'), ke = cl / v;
    return { ka, ke, scale: ka / (v * (ka - ke)) };
  });

  // Concentration per mg of dose, `s` hours after the latest of `doses` doses given every `tau` hours.
  const perMg = ({ ka, ke, scale }, s, tau, doses) => {
    const sum = (k) => Math.exp(-k * s) * (1 - Math.exp(-k * doses * tau)) / (1 - Math.exp(-k * tau));
    return scale * (sum(ke) - sum(ka));
  };
  const quantile = (sorted, q) => {
    const i = (sorted.length - 1) * q, lo = Math.floor(i);
    return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
  };
  const summary = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return [0.05, 0.5, 0.95].map((q) => quantile(sorted, q));
  };

  // The kinetics are linear, so each schedule is simulated once at 1 mg and then scaled by the dose.
  const cache = {};
  const simulate = (perDay) => {
    if (cache[perDay]) return cache[perDay];
    const tau = 24 / perDay;
    const times = Array.from({ length: (DAYS * 24) / STEP + 1 }, (_, i) => i * STEP);
    const curves = patients.map((p) => times.map((t) => {
      const given = Math.floor(t / tau);
      return perMg(p, t - given * tau, tau, given + 1);
    }));
    const bands = times.map((_, i) => summary(curves.map((c) => c[i])));
    // At steady state the level is lowest right at a dose, and highest where the derivative is zero.
    const steady = patients.map((p) => {
      const { ka, ke } = p;
      const tMax = Math.log((ka * (1 - Math.exp(-ke * tau))) / (ke * (1 - Math.exp(-ka * tau)))) / (ka - ke);
      return { trough: perMg(p, 0, tau, Infinity), peak: perMg(p, tMax, tau, Infinity) };
    });
    return (cache[perDay] = { times, curves, bands, steady });
  };

  const chart = $('dose-chart');
  const readout = $('dose-readout');
  const M = { left: 20, right: 4, top: 34, bottom: 28 };
  let view; // what is on screen, for the readout

  const draw = () => {
    const dose = +form.elements['dose-mg'].value;
    const perDay = +form.elements['per-day'].value;
    const { times, curves, bands, steady } = simulate(perDay);
    const w = chart.clientWidth, h = chart.clientHeight;
    const x = (t) => M.left + (t / (DAYS * 24)) * (w - M.left - M.right);
    const y = (c) => h - M.bottom - (c / Y_MAX) * (h - M.top - M.bottom);
    const line = (points) => 'M' + points.map(([t, c]) => `${x(t).toFixed(1)} ${y(c * dose).toFixed(1)}`).join('L');
    const at = (k) => times.map((t, i) => [t, bands[i][k]]);

    const rule = (c, look) => `<path d="M${M.left} ${y(c)}H${w - M.right}" ${look}/>`;
    const tick = (c, look = '') => `<text x="${M.left - 8}" y="${y(c) + 4}" text-anchor="end" ${look}>${c}</text>`;
    const grid = rule(0, 'stroke="var(--ink)"') + [3, 7].map((c) => rule(c, 'stroke="var(--line)"')).join('')
      + [0, 3, 7].map((c) => tick(c)).join('') + [LOW, HIGH].map((c) => tick(c, 'fill="var(--ink)" font-weight="700"')).join('');
    const days = Array.from({ length: DAYS }, (_, d) =>
      `<text x="${x(d * 24 + 12)}" y="${h - 6}" text-anchor="middle">Day ${d + 1}</text>`).join('');
    const limits = [LOW, HIGH].map((c) => rule(c, 'stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="6 4"')).join('');

    chart.querySelector('svg').innerHTML = `
      <clipPath id="dose-clip"><rect x="${M.left}" y="${M.top}" width="${w - M.left - M.right}" height="${h - M.top - M.bottom}"/></clipPath>
      <g fill="var(--soft)">${grid}${days}<text x="0" y="13">Drug in blood plasma (mg/L)</text></g>
      <g clip-path="url(#dose-clip)" fill="none" stroke-linejoin="round">
        <path d="${line(at(2))}L${line(at(0).reverse()).slice(1)}Z" fill="var(--wash)" fill-opacity=".85"/>
        ${curves.filter((_, i) => i % 8 === 0).map((c) => `<path d="${line(c.map((v, i) => [times[i], v]))}" stroke="var(--navy)" stroke-opacity=".3"/>`).join('')}
        <path d="${line(at(1))}" stroke="var(--ink)" stroke-width="2.5"/>
      </g>
      ${limits}
      <path id="dose-cursor" stroke="var(--ink)" visibility="hidden"/>`;

    const inside = steady.filter((s) => s.trough * dose >= LOW && s.peak * dose <= HIGH).length;
    $('dose-out').textContent = `${dose} mg`;
    $('dose-count').textContent = `${inside} of ${PATIENTS}`;
    $('dose-regimen').textContent = `${dose} mg ${TIMES_A_DAY[perDay]} a day`;
    $('dose-dots').innerHTML = Array.from({ length: PATIENTS }, (_, i) => {
      const cx = 7 + (i % 25) * 14, cy = 7 + Math.floor(i / 25) * 14;
      return `<circle cx="${cx}" cy="${cy}" r="4.5" ${i < inside ? 'fill="var(--navy)"' : 'fill="none"'} stroke="var(--navy)" stroke-width="1.25"/>`;
    }).join('');
    for (const key of ['peak', 'trough']) {
      summary(steady.map((s) => s[key] * dose)).forEach((v, i) => { $(`dose-${key}`).cells[i + 1].textContent = v.toFixed(1); });
    }
    view = { dose, times, bands, x, w, h };
    if (!readout.hidden) read(cursor);
  };

  // Reading values: pointer, touch or arrow keys.
  let cursor = 60;
  const read = (hour) => {
    cursor = Math.min(Math.max(Math.round(hour), 0), DAYS * 24);
    const { dose, times, bands, x, w, h } = view;
    const [low, mid, high] = bands[times.indexOf(cursor)].map((v) => (v * dose).toFixed(1));
    const mark = $('dose-cursor');
    mark.setAttribute('d', `M${x(cursor)} ${M.top}V${h - M.bottom}`);
    mark.setAttribute('visibility', 'visible');
    readout.textContent = `${cursor} hours after the first dose\nMedian ${mid} mg/L\n90% of patients ${low} to ${high} mg/L`;
    readout.hidden = false;
    const left = x(cursor) + 12;
    readout.style.left = `${left + readout.offsetWidth > w ? Math.max(0, x(cursor) - 12 - readout.offsetWidth) : left}px`;
  };
  const clear = () => {
    readout.hidden = true;
    $('dose-cursor').setAttribute('visibility', 'hidden');
  };
  const svg = chart.querySelector('svg');
  const track = (e) => read(((e.clientX - svg.getBoundingClientRect().left - M.left) / (view.w - M.left - M.right)) * DAYS * 24);
  svg.addEventListener('pointermove', track);
  svg.addEventListener('pointerdown', track);
  svg.addEventListener('pointerleave', clear);
  svg.addEventListener('focus', () => { if (svg.matches(':focus-visible')) read(cursor); });
  svg.addEventListener('blur', clear);
  svg.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, PageDown: -24, PageUp: 24 }[e.key];
    if (!move) return;
    e.preventDefault();
    read(cursor + move);
  });

  form.addEventListener('input', draw);
  form.addEventListener('submit', (e) => e.preventDefault());
  new ResizeObserver(draw).observe(chart);
})();
