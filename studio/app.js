// studio/app.js — AI Studio for Etsy Manager Pro.
// Routes (hash): #create (default) · #library · #mockups · #video · #kit · #edit

import { h, icon, toast, modal, popover } from './ui.js';
import { api, accessKey, onNeedKey, etsyAuth, library, prepareImage, cropTo, stampLabel, download, slug, blobToDataUrl, ApiError } from './lib.js';
import { SIZES, QUICK_ACTIONS, MOCKUP_STYLES, EDIT_PRESETS, KIT_VIBES, KIT_ASSETS, VIDEO_TRANSITIONS } from './presets.js';
import { createSlideshow, VIDEO_ASPECTS } from './video.js';

const $root = document.getElementById('app');
const pref = {
  get(k, d) { try { const v = localStorage.getItem(`studio_pref_${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`studio_pref_${k}`, JSON.stringify(v)); } catch { /* ignore */ } },
};

// ------------------------------------------------------------------ shared state
const S = {
  shopName: pref.get('shopName', ''),
  aiLabel: pref.get('aiLabel', false),
  create: { prompt: '', attachments: [], size: 'auto', count: 1, enhance: pref.get('enhance', false), action: null, results: [] },
  mockups: { photo: null, styleTab: 'pick', style: 'lifestyle', custom: '', extra: '', size: '4:3', count: 2, results: [] },
  edit: { photo: null, preset: 'whitebg', detail: '', size: 'auto', results: [] },
  kit: { name: pref.get('shopName', ''), tagline: '', sells: '', vibe: 'minimal', colors: '', ref: null, banner: null, icon: null, assets: {}, busy: false },
  video: { listing: null, photos: [], aspect: '1:1', perSlide: 2.5, transition: 'fade', title: '', bg: '#f4efe8', exporting: 0, output: null },
  libFilter: 'all',
};

const route = () => (location.hash.replace('#', '') || 'create').split('?')[0];
window.addEventListener('hashchange', () => { slideshow?.stop(); render(); window.scrollTo(0, 0); });

// ------------------------------------------------------------------ access key modal
onNeedKey(() => modal('Enter your studio access key', (close) => {
  const input = h('input', { type: 'password', class: 'field', placeholder: 'STUDIO_ACCESS_KEY', autocomplete: 'off' });
  const save = () => { const v = input.value.trim(); if (!v) return; accessKey.set(v); close(v); };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && save());
  return h('frag', {},
    h('p', { class: 'muted' }, 'This is the STUDIO_ACCESS_KEY value you set in Vercel. It stops strangers from using your image credits. It is saved in this browser only.'),
    input,
    h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onclick: save }, 'Save key')));
}));

// ------------------------------------------------------------------ generation core
async function runGenerate(payload, target, meta) {
  const n = Math.max(1, Math.min(4, payload.count || 1));
  const slots = Array.from({ length: n }, () => ({ status: 'loading' }));
  target.unshift(...slots);
  render();
  await Promise.all(slots.map(async (slot) => {
    try {
      const r = await api.generate({ ...payload, count: undefined });
      let image = r.image;
      if (S.aiLabel) image = await stampLabel(image);
      const item = await library.add({ image, tool: meta.tool, prompt: meta.prompt || payload.prompt, size: payload.aspectRatio || 'auto' });
      Object.assign(slot, { status: 'done', image, id: item.id, enhanced: r.enhancedPrompt, prompt: meta.prompt || payload.prompt });
    } catch (e) {
      Object.assign(slot, { status: 'error', error: e.message });
      if (e instanceof ApiError && e.status === 503) toast(e.message, 'error');
    }
    render();
  }));
}

// ------------------------------------------------------------------ photo pickers
async function pickFromDevice({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*', multiple, style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.remove();
      if (!files.length) return resolve([]);
      try { resolve(await Promise.all(files.map((f) => prepareImage(f)))); } catch (e) { toast(e.message, 'error'); resolve([]); }
    });
    document.body.append(input);
    input.click();
  });
}

async function pickListing() {
  if (!etsyAuth.connected()) {
    const go = await modal('Connect your Etsy shop', (close) => h('frag', {},
      h('p', { class: 'muted' }, 'Connect once to pull photos from your listings and upload finished mockups and videos straight back to them.'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: () => close(false) }, 'Not now'),
        h('button', { class: 'btn primary', onclick: () => close(true) }, icon('etsy'), 'Connect Etsy'))));
    if (go) etsyAuth.connect().catch((e) => toast(e.message, 'error'));
    return null;
  }
  return modal('Choose a listing', (close) => {
    const list = h('div', { class: 'listing-list' }, h('div', { class: 'muted pad' }, 'Loading your listings…'));
    const search = h('input', { class: 'field', type: 'search', placeholder: 'Search your shop' });
    let all = [];
    const draw = () => {
      const q = search.value.toLowerCase();
      const rows = all.filter((l) => l.title.toLowerCase().includes(q));
      list.replaceChildren(...(rows.length ? rows.map((l) => h('button', { class: 'listing-row', onclick: () => close(l) },
        l.images[0] ? h('img', { src: l.images[0].url_570, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }),
        h('span', {}, l.title),
        h('small', { class: 'muted' }, `${l.images.length} photo${l.images.length === 1 ? '' : 's'}`))) : [h('div', { class: 'muted pad' }, 'No listings match.')]));
    };
    search.addEventListener('input', draw);
    api.listings().then((d) => { all = d.listings; draw(); }).catch((e) => list.replaceChildren(h('div', { class: 'error pad' }, e.message)));
    return h('frag', {}, search, list);
  }, { wide: true });
}

async function pickFromListing({ multiple = false } = {}) {
  const listing = await pickListing();
  if (!listing) return { listing: null, images: [] };
  if (!listing.images.length) { toast('That listing has no photos.', 'error'); return { listing, images: [] }; }
  const chosen = await modal(`Photos · ${listing.title.slice(0, 40)}`, (close) => {
    const sel = new Set(multiple ? listing.images.map((_, i) => i) : [0]);
    const grid = h('div', { class: 'pick-grid' });
    const draw = () => grid.replaceChildren(...listing.images.map((im, i) => h('button', {
      class: `pick${sel.has(i) ? ' on' : ''}`, 'aria-pressed': String(sel.has(i)),
      onclick: () => { if (multiple) { sel.has(i) ? sel.delete(i) : sel.add(i); } else { sel.clear(); sel.add(i); } draw(); },
    }, h('img', { src: im.url_570, alt: `Photo ${i + 1}` }), sel.has(i) ? h('span', { class: 'tick' }, icon('check', 14)) : null)));
    draw();
    return h('frag', {}, grid, h('div', { class: 'modal-actions' },
      h('button', { class: 'btn primary', onclick: () => close([...sel].sort((a, b) => a - b)) }, multiple ? 'Use selected photos' : 'Use this photo')));
  }, { wide: true });
  if (!chosen?.length) return { listing, images: [] };
  const t = toastLoading('Loading photos…');
  try {
    const images = await Promise.all(chosen.map(async (i) => prepareImage(await api.etsyImage(listing.images[i].url_full || listing.images[i].url_570))));
    return { listing, images };
  } catch (e) { toast(e.message, 'error'); return { listing, images: [] }; } finally { t(); }
}

async function pickFromLibrary({ multiple = false } = {}) {
  const items = await library.all();
  if (!items.length) { toast('Your library is empty — generate something first.'); return []; }
  return (await modal('From your library', (close) => {
    const sel = new Set();
    const grid = h('div', { class: 'pick-grid' });
    const draw = () => grid.replaceChildren(...items.map((it) => h('button', {
      class: `pick${sel.has(it.id) ? ' on' : ''}`,
      onclick: () => { if (!multiple) return close([it.image]); sel.has(it.id) ? sel.delete(it.id) : sel.add(it.id); draw(); },
    }, h('img', { src: it.image, alt: it.prompt || 'Library image' }), sel.has(it.id) ? h('span', { class: 'tick' }, icon('check', 14)) : null)));
    draw();
    return h('frag', {}, grid, multiple ? h('div', { class: 'modal-actions' },
      h('button', { class: 'btn primary', onclick: () => close(items.filter((i) => sel.has(i.id)).map((i) => i.image)) }, 'Add selected')) : null);
  }, { wide: true })) || [];
}

function sourceMenu(anchor, { multiple = false, onImages }) {
  popover(anchor, (close) => h('div', { class: 'menu' },
    menuItem('upload', 'Upload from device', async () => { close(); const imgs = await pickFromDevice({ multiple }); if (imgs.length) onImages(imgs); }),
    menuItem('etsy', 'From an Etsy listing', async () => { close(); const r = await pickFromListing({ multiple }); if (r.images.length) onImages(r.images, r.listing); }),
    menuItem('folder', 'From your library', async () => { close(); const imgs = await pickFromLibrary({ multiple }); if (imgs.length) onImages(imgs); })));
}

function menuItem(ic, label, onclick, right) {
  return h('button', { class: 'menu-item', role: 'menuitem', onclick }, icon(ic, 16), h('span', {}, label), right ? h('span', { class: 'menu-right' }, right) : null);
}

function toastLoading(msg) {
  const el = h('div', { class: 'toast toast-info sticky' }, h('span', { class: 'spin' }), msg);
  let wrap = document.getElementById('toasts');
  if (!wrap) { wrap = h('div', { id: 'toasts' }); document.body.append(wrap); }
  wrap.append(el);
  return () => el.remove();
}

// ------------------------------------------------------------------ send to Etsy
async function sendToEtsy(dataUrl, { kind = 'image', name = '', listing = null } = {}) {
  const target = listing || await pickListing();
  if (!target) return;
  const opts = kind === 'image' ? await modal('Add to listing', (close) => {
    const alt = h('input', { class: 'field', placeholder: 'Alt text (helps SEO + accessibility)', value: target.title.slice(0, 120) });
    const rank = h('select', { class: 'field' }, ...Array.from({ length: 10 }, (_, i) => h('option', { value: i + 1 }, i === 0 ? '1 — main thumbnail' : String(i + 1))));
    rank.value = String(Math.min(10, target.images.length + 1));
    return h('frag', {},
      h('p', { class: 'muted' }, `Adds this photo to “${target.title.slice(0, 60)}”. Etsy allows 10 photos per listing.`),
      h('label', { class: 'lbl' }, 'Alt text'), alt,
      h('label', { class: 'lbl' }, 'Position'), rank,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onclick: () => close({ altText: alt.value, rank: Number(rank.value) }) }, icon('upload'), 'Upload to Etsy')));
  }) : {};
  if (!opts) return;
  const done = toastLoading('Uploading to Etsy…');
  try {
    await api.pushMedia({ listingId: target.listing_id, kind, file: dataUrl, name, ...opts });
    toast(kind === 'video' ? 'Video added to your listing.' : 'Photo added to your listing.', 'success');
  } catch (e) { toast(e.message, 'error'); } finally { done(); }
}

// ------------------------------------------------------------------ shared bits
function header() {
  const r = route();
  const isHome = r === 'create' || r === 'library';
  const titles = { mockups: 'Listing mockups', video: 'Listing video', kit: 'Shop Kit', edit: 'Edit photo' };
  const connected = etsyAuth.connected();
  return h('header', { class: 'top' },
    h('div', { class: 'top-left' },
      isHome
        ? h('a', { class: 'brand', href: '/' , title: 'Back to dashboard' }, h('span', { class: 'brand-mark' }, 'E'), h('span', {}, 'AI Studio'))
        : h('a', { class: 'icon-btn', href: '#create', 'aria-label': 'Back' }, icon('back')),
      !isHome ? h('h1', { class: 'tool-title' }, titles[r] || '') : null),
    h('div', { class: 'top-right' },
      h('button', {
        class: `pill${connected ? ' ok' : ''}`,
        onclick: () => connected
          ? modal('Etsy connection', (close) => h('frag', {}, h('p', {}, 'Your Etsy shop is connected.'),
            h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: () => { etsyAuth.disconnect(); close(); render(); toast('Disconnected from Etsy'); } }, 'Disconnect'))))
          : etsyAuth.connect().catch((e) => toast(e.message, 'error')),
      }, h('span', { class: 'dot' }), connected ? 'Etsy connected' : 'Connect Etsy'),
      h('button', { class: 'icon-btn', 'aria-label': 'Studio settings', title: 'Settings', onclick: settingsModal }, icon('sliders')),
      h('a', { class: 'icon-btn', href: '/', 'aria-label': 'Dashboard', title: 'Dashboard' }, icon('dash'))));
}

function tabs() {
  const r = route();
  return h('nav', { class: 'tabs', 'aria-label': 'Studio sections' },
    h('a', { class: `tab${r === 'create' ? ' on' : ''}`, href: '#create' }, icon('plus', 16), 'Create'),
    h('a', { class: `tab${r === 'library' ? ' on' : ''}`, href: '#library' }, icon('folder', 16), 'Library'));
}

function settingsModal() {
  modal('Studio settings', (close) => {
    const shop = h('input', { class: 'field', value: S.shopName, placeholder: 'e.g. CraftedPixels' });
    const label = h('input', { type: 'checkbox', checked: S.aiLabel });
    return h('frag', {},
      h('label', { class: 'lbl' }, 'Shop name (used by Shop logo + Shop Kit)'), shop,
      h('label', { class: 'check' }, label, 'Stamp an “AI-generated” tag on new images'),
      h('div', { class: 'modal-actions spread' },
        h('button', { class: 'btn ghost', onclick: () => { accessKey.clear(); toast('Access key cleared'); } }, icon('key', 16), 'Reset access key'),
        h('button', { class: 'btn primary', onclick: () => {
          S.shopName = shop.value.trim(); pref.set('shopName', S.shopName);
          if (!S.kit.name) S.kit.name = S.shopName;
          S.aiLabel = label.checked; pref.set('aiLabel', S.aiLabel);
          close(); render();
        } }, 'Save')));
  });
}

function sizeLabel(id) { const s = SIZES.find((x) => x.id === id); return s ? s.label : 'Auto'; }

function optionsButton(st, { counts = true, sizes = SIZES } = {}) {
  const btn = h('button', { class: 'chip-btn', type: 'button', 'aria-haspopup': 'menu' }, icon('sliders', 16), 'Options');
  btn.addEventListener('click', () => popover(btn, (close) => {
    const wrap = h('div', { class: 'menu' });
    const drawMain = () => wrap.replaceChildren(
      menuItem('image', 'Size', drawSizes, h('span', {}, sizeLabel(st.size), icon('right', 14))),
      counts ? menuItem('grid', 'Variations', drawCounts, h('span', {}, String(st.count), icon('right', 14))) : null,
      menuItem('check', 'AI label', () => { S.aiLabel = !S.aiLabel; pref.set('aiLabel', S.aiLabel); drawMain(); }, S.aiLabel ? 'On' : 'Off'));
    const drawSizes = () => wrap.replaceChildren(
      h('button', { class: 'menu-item back', onclick: drawMain }, icon('left', 14), 'Size'),
      ...sizes.map((s) => h('button', { class: `menu-item${st.size === s.id ? ' on' : ''}`, onclick: () => { st.size = s.id; close(); render(); } },
        h('span', { class: 'ratio', style: ratioBox(s.ratio) }), h('span', {}, s.label), h('span', { class: 'menu-right' }, s.ratio || '', st.size === s.id ? icon('check', 14) : null))));
    const drawCounts = () => wrap.replaceChildren(
      h('button', { class: 'menu-item back', onclick: drawMain }, icon('left', 14), 'Variations'),
      ...[1, 2, 3, 4].map((n) => h('button', { class: `menu-item${st.count === n ? ' on' : ''}`, onclick: () => { st.count = n; close(); render(); } },
        h('span', {}, `${n} image${n > 1 ? 's' : ''}`), st.count === n ? h('span', { class: 'menu-right' }, icon('check', 14)) : null)));
    drawMain();
    return wrap;
  }));
  return btn;
}

function ratioBox(ratio) {
  if (!ratio) return { width: '12px', height: '12px', borderStyle: 'dashed' };
  const [w, hh] = ratio.split(':').map(Number);
  const s = 14 / Math.max(w, hh);
  return { width: `${Math.max(3, w * s)}px`, height: `${Math.max(3, hh * s)}px` };
}

function results(list, { tool }) {
  if (!list.length) return null;
  return h('section', { class: 'results', 'aria-label': 'Results' },
    ...list.map((r, idx) => {
      if (r.status === 'loading') return h('div', { class: 'result loading' }, h('div', { class: 'shimmer' }), h('span', { class: 'muted small' }, 'Generating…'));
      if (r.status === 'error') return h('div', { class: 'result err' }, h('p', {}, r.error), h('button', { class: 'btn small', onclick: () => { list.splice(idx, 1); render(); } }, 'Dismiss'));
      return h('figure', { class: 'result' },
        h('button', { class: 'result-img', onclick: () => lightbox(r.image, r.prompt, tool), 'aria-label': 'Open image' }, h('img', { src: r.image, alt: r.prompt || 'Generated image' })),
        r.enhanced ? h('figcaption', { class: 'muted small', title: r.enhanced }, `Enhanced: ${r.enhanced.slice(0, 90)}…`) : null,
        h('div', { class: 'result-actions' },
          h('button', { class: 'icon-btn', title: 'Download', 'aria-label': 'Download', onclick: () => download(r.image, `${slug(r.prompt)}.${r.image.startsWith('data:image/png') ? 'png' : 'jpg'}`) }, icon('download', 16)),
          h('button', { class: 'icon-btn', title: 'Use as input', 'aria-label': 'Use as input', onclick: () => useAsInput(r.image) }, icon('wand', 16)),
          h('button', { class: 'btn small etsy', onclick: () => sendToEtsy(r.image) }, icon('upload', 14), 'To listing')));
    }));
}

function useAsInput(image) {
  popover(document.activeElement || document.body, (close) => h('div', { class: 'menu' },
    menuItem('image', 'Make a mockup with it', () => { close(); S.mockups.photo = image; location.hash = 'mockups'; }),
    menuItem('wand', 'Edit it', () => { close(); S.edit.photo = image; location.hash = 'edit'; }),
    menuItem('film', 'Add to a listing video', () => { close(); S.video.photos.push(image); location.hash = 'video'; }),
    menuItem('plus', 'Attach to prompt', () => { close(); S.create.attachments.push(image); location.hash = 'create'; render(); })));
}

function lightbox(image, prompt, tool) {
  modal(tool ? `${tool[0].toUpperCase()}${tool.slice(1)}` : 'Image', () => h('frag', {},
    h('img', { class: 'lightbox-img', src: image, alt: prompt || '' }),
    prompt ? h('p', { class: 'muted small prompt-text' }, prompt) : null,
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: () => download(image, `${slug(prompt)}.jpg`) }, icon('download', 16), 'Download'),
      h('button', { class: 'btn primary', onclick: () => sendToEtsy(image) }, icon('upload', 16), 'Add to Etsy listing'))), { wide: true });
}

function photoDrop(current, { onSet, label = 'Product photo', help = 'From a listing, an upload or your library' }) {
  const zone = h('div', { class: `drop${current ? ' has' : ''}`, tabindex: '0', role: 'button', 'aria-label': current ? 'Change photo' : 'Add a photo' });
  const open = () => sourceMenu(zone, { onImages: (imgs) => onSet(imgs[0]) });
  zone.addEventListener('click', open);
  zone.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open()));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault(); zone.classList.remove('over');
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (f) onSet(await prepareImage(f));
  });
  if (current) {
    zone.append(h('img', { src: current, alt: 'Selected photo' }),
      h('button', { class: 'icon-btn remove', 'aria-label': 'Remove photo', onclick: (e) => { e.stopPropagation(); onSet(null); } }, icon('x', 16)));
  } else {
    zone.append(h('span', { class: 'drop-ic' }, icon('image', 22)), h('strong', {}, 'Add a photo'), h('span', { class: 'muted small' }, help));
  }
  return h('div', { class: 'block' }, h('h3', { class: 'block-title' }, label), zone);
}

// ================================================================== VIEWS
function viewCreate() {
  const st = S.create;
  const ta = h('textarea', { class: 'composer-input', rows: 2, placeholder: st.attachments.length ? 'What should we do with this photo?' : 'Describe an image for your shop…', 'aria-label': 'Prompt' });
  ta.value = st.prompt;
  ta.addEventListener('input', () => { st.prompt = ta.value; autosize(); if (!ta.value.trim()) st.action = null; sendBtn.disabled = !canSend(); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (canSend()) submit(); } });
  const autosize = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(220, ta.scrollHeight)}px`; };
  requestAnimationFrame(autosize);

  const canSend = () => st.prompt.trim().length > 0 || (st.action?.mode === 'upscale' && st.attachments.length > 0);
  const submit = () => {
    const action = st.action;
    if (action?.needsPhoto && !st.attachments.length) { toast('Attach a product photo first (the + button).', 'error'); return; }
    const mode = action?.mode || (st.attachments.length ? 'mockup' : 'create');
    const size = SIZES.find((s) => s.id === st.size)?.ratio || null;
    runGenerate({ mode, prompt: st.prompt, images: st.attachments, aspectRatio: size || 'auto', imageSize: action?.imageSize || '1K', enhance: st.enhance, count: st.count },
      st.results, { tool: action?.id || 'create', prompt: st.prompt });
  };

  const plus = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Add a photo', title: 'Add a photo' }, icon('plus'));
  plus.addEventListener('click', () => sourceMenu(plus, { multiple: true, onImages: (imgs) => { st.attachments.push(...imgs); st.attachments = st.attachments.slice(0, 6); render(); } }));
  const bolt = h('button', {
    class: `icon-btn${st.enhance ? ' active' : ''}`, type: 'button', 'aria-pressed': String(st.enhance),
    title: st.enhance ? 'Prompt enhancer on' : 'Prompt enhancer off', 'aria-label': 'Toggle prompt enhancer',
    onclick: () => { st.enhance = !st.enhance; pref.set('enhance', st.enhance); toast(st.enhance ? 'Prompt enhancer on — short prompts get expanded by Claude.' : 'Prompt enhancer off'); render(); },
  }, icon('bolt'));
  const sendBtn = h('button', { class: 'send', type: 'button', 'aria-label': 'Generate', disabled: !canSend(), onclick: submit }, icon('send'));

  const composer = h('div', { class: 'composer' },
    st.attachments.length ? h('div', { class: 'attach-row' }, ...st.attachments.map((a, i) => h('div', { class: 'attach' },
      h('img', { src: a, alt: `Attachment ${i + 1}` }),
      h('button', { class: 'attach-x', 'aria-label': 'Remove', onclick: () => { st.attachments.splice(i, 1); render(); } }, icon('x', 12))))) : null,
    ta,
    h('div', { class: 'composer-bar' }, plus, bolt,
      st.action ? h('span', { class: 'mode-tag' }, st.action.label, h('button', { 'aria-label': 'Clear quick action', onclick: () => { st.action = null; render(); } }, icon('x', 12))) : null,
      h('span', { class: 'grow' }), optionsButton(st), sendBtn));

  const chips = h('div', { class: 'chips' }, ...QUICK_ACTIONS.map((q) => h('button', {
    class: `chip${st.action?.id === q.id ? ' on' : ''}`,
    onclick: () => {
      st.action = q; st.size = q.size || st.size;
      st.prompt = q.prompt.replace('{shop}', S.shopName || 'My Shop');
      if (q.id === 'logo' && !S.shopName) toast('Tip: set your shop name in Settings so logos spell it right.');
      render();
      requestAnimationFrame(() => { const t = document.querySelector('.composer-input'); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); });
    },
  }, icon(q.icon, 15), q.label)));

  const tools = [
    { id: 'mockups', label: 'Listing mockup', sub: 'Your product in styled scenes', art: 'art-mockup' },
    { id: 'video', label: 'Listing video', sub: 'Slideshow video from your photos', art: 'art-video' },
    { id: 'kit', label: 'Shop Kit', sub: 'Banner, icon & logo in Etsy sizes', art: 'art-kit' },
    { id: 'edit', label: 'Edit photo', sub: 'White background, cleanup, relight', art: 'art-edit' },
  ];

  return h('main', { class: 'wrap' },
    h('div', { class: 'hero' }, h('h2', {}, 'Make listing visuals that sell'), h('p', { class: 'muted' }, 'Mockups, videos and branding for your whole Etsy shop.')),
    composer, chips,
    results(st.results, { tool: 'create' }),
    h('div', { class: 'tool-grid' }, ...tools.map((t) => h('a', { class: `tool-card ${t.art}`, href: `#${t.id}` },
      h('div', { class: 'art', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      h('div', { class: 'tool-meta' }, h('strong', {}, t.label), h('span', {}, t.sub))))));
}

function viewMockups() {
  const st = S.mockups;
  const styleGrid = h('div', { class: 'style-grid' }, ...MOCKUP_STYLES.map((s) => h('button', {
    class: `style${st.style === s.id ? ' on' : ''}`, 'aria-pressed': String(st.style === s.id),
    onclick: () => { st.style = s.id; render(); },
  }, h('span', { class: 'swatch', style: { background: `linear-gradient(135deg, ${s.swatch[0]}, ${s.swatch[1]})` } }, st.style === s.id ? h('span', { class: 'tick' }, icon('check', 14)) : null), h('span', { class: 'style-label' }, s.label))));
  const custom = h('textarea', { class: 'field', rows: 3, placeholder: 'e.g. On a marble bathroom shelf next to a eucalyptus sprig, morning light' });
  custom.value = st.custom; custom.addEventListener('input', () => { st.custom = custom.value; });
  const extra = h('input', { class: 'field', placeholder: 'Optional: anything else (props to include, colors, mood)' });
  extra.value = st.extra; extra.addEventListener('input', () => { st.extra = extra.value; });

  const generate = () => {
    if (!st.photo) return toast('Add a product photo first.', 'error');
    const base = st.styleTab === 'pick' ? MOCKUP_STYLES.find((s) => s.id === st.style).prompt : st.custom.trim();
    if (!base) return toast('Describe your scene first.', 'error');
    const prompt = [base, st.extra.trim()].filter(Boolean).join(' ');
    runGenerate({ mode: 'mockup', prompt, images: [st.photo], aspectRatio: SIZES.find((s) => s.id === st.size)?.ratio || 'auto', count: st.count, enhance: S.create.enhance },
      st.results, { tool: 'mockup', prompt: st.styleTab === 'pick' ? MOCKUP_STYLES.find((s) => s.id === st.style).label : prompt });
  };

  return h('main', { class: 'wrap tool' },
    h('div', { class: 'tool-cols' },
      h('div', { class: 'tool-form' },
        photoDrop(st.photo, { onSet: (v) => { st.photo = v; render(); } }),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Scene'),
          h('div', { class: 'seg', role: 'tablist' },
            h('button', { class: st.styleTab === 'pick' ? 'on' : '', role: 'tab', onclick: () => { st.styleTab = 'pick'; render(); } }, 'Pick a style'),
            h('button', { class: st.styleTab === 'own' ? 'on' : '', role: 'tab', onclick: () => { st.styleTab = 'own'; render(); } }, 'Describe your own')),
          st.styleTab === 'pick' ? styleGrid : custom),
        h('div', { class: 'block' }, extra),
        h('div', { class: 'gen-bar' },
          h('button', { class: 'btn primary big', disabled: !st.photo, onclick: generate }, icon('sparkle', 16), `Generate ${st.count > 1 ? `${st.count} mockups` : 'mockup'}`),
          optionsButton(st)),
        !st.photo ? h('p', { class: 'muted small center' }, 'Choose a product photo first.') : null),
      h('div', { class: 'tool-out' },
        st.results.length ? results(st.results, { tool: 'mockup' }) : emptyOut('Your mockups show up here', 'Choose a product photo to start.'))));
}

function viewEdit() {
  const st = S.edit;
  const preset = EDIT_PRESETS.find((p) => p.id === st.preset);
  const needsDetail = preset.prompt.endsWith(': ');
  const detail = h('input', { class: 'field', placeholder: needsDetail ? 'Describe it (required)' : 'Optional extra instructions' });
  detail.value = st.detail; detail.addEventListener('input', () => { st.detail = detail.value; });
  const go = () => {
    if (!st.photo) return toast('Add a photo first.', 'error');
    if (needsDetail && !st.detail.trim()) return toast('Describe what you want first.', 'error');
    const prompt = `${preset.prompt}${st.detail.trim()}`.trim();
    runGenerate({ mode: 'edit', prompt, images: [st.photo], aspectRatio: SIZES.find((s) => s.id === st.size)?.ratio || 'auto', count: 1 }, st.results, { tool: 'edit', prompt });
  };
  return h('main', { class: 'wrap tool' },
    h('div', { class: 'tool-cols' },
      h('div', { class: 'tool-form' },
        photoDrop(st.photo, { onSet: (v) => { st.photo = v; render(); }, label: 'Photo' }),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'What to change'),
          h('div', { class: 'chips left' }, ...EDIT_PRESETS.map((p) => h('button', { class: `chip${st.preset === p.id ? ' on' : ''}`, onclick: () => { st.preset = p.id; render(); } }, p.label))),
          detail),
        h('div', { class: 'gen-bar' }, h('button', { class: 'btn primary big', disabled: !st.photo, onclick: go }, icon('wand', 16), 'Apply edit'), optionsButton(st, { counts: false }))),
      h('div', { class: 'tool-out' },
        st.photo && st.results.length ? h('div', { class: 'before' }, h('span', { class: 'muted small' }, 'Before'), h('img', { src: st.photo, alt: 'Original' })) : null,
        st.results.length ? results(st.results, { tool: 'edit' }) : emptyOut('Edited photos show up here', 'Add a photo and pick an edit.'))));
}

