/* Page interactions: nav highlight, lazy videos, motivation toggle, completion stepper, comparison slider,
   result tables, application clips, BibTeX copy. The 3D viewer lives in viewer.js. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  function pressGroup(group, btn, attr = 'aria-pressed') {
    $$('button', group).forEach(b => b.setAttribute(attr, b === btn ? 'true' : 'false'));
  }

  // ------------------------------------------------------------------ "coming soon" buttons
  $$('.btn.soon').forEach(a => a.addEventListener('click', e => e.preventDefault()));

  // ------------------------------------------------------------------ nav: highlight the section in view
  const links = new Map($$('.nav .links a').map(a => [a.getAttribute('href').slice(1), a]));
  const navObs = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      links.forEach(a => a.classList.remove('active'));
      const a = links.get(en.target.id);
      if (a) {
        a.classList.add('active');
        a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  $$('main section').forEach(s => navObs.observe(s));

  // ------------------------------------------------------------------ lazy, visibility-aware looping videos
  const vidObs = new IntersectionObserver(entries => {
    entries.forEach(en => {
      const v = en.target;
      if (en.isIntersecting) {
        if (v.dataset.src && !v.getAttribute('src')) { v.src = v.dataset.src; }
        if (v.loop && v.muted) v.play().catch(() => {});
      } else if (v.loop && v.muted) {
        v.pause();
      }
    });
  }, { rootMargin: '200px 0px' });
  $$('video[data-src], .teaser video').forEach(v => vidObs.observe(v));

  // ------------------------------------------------------------------ motivation
  const MOT = {
    '2d': 'Rendered 2D masks look almost the same with and without identity completion.',
    '3d': 'But in 3D, 33% of the Gaussians have no label (gray) without completion.',
    'zoom': 'Close-up of the unlabeled Gaussians: completion assigns them to the pitcher (yellow) and the bowl (green).'
  };
  const motModes = $('#mot-modes');
  motModes.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const m = btn.dataset.mode;
    pressGroup(motModes, btn);
    $$('#motivation .shot img').forEach(img => img.classList.toggle('on', img.dataset.mode === m));
    $$('#motivation .badge').forEach(b => b.classList.toggle('on', m !== '2d'));
    $('#mot-caption').textContent = MOT[m];
    $('#mot-legend').hidden = m === '2d';
  });

  // Supplementary Table S4
  const S4 = [['figurines', 66.4, 0.83, 0.84], ['ramen', 34.5, 0.78, 0.76], ['teatime', 58.2, 0.82, 0.84],
              ['garden', 42.9, 0.81, 0.81], ['bonsai', 35.1, 0.89, 0.90], ['room', 61.1, 0.88, 0.87],
              ['counter', 33.1, 0.79, 0.78], ['kitchen', 30.8, 0.90, 0.92]];
  $('#s4-body').innerHTML = S4.map(([s, pp, wo, w], i) => {
    const d = wo - w;
    const ds = (d < -0.001 ? '−' : '+') + Math.abs(d).toFixed(2);
    return `<tr${i === 3 ? ' class="sep"' : ''}><td>${s}</td>` +
      `<td class="bar-cell"><div class="bar"><span style="width:${(pp * 2.4).toFixed(0)}px"></span><em>+${pp.toFixed(1)} pp</em></div></td>` +
      `<td>${wo.toFixed(2)}</td><td>${w.toFixed(2)}</td><td>${ds}</td></tr>`;
  }).join('');

  // ------------------------------------------------------------------ method figure spotlight
  // Hovering (or focusing / tapping) step N keeps its part of Fig. 3 sharp and blurs the rest.
  const figCard = $('#fig-card'), figFocus = $('#fig-card .fig-focus');
  const REGIONS = [[0, 0, 935, 480], [0, 492, 948, 949], [925, 0, 1965, 949], [1985, 0, 2776, 949]];  // figure units, 2776 x 949
  const stageCards = $$('#method .stage');
  function spot(i) {
    stageCards.forEach((c, k) => c.classList.toggle('on', k === i));
    if (i < 0) { figCard.classList.remove('spot'); return; }
    const [x0, y0, x1, y1] = REGIONS[i], W = 2776, H = 949, pad = 0.3;
    const pc = v => Math.max(0, v).toFixed(2) + '%';
    figFocus.style.clipPath = `inset(${pc((y0 / H) * 100 - pad)} ${pc(100 - (x1 / W) * 100 - pad)} ` +
      `${pc(100 - (y1 / H) * 100 - pad)} ${pc((x0 / W) * 100 - pad)} round 10px)`;
    figCard.classList.add('spot');
  }
  stageCards.forEach((c, i) => {
    c.tabIndex = 0;
    c.addEventListener('mouseenter', () => spot(i));
    c.addEventListener('mouseleave', () => spot(-1));
    c.addEventListener('focus', () => spot(i));
    c.addEventListener('blur', () => spot(-1));
  });

  // ------------------------------------------------------------------ completion stepper (synced with the video)
  const compVideo = $('#comp-video');
  const steps = $$('#comp-steps li');
  const stepT = steps.map(li => parseFloat(li.dataset.t));
  function setStep(i) { steps.forEach((li, k) => li.classList.toggle('on', k === i)); }
  setStep(0);
  compVideo.addEventListener('timeupdate', () => {
    const t = compVideo.currentTime;
    let i = 0;
    stepT.forEach((s, k) => { if (t >= s) i = k; });
    setStep(i);
  });
  steps.forEach((li, k) => li.addEventListener('click', () => {
    if (!compVideo.getAttribute('src')) compVideo.src = compVideo.dataset.src;
    compVideo.currentTime = stepT[k] + 0.05;
    compVideo.play().catch(() => {});
    setStep(k);
  }));

  // ------------------------------------------------------------------ comparison slider
  const CMP = [
    ['ramen_frame_00089', 'LERF · ramen',
      'A transparent glass stays one instance in Ours. Gaussian Grouping splits it, SAGA adds a false region on the table, and SemanticFoam mislabels its base.'],
    ['teatime_frame_00113', 'LERF · teatime',
      'Ours keeps the plush sheep whole. SAGA splits off its legs, SemanticFoam loses parts of it, and Gaussian Grouping scatters noise over the background.'],
    ['bonsai_DSCF5813', 'Mip-NeRF360 · bonsai',
      'Trunk and canopy form one instance in Ours, while Gaussian Grouping and SemanticFoam split the trunk off.'],
    ['ramen_frame_00001', 'LERF · ramen',
      'The metal cup’s inner and outer surfaces share one identity in Ours; Gaussian Grouping and SemanticFoam split it in two.'],
    ['kitchen_DSCF0800', 'Mip-NeRF360 · kitchen',
      'The placemat stays one coherent instance in Ours. Gaussian Grouping scatters noisy labels over it and SemanticFoam splits off a large region.'],
    ['counter_DSCF5881_pcd', 'Mip-NeRF360 · counter', 'Per-Gaussian labels drawn as points. ' +
      'Gaussian Grouping leaves unlabeled (black) Gaussians inside the candle and the oranges, and SAGA splits the oranges into two identities.'],
    ['kitchen_DSCF0784_pcd', 'Mip-NeRF360 · kitchen', 'Per-Gaussian labels drawn as points. ' +
      'Gaussian Grouping’s labels are noisy throughout, and SAGA assigns large wrong regions to the mat and the bag.']
  ];
  const NAMES = { gg: 'Gaussian Grouping', saga: 'SAGA', sf: 'SemanticFoam' };
  const cmp = $('#cmp'), cmpScenes = $('#cmp-scenes'), cmpMethods = $('#cmp-methods');
  let cmpScene = 0, cmpMethod = 'gg';
  cmpScenes.innerHTML = CMP.map(([id, label], i) => {
    const pts = id.endsWith('_pcd');
    return `<button type="button" class="scene-btn" data-i="${i}" aria-pressed="${i === 0}">` +
      `<img src="static/img/compare/${id}/thumb.webp" alt="" loading="lazy"><span>${label}` +
      `<small>${pts ? 'per-Gaussian points' : 'rendered masks'}</small></span></button>`;
  }).join('');
  function showCmp() {
    const [id, label, text] = CMP[cmpScene];
    const dir = `static/img/compare/${id}`;
    $('#cmp-ours').src = `${dir}/ours.webp`;
    $('#cmp-base').src = `${dir}/${cmpMethod}.webp`;
    $('#cmp-base').alt = NAMES[cmpMethod];
    $('#cmp-input').src = `${dir}/input.webp`;
    $('#cmp-tag').textContent = NAMES[cmpMethod];
    $('#cmp-scene').textContent = label;
    $('#cmp-text').textContent = text;
  }
  cmpScenes.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    cmpScene = +b.dataset.i;
    pressGroup(cmpScenes, b);
    showCmp();
  });
  cmpMethods.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    cmpMethod = b.dataset.m;
    pressGroup(cmpMethods, b);
    showCmp();
  });
  $('input[type=range]', cmp).addEventListener('input', e => cmp.style.setProperty('--x', e.target.value + '%'));
  showCmp();
  CMP.forEach(([id]) => ['ours', 'gg', 'saga', 'sf'].forEach(m => { /* warm the cache after load */
    window.addEventListener('load', () => { const i = new Image(); i.src = `static/img/compare/${id}/${m}.webp`; }, { once: true });
  }));

  // ------------------------------------------------------------------ BibTeX copy
  $('#bib-copy').addEventListener('click', async () => {
    const btn = $('#bib-copy'), text = $('#bib-text').textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      const r = document.createRange(); r.selectNodeContents($('#bib-text'));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); s.removeAllRanges();
    }
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
  });
})();
