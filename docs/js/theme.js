/* Переключатель «Новый Год» и аккуратный снегопад */
(() => {
  const STORAGE_KEY = 'nn-routes-new-year';
  let canvas = null;
  let ctx = null;
  let flakes = [];
  let rafId = null;
  let lastTime = 0;
  let resizeHandler = null;

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function apply(enabled, persist = true) {
    document.body.classList.toggle('new-year', enabled);

    document.querySelectorAll('.theme-toggle').forEach(btn => {
      btn.setAttribute('aria-pressed', String(enabled));
      btn.setAttribute('aria-label', enabled ? 'Выключить Новый Год' : 'Включить Новый Год');
      const label = btn.querySelector('.theme-toggle__label');
      if (label) label.textContent = enabled ? 'Выключить Новый Год' : 'Включить Новый Год';
    });

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
      } catch (err) {
        /* localStorage может быть недоступен */
      }
    }

    if (enabled) startSnow();
    else stopSnow();
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initFlakes(width, height);
  }

  function initFlakes(width, height) {
    const count = Math.min(70, Math.max(24, Math.round(width / 28)));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 1.8,
      speed: 0.25 + Math.random() * 0.65,
      drift: 0.25 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.3
    }));
  }

  function startSnow() {
    if (prefersReducedMotion()) return;
    if (rafId) return;

    canvas = document.getElementById('snow-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    if (!ctx) return;

    resizeCanvas();
    resizeHandler = () => resizeCanvas();
    window.addEventListener('resize', resizeHandler);

    lastTime = performance.now();

    const tick = (now) => {
      const dt = Math.min(50, now - lastTime) / 16.67;
      lastTime = now;

      const width = window.innerWidth;
      const height = window.innerHeight;
      ctx.clearRect(0, 0, width, height);

      for (const flake of flakes) {
        flake.y += flake.speed * dt;
        flake.phase += 0.008 * dt;
        flake.x += Math.sin(flake.phase) * flake.drift * dt;

        if (flake.y > height + 6) {
          flake.y = -6;
          flake.x = Math.random() * width;
        }
        if (flake.x < -6) flake.x = width + 6;
        if (flake.x > width + 6) flake.x = -6;

        ctx.beginPath();
        ctx.fillStyle = `rgba(120, 164, 218, ${flake.alpha})`;
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  function stopSnow() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (resizeHandler) {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    flakes = [];
  }

  function init() {
    let enabled = false;
    try {
      enabled = localStorage.getItem(STORAGE_KEY) === '1';
    } catch (err) {
      enabled = false;
    }

    document.querySelectorAll('.theme-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        apply(!document.body.classList.contains('new-year'));
      });
    });

    apply(enabled, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