function viewKit() {
  const st = S.kit;
  const f = (key, ph, tag = 'input') => { const el = h(tag, { class: 'field', placeholder: ph, rows: 2 }); el.value = st[key]; el.addEventListener('input', () => { st[key] = el.value; }); return el; };
  const vibe = KIT_VIBES.find((v) => v.id === st.vibe);

  const brief = () => [
    `Shop name: "${st.name.trim()}".`,
    st.tagline.trim() ? `Tagline: "${st.tagline.trim()}".` : '',
    st.sells.trim() ? `The shop sells: ${st.sells.trim()}.` : '',
    `Style: ${vibe.words}.`,
    st.colors.trim() ? `Brand colors: ${st.colors.trim()}.` : '',
    st.ref ? 'Match the look and colors of the attached reference image.' : '',
  ].filter(Boolean).join(' ');

  async function gen(which) {
    if (!st.name.trim()) return toast('Add your shop name first.', 'error');
    S.shopName ||= st.name.trim(); pref.set('shopName', S.shopName);
    st.busy = true; if (which !== 'icon') st.banner = 'loading'; if (which !== 'banner') st.icon = 'loading'; render();
    const images = st.ref ? [st.ref] : [];
    const jobs = [];
    if (which !== 'icon') jobs.push(api.generate({ mode: 'banner', prompt: `${brief()} Show the shop name large and centered${st.tagline ? ' with the tagline smaller beneath it' : ''}.`, images, aspectRatio: '4:1', imageSize: '2K' })
      .then((r) => { st.banner = r.image; }).catch((e) => { st.banner = null; toast(`Banner: ${e.message}`, 'error'); }));
    if (which !== 'banner') jobs.push(api.generate({ mode: 'icon', prompt: `${brief()} A logo mark with the shop name, or its initials if the name is long.`, images, aspectRatio: '1:1', imageSize: '1K' })
      .then((r) => { st.icon = r.image; }).catch((e) => { st.icon = null; toast(`Icon: ${e.message}`, 'error'); }));
    await Promise.all(jobs);
    st.assets = {};
    for (const a of KIT_ASSETS) {
      const src = a.source === 'banner' ? st.banner : st.icon;
      if (src && src !== 'loading') st.assets[a.id] = await cropTo(src, a.w, a.h, a.source === 'icon' ? 'image/png' : 'image/jpeg');
    }
    for (const id of ['banner', 'icon']) if (st[id] && st[id] !== 'loading') await library.add({ image: st[id], tool: 'kit', prompt: `${st.name} — ${id}` });
    st.busy = false; render();
  }

  async function zipAll() {
    if (!window.JSZip) return toast('Zip library did not load — download files one by one.', 'error');
    const zip = new window.JSZip();
    for (const a of KIT_ASSETS) {
      const d = st.assets[a.id]; if (!d) continue;
      zip.file(`${slug(st.name)}-${a.id}-${a.w}x${a.h}.${d.startsWith('data:image/png') ? 'png' : 'jpg'}`, d.split(',')[1], { base64: true });
    }
    download(await zip.generateAsync({ type: 'blob' }), `${slug(st.name)}-shop-kit.zip`);
  }

  const has = Object.keys(st.assets).length > 0;
  const loadingAny = st.banner === 'loading' || st.icon === 'loading';
  return h('main', { class: 'wrap tool' },
    h('div', { class: 'tool-cols' },
      h('div', { class: 'tool-form' },
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Shop name'), f('name', 'e.g. CraftedPixels')),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Tagline ', h('span', { class: 'muted small' }, 'optional')), f('tagline', 'e.g. Pet portraits made with love')),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'What you sell'), f('sells', 'e.g. custom pet portraits, mugs and ornaments')),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Vibe'),
          h('div', { class: 'chips left' }, ...KIT_VIBES.map((v) => h('button', { class: `chip${st.vibe === v.id ? ' on' : ''}`, onclick: () => { st.vibe = v.id; render(); } }, v.label)))),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Brand colors ', h('span', { class: 'muted small' }, 'optional')), f('colors', 'e.g. sage green, cream, terracotta')),
        photoDrop(st.ref, { onSet: (v) => { st.ref = v; render(); }, label: 'Reference (optional)', help: 'An existing logo or product photo to match' }),
        h('div', { class: 'gen-bar' }, h('button', { class: 'btn primary big', disabled: st.busy, onclick: () => gen('all') }, icon('palette', 16), st.busy ? 'Designing…' : (has ? 'Regenerate kit' : 'Generate Shop Kit')))),
      h('div', { class: 'tool-out' },
        !has && !loadingAny ? emptyOut('Your Shop Kit shows up here', 'Banner, mini banner, receipt banner, shop icon and logo — cropped to Etsy’s exact sizes.') : null,
        loadingAny ? h('div', { class: 'result loading wide' }, h('div', { class: 'shimmer' }), h('span', { class: 'muted small' }, 'Designing your kit…')) : null,
        has ? h('div', { class: 'kit' },
          h('div', { class: 'kit-head' }, h('strong', {}, 'Etsy-ready files'), h('button', { class: 'btn small', onclick: zipAll }, icon('download', 14), 'Download all (.zip)')),
          ...KIT_ASSETS.filter((a) => st.assets[a.id]).map((a) => h('div', { class: `kit-item kit-${a.id}` },
            h('img', { src: st.assets[a.id], alt: a.label }),
            h('div', { class: 'kit-meta' },
              h('span', {}, h('strong', {}, a.label), h('span', { class: 'muted small' }, ` ${a.w}×${a.h}`)),
              h('span', { class: 'kit-actions' },
                h('button', { class: 'icon-btn', title: 'Regenerate', 'aria-label': `Regenerate ${a.label}`, disabled: st.busy, onclick: () => gen(a.source) }, icon('sparkle', 16)),
                h('button', { class: 'icon-btn', title: 'Download', 'aria-label': `Download ${a.label}`, onclick: () => download(st.assets[a.id], `${slug(st.name)}-${a.id}-${a.w}x${a.h}.${a.source === 'icon' ? 'png' : 'jpg'}`) }, icon('download', 16))))))) : null,
        has ? h('p', { class: 'muted small' }, 'Upload these in Etsy → Shop Manager → your shop → Edit shop. The banner keeps text in the center so mobile crops look right.') : null)));
}

