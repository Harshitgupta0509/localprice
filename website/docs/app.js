const qs = (selector, scope = document) => scope.querySelector(selector);
const qsa = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const sections = qsa('.doc-section[id]');
const sideLinks = qsa('.sidebar a[href^="#"]');
const toc = qs('.toc nav');

const navIcons = {
  overview: '<circle cx="12" cy="12" r="8"/><path d="m15.5 8.5-2.1 4.9-4.9 2.1 2.1-4.9z"/>',
  quickstart: '<path d="M14.5 5.5c2.5-2.5 4.8-2.3 4.8-2.3s.2 2.3-2.3 4.8l-4.2 4.2-3-3z"/><path d="m9.8 9.2-3.6.7-2 2 4 1.2M12.8 12.2l-.7 3.6-2 2-1.2-4M5 19l2-2"/>',
  authentication: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  'create-quote': '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 14h6M12 11v6"/>',
  'display-price': '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M14.5 8.5c-.6-.5-3-.7-3 .7 0 1.8 3.4.7 3.4 2.5 0 1.4-2.5 1.3-3.4.6M13.2 7.5v6"/>',
  'verify-checkout': '<path d="M12 3 4.5 6v5.2c0 4.7 3.2 8.1 7.5 9.8 4.3-1.7 7.5-5.1 7.5-9.8V6z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
  'retrieve-quote': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  'supported-values': '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v5c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 11v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  'seller-constraints': '<path d="M4 6h10M18 6h2M4 12h3M11 12h9M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
  'quote-lifecycle': '<path d="M20 11a8 8 0 0 0-14.5-4L3 10M4 13a8 8 0 0 0 14.5 4l2.5-3"/><path d="M3 5v5h5M21 19v-5h-5"/>',
  errors: '<path d="M12 3 2.8 20h18.4z"/><path d="M12 9v5M12 17.5v.1"/>',
  reliability: '<path d="M3 12h4l2-7 4 14 2-7h6"/>',
  usage: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 13 4-4M6 17h12"/>',
  'production-checklist': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 12 2.5 2.5L16 9M8 7h8M8 18h8"/>',
  'node-sdk': '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  'ai-integration': '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  'api-reference': '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>'
};

sideLinks.forEach((link) => {
  const icon = navIcons[link.hash.slice(1)];
  if (!icon) return;
  link.insertAdjacentHTML('afterbegin', `<svg aria-hidden="true" viewBox="0 0 24 24">${icon}</svg>`);
});

sections.forEach((section) => {
  const heading = qs('h2', section) || qs('h1', section);
  if (!heading || section.id === 'overview') return;
  const link = document.createElement('a');
  link.href = `#${section.id}`;
  link.textContent = heading.textContent;
  toc.append(link);
});

const setActive = (id) => {
  [...sideLinks, ...qsa('.toc a')].forEach((link) => {
    const active = link.hash === `#${id}`;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
};

const observer = new IntersectionObserver((entries) => {
  const visible = entries.filter((entry) => entry.isIntersecting)
    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
  if (visible[0]) setActive(visible[0].target.id);
}, { rootMargin: '-18% 0px -70%', threshold: 0 });
sections.forEach((section) => observer.observe(section));

qsa('[data-tabs]').forEach((tabs) => {
  qsa('[data-tab]', tabs).forEach((button) => button.addEventListener('click', () => {
    qsa('[data-tab]', tabs).forEach((item) => item.classList.toggle('active', item === button));
    qsa('[data-panel]', tabs).forEach((panel) => panel.classList.toggle('active', panel.dataset.panel === button.dataset.tab));
  }));
});

qsa('.copy-button').forEach((button) => button.addEventListener('click', async () => {
  const container = button.closest('.code-block, .install');
  const text = qs('code', container)?.textContent?.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
    button.classList.add('copied');
    window.setTimeout(() => { button.textContent = 'Copy'; button.classList.remove('copied'); }, 1600);
  } catch {
    button.textContent = 'Select text';
  }
}));

const menuButton = qs('.menu-button');
const closeMenu = () => {
  document.body.classList.remove('menu-open');
  menuButton.setAttribute('aria-expanded', 'false');
};
menuButton.addEventListener('click', () => {
  const open = document.body.classList.toggle('menu-open');
  menuButton.setAttribute('aria-expanded', String(open));
});
qs('.sidebar-scrim').addEventListener('click', closeMenu);
sideLinks.forEach((link) => link.addEventListener('click', closeMenu));

const searchable = sections.map((section) => ({
  id: section.id,
  title: (qs('h2', section) || qs('h1', section)).textContent,
  text: section.textContent.replace(/\s+/g, ' ').trim(),
}));
const dialog = qs('.search-dialog');
const dialogInput = qs('input', dialog);
const results = qs('ul', dialog);

const renderResults = (query = '') => {
  const needle = query.trim().toLowerCase();
  const matches = (needle ? searchable.filter((item) => item.text.toLowerCase().includes(needle)) : searchable.slice(0, 7)).slice(0, 8);
  results.innerHTML = matches.map((item, index) => `<li><a href="#${item.id}" ${index === 0 ? 'data-selected="true"' : ''}><span>${item.title}</span><small>${item.text.slice(0, 110)}…</small></a></li>`).join('') || '<li class="empty">No matching documentation found.</li>';
  qsa('a', results).forEach((link) => link.addEventListener('click', () => dialog.close()));
};
const openSearch = () => { renderResults(); dialog.showModal(); window.setTimeout(() => dialogInput.focus(), 0); };
qs('.search-trigger').addEventListener('click', openSearch);
dialogInput.addEventListener('input', () => renderResults(dialogInput.value));
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener('close', () => { dialogInput.value = ''; });
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { event.preventDefault(); openSearch(); }
  if (event.key === 'Enter' && dialog.open) { const selected = qs('a', results); if (selected) { location.hash = selected.hash; dialog.close(); } }
});

const mobileSearch = qs('#mobile-doc-search');
mobileSearch.addEventListener('input', () => {
  const needle = mobileSearch.value.toLowerCase().trim();
  sideLinks.forEach((link) => {
    link.hidden = Boolean(needle) && !link.textContent.toLowerCase().includes(needle);
  });
});

setActive(location.hash.slice(1) || 'overview');
