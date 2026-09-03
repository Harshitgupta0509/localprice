const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (start, end, progress) => start + (end - start) * progress;
const smoothstep = (value) => {
  const progress = clamp(value);
  return progress * progress * (3 - 2 * progress);
};

const DESKTOP_LAYOUT = [
  { x: -236, y: -146, z: 18, rotation: -12 },
  { x: 8, y: -194, z: 44, rotation: 7 },
  { x: 226, y: -100, z: 12, rotation: 14 },
  { x: -188, y: 112, z: 34, rotation: 9 },
  { x: 174, y: 130, z: 52, rotation: -10 },
];

const MOBILE_LAYOUT = [
  { x: -112, y: -92, z: 8, rotation: -10 },
  { x: 0, y: -126, z: 18, rotation: 6 },
  { x: 108, y: -84, z: 5, rotation: 11 },
  { x: -76, y: 48, z: 14, rotation: 8 },
  { x: 76, y: 56, z: 22, rotation: -8 },
];

const STACK_X = [-16, -8, 0, 8, 16];
const STATUS = {
  global: 'Five global currencies',
  pricing: 'Applying India pricing logic',
  inr: 'One verified INR quote',
};

export class CurrencyConvergence {
  constructor(root, options = {}) {
    this.root = root;
    this.options = { responsiveness: 10, ...options };
    this.coins = [...root.querySelectorAll('[data-currency-coin]')];
    this.trails = [...root.querySelectorAll('[data-currency-trail]')];
    this.inr = root.querySelector('[data-inr-coin]');
    this.ambient = root.querySelector('.conversion-hero__ambient');
    this.status = root.querySelector('[data-conversion-status]');
    this.progressBar = root.querySelector('[data-conversion-progress]');
    this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.current = this.calculateProgress();
    this.target = this.current;
    this.phase = '';
    this.frame = null;
    this.lastTime = performance.now();

    this.onScroll = this.onScroll.bind(this);
    this.onResize = this.onResize.bind(this);
    this.onMotionChange = this.onMotionChange.bind(this);
    this.tick = this.tick.bind(this);

    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(root);
    window.addEventListener('scroll', this.onScroll, { passive: true });
    this.reduceMotion.addEventListener('change', this.onMotionChange);
    this.render(this.reduceMotion.matches ? 1 : this.current, true);
  }

  get layout() {
    return window.innerWidth < 720 ? MOBILE_LAYOUT : DESKTOP_LAYOUT;
  }

  calculateProgress() {
    if (this.reduceMotion?.matches) return 1;
    const bounds = this.root.getBoundingClientRect();
    const scrollable = Math.max(1, bounds.height - window.innerHeight);
    return clamp(-bounds.top / scrollable);
  }

  requestFrame() {
    if (this.frame === null) this.frame = requestAnimationFrame(this.tick);
  }

  onScroll() {
    this.target = this.calculateProgress();
    this.requestFrame();
  }

  onResize() {
    this.target = this.calculateProgress();
    if (this.reduceMotion.matches) this.current = 1;
    this.render(this.current, true);
    this.requestFrame();
  }

  onMotionChange() {
    this.target = this.reduceMotion.matches ? 1 : this.calculateProgress();
    this.current = this.target;
    this.render(this.current, true);
  }

  tick(now) {
    this.frame = null;
    const delta = Math.min(0.032, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const blend = 1 - Math.exp(-this.options.responsiveness * delta);
    this.current = lerp(this.current, this.target, blend);

    if (Math.abs(this.target - this.current) < 0.0002) this.current = this.target;
    this.render(this.current);
    if (this.current !== this.target) this.requestFrame();
  }

  setPhase(progress, force = false) {
    const next = progress < 0.31 ? 'global' : progress < 0.72 ? 'pricing' : 'inr';
    if (!force && next === this.phase) return;
    this.phase = next;
    this.root.dataset.phase = next;
    if (!this.status) return;
    this.status.textContent = STATUS[next];
    if (!force && !this.reduceMotion.matches && this.status.animate) {
      this.status.getAnimations().forEach((animation) => animation.cancel());
      this.status.animate([
        { opacity: 0.45, transform: 'translateY(3px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    }
  }

  render(progress, force = false) {
    const travel = smoothstep((progress - 0.04) / 0.68);
    const stack = smoothstep((progress - 0.48) / 0.24);
    const dissolve = smoothstep((progress - 0.70) / 0.17);
    const reveal = smoothstep((progress - 0.64) / 0.25);
    const layout = this.layout;

    this.setPhase(progress, force);

    this.coins.forEach((coin, index) => {
      const start = layout[index];
      const direction = index % 2 === 0 ? 1 : -1;
      const curve = Math.sin(travel * Math.PI) * direction * (window.innerWidth < 720 ? 11 : 22);
      const stackX = lerp(STACK_X[index], 0, dissolve);
      const stackY = lerp((index - 2) * 2.5, 0, dissolve);
      const x = lerp(start.x, stackX, travel) + curve;
      const y = lerp(start.y, stackY, travel) - Math.sin(travel * Math.PI) * (index - 2) * 3;
      const z = lerp(start.z, 92 + index * 3, travel);
      const rotation = start.rotation + direction * travel * (42 + index * 5);
      const scale = lerp(1, 0.78, stack) * lerp(1, 0.96, dissolve);
      const opacity = 1 - dissolve;

      coin.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateZ(${rotation.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      coin.style.opacity = opacity.toFixed(3);

      const trail = this.trails[index];
      if (trail) {
        const distance = Math.hypot(x, y);
        const angle = Math.atan2(y, x) * 180 / Math.PI;
        const trailVisibility = Math.sin(clamp(progress / 0.78) * Math.PI) * (1 - dissolve) * 0.48;
        trail.style.transform = `rotate(${angle.toFixed(2)}deg) scaleX(${(distance / 300).toFixed(4)})`;
        trail.style.opacity = Math.max(0, trailVisibility).toFixed(3);
      }
    });

    if (this.inr) {
      const scale = lerp(0.92, 1, reveal);
      const rotation = lerp(-7, 0, reveal);
      this.inr.style.transform = `translate3d(0, 0, 116px) rotateZ(${rotation.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      this.inr.style.opacity = reveal.toFixed(3);
    }
    if (this.ambient) {
      this.ambient.style.transform = `translate3d(0, ${lerp(0, -18, progress).toFixed(2)}px, 0) scale(${lerp(1.02, 1.06, progress).toFixed(3)})`;
    }
    if (this.progressBar) this.progressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
  }

  destroy() {
    window.removeEventListener('scroll', this.onScroll);
    this.reduceMotion.removeEventListener('change', this.onMotionChange);
    this.resizeObserver.disconnect();
    if (this.frame !== null) cancelAnimationFrame(this.frame);
  }
}

export const initCurrencyConvergence = (selector = '[data-currency-convergence]', options) =>
  [...document.querySelectorAll(selector)].map((root) => new CurrencyConvergence(root, options));