// One canvas + renderer for the whole session so re-renders never swap the
// canvas out from under an in-progress recording.
let slideshow = null;
let videoCanvas = null;
let videoReady = Promise.resolve();
const imgCache = new Map();
function loadCached(src) {
  if (!imgCache.has(src)) imgCache.set(src, new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return imgCache.get(src);
}
function viewVideo() {
  const st = S.video;
  if (!videoCanvas) { videoCanvas = h('canvas', { class: 'video-canvas', 'aria-label': 'Video preview' }); slideshow = createSlideshow(videoCanvas); }
  const canvas = videoCanvas;
  const apply = () => {
    videoReady = Promise.all(st.photos.map(loadCached)).then((imgs) => {
      if (st.exporting) return; // never change size/images mid-recording
      slideshow.setOptions({ images: imgs.filter(Boolean), perSlide: st.perSlide, transition: st.transition, title: st.title, bg: st.bg, aspect: st.aspect });
      slideshow.play();
    });
    return videoReady;
  };
  apply();

  const dur = (st.photos.length || 0) * st.perSlide;
  const durOk = dur >= 5 && dur <= 15;
  const addBtn = h('button', { class: 'btn' }, icon('plus', 16), 'Add photos');
  addBtn.addEventListener('click', () => sourceMenu(addBtn, { multiple: true, onImages: (imgs, listing) => { st.photos.push(...imgs); if (listing) st.listing = listing; render(); } }));

  const title = h('input', { class: 'field', placeholder: 'Optional title on the first slide', maxlength: 40 });
  title.value = st.title; title.addEventListener('input', () => { st.title = title.value; apply(); });

  async function exportIt() {
    if (!st.photos.length) return toast('Add photos first.', 'error');
    await apply();
    st.exporting = 0.001; st.output = null; render();
    try {
      const out = await slideshow.exportVideo((p) => { st.exporting = p; const bar = document.querySelector('.progress i'); if (bar) bar.style.width = `${Math.round(p * 100)}%`; });
      st.output = { ...out, url: URL.createObjectURL(out.blob) };
      if (out.ext !== 'mp4') toast('Your browser saved WebM. Etsy prefers MP4 — Chrome 130+ or Edge export MP4.', 'info');
    } catch (e) { toast(e.message, 'error'); }
    st.exporting = 0; render();
  }

  const strip = h('div', { class: 'strip' }, ...st.photos.map((p, i) => h('div', { class: 'strip-item' },
    h('img', { src: p, alt: `Slide ${i + 1}` }), h('span', { class: 'strip-n' }, String(i + 1)),
    h('div', { class: 'strip-actions' },
      h('button', { 'aria-label': 'Move left', disabled: i === 0, onclick: () => { [st.photos[i - 1], st.photos[i]] = [st.photos[i], st.photos[i - 1]]; render(); } }, icon('left', 14)),
      h('button', { 'aria-label': 'Remove', onclick: () => { st.photos.splice(i, 1); render(); } }, icon('x', 14)),
      h('button', { 'aria-label': 'Move right', disabled: i === st.photos.length - 1, onclick: () => { [st.photos[i + 1], st.photos[i]] = [st.photos[i], st.photos[i + 1]]; render(); } }, icon('right', 14))))));

  const seg = (key, opts) => h('div', { class: 'seg' }, ...opts.map((o) => h('button', { class: st[key] === o.id ? 'on' : '', onclick: () => { st[key] = o.id; render(); } }, o.label)));

  return h('main', { class: 'wrap tool' },
    h('div', { class: 'tool-cols' },
      h('div', { class: 'tool-form' },
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Listing'),
          h('button', { class: 'listing-pick', onclick: async () => {
            const r = await pickFromListing({ multiple: true });
            if (r.listing) st.listing = r.listing;
            if (r.images.length) st.photos = r.images;
            render();
          } },
            st.listing?.images?.[0] ? h('img', { src: st.listing.images[0].url_570, alt: '' }) : h('span', { class: 'drop-ic' }, icon('etsy', 20)),
            h('span', {}, h('strong', {}, st.listing ? st.listing.title.slice(0, 60) : 'Choose a listing'), h('span', { class: 'muted small' }, st.listing ? 'Tap to change' : 'Search your shop and pick one')))),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, `Slides (${st.photos.length})`), st.photos.length ? strip : null, addBtn),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Shape'), seg('aspect', Object.keys(VIDEO_ASPECTS).map((k) => ({ id: k, label: k })))),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Transition'), seg('transition', VIDEO_TRANSITIONS)),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, `Seconds per photo: ${st.perSlide}s`),
          h('input', { type: 'range', min: 1.5, max: 4, step: 0.5, value: st.perSlide, 'aria-label': 'Seconds per photo', oninput: (e) => { st.perSlide = Number(e.target.value); e.target.previousSibling.textContent = `Seconds per photo: ${st.perSlide}s`; apply(); }, onchange: () => render() })),
        h('div', { class: 'block' }, h('h3', { class: 'block-title' }, 'Title'), title),
        h('div', { class: 'block row' }, h('h3', { class: 'block-title' }, 'Background'),
          h('input', { type: 'color', value: st.bg, 'aria-label': 'Background color', oninput: (e) => { st.bg = e.target.value; apply(); } })),
        h('div', { class: 'gen-bar' }, h('button', { class: 'btn primary big', disabled: !st.photos.length || !!st.exporting, onclick: exportIt }, icon('film', 16), st.exporting ? 'Recording…' : 'Create video')),
        st.photos.length ? h('p', { class: `small center ${durOk ? 'muted' : 'warn'}` }, `Length ${dur.toFixed(1)}s · Etsy accepts 5–15 seconds${durOk ? '' : ' — adjust photos or seconds per photo'}`) : h('p', { class: 'muted small center' }, 'Pick a listing or add photos first.')),
      h('div', { class: 'tool-out' },
        h('div', { class: `video-frame ar-${st.aspect.replace(':', 'x')}` }, canvas),
        st.exporting ? h('div', { class: 'progress', role: 'progressbar' }, h('i', { style: { width: `${Math.round(st.exporting * 100)}%` } })) : null,
        st.exporting ? h('p', { class: 'muted small center' }, 'Recording in real time — keep this tab open and visible.') : null,
        st.output ? h('div', { class: 'video-out' },
          h('video', { src: st.output.url, controls: true, playsinline: true, class: 'video-result' }),
          h('div', { class: 'result-actions' },
            h('button', { class: 'btn', onclick: () => download(st.output.blob, `${slug(st.listing?.title || 'listing-video')}.${st.output.ext}`) }, icon('download', 16), `Download .${st.output.ext}`),
            h('button', { class: 'btn primary etsy', onclick: async () => sendToEtsy(await blobToDataUrl(st.output.blob), { kind: 'video', name: `${slug(st.listing?.title || 'listing-video')}.${st.output.ext}`, listing: st.listing }) }, icon('upload', 16), st.listing ? 'Add to this listing' : 'Add to a listing'))) : null,
        !st.output && !st.exporting ? h('p', { class: 'muted small center' }, 'Every change shows right away in the preview.') : null)));
}

