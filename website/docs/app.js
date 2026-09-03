const qs = (selector, scope = document) => scope.querySelector(selector);
const qsa = (selector, scope = document) => [...scope.querySelectorAll(selector)];

const sections = qsa('.doc-section[id]');
const sideLinks = qsa('.sidebar a[href^="#"]');
const toc = qs('.toc nav');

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
