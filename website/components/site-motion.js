const REVEAL_GROUPS = [
  ['.logos', ':scope > *'],
  ['.steps', ':scope > article'],
  ['.developer-grid', ':scope > article'],
  ['.plans', ':scope > article'],
];

export const initSiteMotion = () => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduceMotion.matches || !('IntersectionObserver' in window)) return null;

  document.body.classList.add('motion-ready');
  const targets = [
    ...document.querySelectorAll('.section-heading, .trust > div, .trust > .code, .currencies, .cta > *'),
  ];

  REVEAL_GROUPS.forEach(([groupSelector, itemSelector]) => {
    document.querySelectorAll(groupSelector).forEach((group) => {
      group.querySelectorAll(itemSelector).forEach((item, index) => {
        item.style.transitionDelay = `${Math.min(index, 5) * 50}ms`;
        targets.push(item);
      });
    });
  });

  targets.forEach((target) => target.dataset.reveal = '');
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.dataset.visible = '';
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });

  targets.forEach((target) => observer.observe(target));
  return observer;
};