async function viewLibrary() {
  const items = await library.all();
  const tools = ['all', ...new Set(items.map((i) => i.tool))];
  const shown = S.libFilter === 'all' ? items : items.filter((i) => i.tool === S.libFilter);
  return h('main', { class: 'wrap' },
    items.length ? h('div', { class: 'chips left' }, ...tools.map((t) => h('button', { class: `chip${S.libFilter === t ? ' on' : ''}`, onclick: () => { S.libFilter = t; render(); } }, t === 'all' ? `All (${items.length})` : t))) : null,
    shown.length ? h('div', { class: 'lib-grid' }, ...shown.map((it) => h('figure', { class: 'lib-item' },
      h('button', { class: 'result-img', onclick: () => lightbox(it.image, it.prompt, it.tool), 'aria-label': 'Open' }, h('img', { src: it.image, alt: it.prompt || '', loading: 'lazy' })),
      h('figcaption', {},
        h('span', { class: 'muted small' }, `${it.tool} · ${new Date(it.createdAt).toLocaleDateString()}`),
        h('span', { class: 'kit-actions' },
          h('button', { class: 'icon-btn', title: 'Use', 'aria-label': 'Use as input', onclick: () => useAsInput(it.image) }, icon('wand', 16)),
          h('button', { class: 'icon-btn', title: 'Download', 'aria-label': 'Download', onclick: () => download(it.image, `${slug(it.prompt)}.jpg`) }, icon('download', 16)),
          h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete', onclick: async () => { await library.remove(it.id); render(); } }, icon('trash', 16))))))) :
      emptyOut('Nothing here yet', 'Everything you generate is saved here, in this browser.'));
}

function emptyOut(title, sub) {
  return h('div', { class: 'empty' }, h('span', { class: 'empty-ic' }, icon('image', 26)), h('strong', {}, title), h('span', { class: 'muted small' }, sub));
}

// ------------------------------------------------------------------ render
let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const r = route();
  const views = { create: viewCreate, library: viewLibrary, mockups: viewMockups, video: viewVideo, kit: viewKit, edit: viewEdit };
  if (r !== 'video') slideshow?.stop();
  const view = await (views[r] || viewCreate)();
  if (seq !== renderSeq) return;
  const scroll = window.scrollY;
  $root.replaceChildren(...[header(), (r === 'create' || r === 'library') ? tabs() : null, view].filter(Boolean));
  window.scrollTo(0, scroll);
}

(async function boot() {
  try {
    if (await etsyAuth.handleCallback()) toast('Etsy shop connected.', 'success');
  } catch (e) { toast(e.message, 'error'); }
  render();
})();
