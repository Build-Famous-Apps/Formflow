/* BoardFlow - a Trello-style Kanban board for one person.
   Plain JavaScript, no libraries. Everything is saved in this browser
   (localStorage). Everything the user types is shown with textContent /
   value only - never innerHTML - so card text can never run code.
   Drag and drop uses Pointer Events, so it works with a mouse, a finger or a pen. */
'use strict';

// ===================================================================
// Settings and small helpers
// ===================================================================
const STORAGE_KEY = 'boardflow:board';
const DAMAGED_KEY = 'boardflow:damaged-backup';
const BACKGROUNDS = [
  { name: 'Night', color: '#0F1115' },
  { name: 'Ocean', color: '#13213A' },
  { name: 'Forest', color: '#142A21' },
  { name: 'Plum', color: '#2A1B32' },
  { name: 'Ember', color: '#31201A' },
  { name: 'Slate', color: '#1C2833' },
];

const $ = (id) => document.getElementById(id);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => new Date().toISOString();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Extension point for the Part 2 cloud upgrade. In the core app it does nothing.
const hooks = { afterChange() {} };

// ===================================================================
// Data: load, save, sample board
// ===================================================================
let board = null;
let saveTimer = null;

// Things on screen that aren't saved: which composer is open, what's being renamed...
const ui = { composerListId: null, composerDraft: '', addingList: false, addListDraft: '', editingListId: null, openCardId: null };

function newCard(title, description = '') {
  const t = now();
  return { id: uid(), title, description, createdAt: t, updatedAt: t };
}

function sampleBoard() {
  return {
    version: 1,
    title: 'My board',
    background: BACKGROUNDS[0].color,
    lists: [
      { id: uid(), title: 'To do', cards: [
        newCard('Welcome to BoardFlow!', 'Cards are your tasks. Click a card to open it, add a description, move it or delete it.'),
        newCard('Drag me to "Doing"', 'Hold and drag a card to move it. On a phone, press and hold for a moment, then drag.'),
        newCard('Add a card with "+ Add a card" below'),
      ] },
      { id: uid(), title: 'Doing', cards: [newCard('Rename a list by clicking its title')] },
      { id: uid(), title: 'Done', cards: [newCard('Open the board menu (top right) to change the background or export a backup')] },
    ],
  };
}

function isBoard(data) {
  return !!data && typeof data === 'object' && typeof data.title === 'string' && Array.isArray(data.lists);
}

/** Makes sure every list/card has what the app expects, so an old or edited file can't break it. */
function repair(data) {
  data.version = 1;
  if (!BACKGROUNDS.some((b) => b.color === data.background)) data.background = BACKGROUNDS[0].color;
  data.lists = data.lists.filter((l) => l && typeof l === 'object').map((l) => ({
    id: typeof l.id === 'string' && l.id ? l.id : uid(),
    title: typeof l.title === 'string' ? l.title : 'Untitled list',
    cards: (Array.isArray(l.cards) ? l.cards : []).filter((c) => c && typeof c === 'object').map((c) => ({
      id: typeof c.id === 'string' && c.id ? c.id : uid(),
      title: typeof c.title === 'string' && c.title.trim() ? c.title : 'Untitled card',
      description: typeof c.description === 'string' ? c.description : '',
      createdAt: c.createdAt || now(),
      updatedAt: c.updatedAt || c.createdAt || now(),
    })),
  }));
  return data;
}

function loadLocal() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {
    showBanner('error', 'This browser is blocking storage, so your board can\'t be saved. Check your privacy settings.');
    return sampleBoard();
  }
  if (!raw) return sampleBoard();
  try {
    const data = JSON.parse(raw);
    if (!isBoard(data)) throw new Error('not a board');
    return repair(data);
  } catch (e) {
    try { localStorage.setItem(DAMAGED_KEY, raw); } catch (e2) { /* ignore */ }
    showBanner('warn', 'Your saved board was damaged and couldn\'t be opened, so BoardFlow started from the sample board. A copy of the damaged data was kept in this browser as "boardflow:damaged-backup".');
    return sampleBoard();
  }
}

/** Writes the board to the browser right away. Returns true if it worked. */
function persistNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
    setStatus('Saved', '');
    clearBanner('storage');
    return true;
  } catch (e) {
    setStatus('Not saved', 'error');
    showBanner('error', 'Your browser\'s storage is full, so recent changes were NOT saved. Export a backup from the board menu.', null, 'storage');
    return false;
  }
}

/** Call after every change: saves 300 ms after the last change. */
function changed() {
  setStatus('Saving...', 'saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 300);
  hooks.afterChange();
}

// ===================================================================
// Lookups
// ===================================================================
const listById = (id) => board.lists.find((l) => l.id === id);
function findCard(cardId) {
  for (const list of board.lists) {
    const index = list.cards.findIndex((c) => c.id === cardId);
    if (index !== -1) return { list, index, card: list.cards[index] };
  }
  return null;
}

function moveCard(cardId, toListId, toIndex) {
  const found = findCard(cardId);
  const target = listById(toListId);
  if (!found || !target) return;
  found.list.cards.splice(found.index, 1);
  const i = Math.max(0, Math.min(toIndex, target.cards.length));
  target.cards.splice(i, 0, found.card);
  found.card.updatedAt = now();
  changed();
}

// ===================================================================
// Status, banners, menu and confirm dialog
// ===================================================================
function setStatus(text, kind) {
  const s = $('status');
  s.textContent = text;
  s.className = 'status' + (kind ? ' ' + kind : '');
}

function showBanner(kind, message, actions, key) {
  if (key) clearBanner(key);
  const b = el('div', 'banner ' + (kind === 'error' ? '' : kind));
  if (key) b.dataset.key = key;
  b.appendChild(el('span', '', message));
  const box = el('div', 'banner-actions');
  for (const a of actions || []) {
    const btn = el('button', 'btn small' + (a.primary ? ' primary' : ''), a.label);
    btn.type = 'button';
    btn.addEventListener('click', () => a.onClick(b));
    box.appendChild(btn);
  }
  const close = el('button', 'btn small', 'Dismiss');
  close.type = 'button';
  close.addEventListener('click', () => b.remove());
  box.appendChild(close);
  b.appendChild(box);
  $('banners').appendChild(b);
  return b;
}

function clearBanner(key) {
  document.querySelectorAll(`.banner[data-key="${key}"]`).forEach((b) => b.remove());
}

let menuCleanup = null;

/** items: [{label, onClick, danger, disabled}] | {separator:true} | {heading:'...'} | {node: element} */
function openMenu(anchor, items) {
  closeMenu();
  const menu = $('menu');
  menu.textContent = '';
  for (const it of items) {
    if (it.separator) { menu.appendChild(el('div', 'menu-sep')); continue; }
    if (it.heading) { menu.appendChild(el('div', 'menu-label', it.heading)); continue; }
    if (it.node) { menu.appendChild(it.node); continue; }
    const b = el('button', 'menu-item' + (it.danger ? ' danger' : ''), it.label);
    b.type = 'button';
    b.disabled = !!it.disabled;
    b.setAttribute('role', 'menuitem');
    b.addEventListener('click', () => { closeMenu(); it.onClick(); });
    menu.appendChild(b);
  }
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8);
  let top = r.bottom + 4;
  if (top + menu.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - menu.offsetHeight - 4);
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = top + 'px';
  const first = menu.querySelector('button:not(:disabled)');
  if (first) first.focus({ preventScroll: true });
  const outside = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
  setTimeout(() => document.addEventListener('pointerdown', outside), 0);
  menuCleanup = () => document.removeEventListener('pointerdown', outside);
}

function closeMenu() {
  const menu = $('menu');
  if (menu.hidden) return;
  menu.hidden = true;
  if (menuCleanup) { menuCleanup(); menuCleanup = null; }
}

/** In-page dialog. buttons: [{label, kind, value}] -> resolves with the chosen value (null on Esc). */
function dialog(title, text, buttons) {
  return new Promise((resolve) => {
    const back = document.activeElement;
    $('dialogTitle').textContent = title;
    $('dialogText').textContent = text;
    const actions = $('dialogActions');
    actions.textContent = '';
    const finish = (v) => {
      $('dialog').hidden = true;
      document.removeEventListener('keydown', onKey, true);
      if (back && document.contains(back)) back.focus({ preventScroll: true });
      resolve(v);
    };
    for (const b of buttons) {
      const btn = el('button', 'btn' + (b.kind ? ' ' + b.kind : ''), b.label);
      btn.type = 'button';
      btn.addEventListener('click', () => finish(b.value));
      actions.appendChild(btn);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
      if (e.key === 'Tab') {
        const f = [...actions.querySelectorAll('button')];
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    $('dialog').onclick = (e) => { if (e.target === $('dialog')) finish(null); };
    $('dialog').hidden = false;
    (actions.querySelector('.danger, .primary') || actions.querySelector('button')).focus();
  });
}

function confirmBox(title, text, okLabel) {
  return dialog(title, text, [{ label: 'Cancel', value: false }, { label: okLabel, kind: 'danger', value: true }]).then((v) => v === true);
}

// ===================================================================
// Rendering
// ===================================================================
function render() {
  const boardEl = $('board');
  const scrollLeft = boardEl.scrollLeft;
  const listScroll = {};
  boardEl.querySelectorAll('.list').forEach((l) => { listScroll[l.dataset.id] = l.querySelector('.cards').scrollTop; });

  document.body.style.backgroundColor = board.background;
  $('boardTitle').textContent = board.title || 'Untitled board';
  const total = board.lists.reduce((n, l) => n + l.cards.length, 0);
  $('cardTotal').textContent = `${total} card${total === 1 ? '' : 's'}`;
  document.title = (board.title || 'Untitled board') + ' - BoardFlow';

  boardEl.textContent = '';
  board.lists.forEach((list, i) => boardEl.appendChild(buildList(list, i)));
  boardEl.appendChild(buildAddList());

  boardEl.scrollLeft = scrollLeft;
  boardEl.querySelectorAll('.list').forEach((l) => { if (listScroll[l.dataset.id]) l.querySelector('.cards').scrollTop = listScroll[l.dataset.id]; });

  // put the cursor back in whatever text box was open
  if (ui.composerListId) {
    const t = boardEl.querySelector(`.list[data-id="${ui.composerListId}"] .composer textarea`);
    if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }
  } else if (ui.addingList) {
    const t = boardEl.querySelector('.add-list input');
    if (t) t.focus({ preventScroll: true });
  } else if (ui.editingListId) {
    const t = boardEl.querySelector('.list-title-input');
    if (t) { t.focus({ preventScroll: true }); t.select(); }
  }
}

function buildList(list, index) {
  const wrap = el('section', 'list');
  wrap.dataset.id = list.id;
  wrap.setAttribute('aria-label', list.title);

  // --- header
  const head = el('div', 'list-head');
  if (ui.editingListId === list.id) {
    const input = el('input', 'list-title-input');
    input.value = list.title;
    input.maxLength = 80;
    input.setAttribute('aria-label', 'List name');
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== list.title) { list.title = v; changed(); }
      ui.editingListId = null;
      render();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    head.appendChild(input);
  } else {
    const title = el('button', 'list-title', list.title);
    title.type = 'button';
    title.title = 'Rename list';
    title.addEventListener('click', () => { closeComposers(); ui.editingListId = list.id; render(); });
    head.appendChild(title);
  }
  head.appendChild(el('span', 'list-count', String(list.cards.length)));
  const more = el('button', 'icon-btn', '⋯');
  more.type = 'button';
  more.setAttribute('aria-label', `List options for ${list.title}`);
  more.addEventListener('click', () => listMenu(more, list, index));
  head.appendChild(more);
  wrap.appendChild(head);

  // --- cards
  const cards = el('div', 'cards');
  if (!list.cards.length) cards.appendChild(el('div', 'no-cards', 'No cards yet'));
  for (const card of list.cards) cards.appendChild(buildCard(card, list));
  wrap.appendChild(cards);

  // --- composer
  wrap.appendChild(buildComposer(list));
  return wrap;
}

function buildCard(card, list) {
  const c = el('div', 'card');
  c.dataset.id = card.id;
  c.dataset.list = list.id;
  c.tabIndex = 0;
  c.setAttribute('role', 'button');
  c.setAttribute('aria-label', `${card.title}. In ${list.title}. Press Enter to open, Alt and arrow keys to move.`);
  c.appendChild(el('div', 'card-text', card.title));
  const badges = el('div', 'card-badges');
  if (card.description && card.description.trim()) {
    const d = el('span', 'badge-desc');
    d.title = 'This card has a description';
    d.appendChild(el('span', 'lines-icon'));
    badges.appendChild(d);
  }
  c.appendChild(badges);
  c.addEventListener('click', () => { if (!suppressClick) openCard(card.id); });
  c.addEventListener('keydown', (e) => onCardKey(e, card.id));
  c.addEventListener('pointerdown', (e) => onPointerDown(e, c, card.id));
  c.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });
  return c;
}

function buildComposer(list) {
  const box = el('div', 'composer');
  if (ui.composerListId !== list.id) {
    const btn = el('button', 'add-card-btn', '+ Add a card');
    btn.type = 'button';
    btn.addEventListener('click', () => openComposer(list.id));
    box.appendChild(btn);
    return box;
  }
  const t = el('textarea');
  t.rows = 3;
  t.maxLength = 300;
  t.placeholder = 'Enter a title for this card...';
  t.value = ui.composerDraft;
  t.setAttribute('aria-label', `New card in ${list.title}`);
  t.addEventListener('input', () => { ui.composerDraft = t.value; });
  const add = () => {
    const title = t.value.trim();
    if (!title) { t.focus(); return; }
    list.cards.push(newCard(title));
    ui.composerDraft = '';
    changed();
    render();
    const cardsEl = $('board').querySelector(`.list[data-id="${list.id}"] .cards`);
    if (cardsEl) cardsEl.scrollTop = cardsEl.scrollHeight;
  };
  t.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); add(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeComposers(); render(); }
  });
  t.addEventListener('blur', () => {
    setTimeout(() => {
      if (ui.composerListId === list.id && !box.contains(document.activeElement) && document.contains(box)) {
        closeComposers(); render();
      }
    }, 120);
  });
  const actions = el('div', 'composer-actions');
  const addBtn = el('button', 'btn primary small', 'Add card');
  addBtn.type = 'button';
  addBtn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the text box focused
  addBtn.addEventListener('click', add);
  const x = el('button', 'x-btn', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Cancel');
  x.addEventListener('mousedown', (e) => e.preventDefault());
  x.addEventListener('click', () => { closeComposers(); render(); });
  actions.append(addBtn, x);
  box.append(t, actions);
  return box;
}

function buildAddList() {
  const box = el('div', 'add-list');
  if (!ui.addingList) {
    const btn = el('button', 'add-list-btn', '+ Add a list');
    btn.type = 'button';
    btn.addEventListener('click', () => { closeComposers(); ui.addingList = true; render(); });
    box.appendChild(btn);
    return box;
  }
  const form = el('div', 'add-list-form');
  const input = el('input');
  input.type = 'text';
  input.maxLength = 80;
  input.placeholder = 'Enter list title...';
  input.value = ui.addListDraft;
  input.setAttribute('aria-label', 'New list name');
  input.addEventListener('input', () => { ui.addListDraft = input.value; });
  const add = () => {
    const title = input.value.trim();
    if (!title) { input.focus(); return; }
    board.lists.push({ id: uid(), title, cards: [] });
    ui.addListDraft = '';
    changed();
    render();
    $('board').scrollLeft = $('board').scrollWidth;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ui.addingList = false; render(); }
  });
  input.addEventListener('blur', () => {
    setTimeout(() => { if (ui.addingList && !form.contains(document.activeElement) && document.contains(form)) { ui.addingList = false; render(); } }, 120);
  });
  const actions = el('div', 'composer-actions');
  const addBtn = el('button', 'btn primary small', 'Add list');
  addBtn.type = 'button';
  addBtn.addEventListener('mousedown', (e) => e.preventDefault());
  addBtn.addEventListener('click', add);
  const x = el('button', 'x-btn', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Cancel');
  x.addEventListener('mousedown', (e) => e.preventDefault());
  x.addEventListener('click', () => { ui.addingList = false; render(); });
  actions.append(addBtn, x);
  form.append(input, actions);
  box.appendChild(form);
  return box;
}

function openComposer(listId) {
  closeComposers();
  ui.composerListId = listId;
  render();
  const cardsEl = $('board').querySelector(`.list[data-id="${listId}"] .cards`);
  if (cardsEl) cardsEl.scrollTop = cardsEl.scrollHeight;
}

function closeComposers() {
  ui.composerListId = null;
  ui.composerDraft = '';
  ui.addingList = false;
  ui.addListDraft = '';
  ui.editingListId = null;
}

function listMenu(anchor, list, index) {
  openMenu(anchor, [
    { label: 'Add card', onClick: () => openComposer(list.id) },
    { label: 'Move list left', disabled: index === 0, onClick: () => moveList(index, -1) },
    { label: 'Move list right', disabled: index === board.lists.length - 1, onClick: () => moveList(index, 1) },
    { separator: true },
    { label: 'Delete list', danger: true, onClick: () => deleteList(list) },
  ]);
}

function moveList(index, dir) {
  const j = index + dir;
  if (j < 0 || j >= board.lists.length) return;
  const [l] = board.lists.splice(index, 1);
  board.lists.splice(j, 0, l);
  changed();
  render();
}

async function deleteList(list) {
  const n = list.cards.length;
  const ok = await confirmBox(
    n ? `Delete "${list.title}" and its ${n} card${n === 1 ? '' : 's'}?` : `Delete "${list.title}"?`,
    'This can\'t be undone.', 'Delete list');
  if (!ok) return;
  board.lists = board.lists.filter((l) => l.id !== list.id);
  changed();
  render();
}

// ===================================================================
// Board title and board menu
// ===================================================================
function setupBoardTitle() {
  const btn = $('boardTitle');
  const input = $('boardTitleInput');
  btn.addEventListener('click', () => {
    input.value = board.title;
    btn.hidden = true;
    input.hidden = false;
    input.focus();
    input.select();
  });
  const finish = (save) => {
    if (input.hidden) return;
    const v = input.value.trim();
    if (save && v && v !== board.title) { board.title = v; changed(); }
    input.hidden = true;
    btn.hidden = false;
    render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function boardMenuItems() {
  const sw = el('div', 'swatches');
  for (const bgc of BACKGROUNDS) {
    const s = el('button', 'swatch' + (board.background === bgc.color ? ' selected' : ''));
    s.type = 'button';
    s.style.background = bgc.color;
    s.title = bgc.name;
    s.setAttribute('aria-label', `${bgc.name} background`);
    s.addEventListener('click', () => { board.background = bgc.color; changed(); render(); closeMenu(); });
    sw.appendChild(s);
  }
  return [
    { heading: 'Background' },
    { node: sw },
    { separator: true },
    { label: 'Export backup', onClick: exportBackup },
    { label: 'Import backup', onClick: () => $('importFile').click() },
  ];
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  a.href = url;
  a.download = `boardflow-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function setupImport() {
  const input = $('importFile');
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
      if (!isBoard(data)) throw new Error('not a board');
    } catch (e) {
      dialog('That file can\'t be imported', 'It isn\'t a BoardFlow backup. Choose a file you exported with "Export backup".', [{ label: 'OK', kind: 'primary', value: true }]);
      return;
    }
    const cards = data.lists.reduce((n, l) => n + (Array.isArray(l.cards) ? l.cards.length : 0), 0);
    const ok = await confirmBox('Replace your whole board with this backup?',
      `The backup has ${data.lists.length} list${data.lists.length === 1 ? '' : 's'} and ${cards} card${cards === 1 ? '' : 's'}. Your current board will be replaced. Export a backup first if you want to keep it.`,
      'Replace my board');
    if (!ok) return;
    replaceBoard(repair(data));
  });
}

/** Swaps in a whole new board (import, or the cloud upgrade) and saves it. */
function replaceBoard(data) {
  board = data;
  closeComposers();
  closeCard();
  changed();
  persistNow();
  render();
}

// ===================================================================
// Card details window
// ===================================================================
let cardReturnFocus = null;

function openCard(cardId) {
  const found = findCard(cardId);
  if (!found) return;
  closeMenu();
  ui.openCardId = cardId;
  cardReturnFocus = cardId;
  fillCardModal();
  $('cardModal').hidden = false;
  const t = $('cardTitleInput');
  autoGrow(t);
  autoGrow($('cardDesc'));
  t.focus();
  t.setSelectionRange(t.value.length, t.value.length);
}

function fillCardModal(force) {
  const found = findCard(ui.openCardId);
  if (!found) { closeCard(); return; }
  const { card, list } = found;
  const t = $('cardTitleInput');
  if (force || document.activeElement !== t) t.value = card.title;
  const d = $('cardDesc');
  if (force || document.activeElement !== d) d.value = card.description;
  $('cardIn').textContent = `In list "${list.title}"`;
  const sel = $('moveList');
  sel.textContent = '';
  for (const l of board.lists) {
    const o = el('option', '', l.title);
    o.value = l.id;
    if (l.id === list.id) o.selected = true;
    sel.appendChild(o);
  }
  const fmt = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  $('cardDates').textContent = `Created ${fmt(card.createdAt)}  ·  Updated ${fmt(card.updatedAt)}`;
}

function closeCard() {
  if ($('cardModal').hidden) return;
  // an empty title puts the old one back
  const found = findCard(ui.openCardId);
  if (found && !found.card.title.trim()) { found.card.title = 'Untitled card'; changed(); }
  $('cardModal').hidden = true;
  ui.openCardId = null;
  render();
  const c = $('board').querySelector(`.card[data-id="${cardReturnFocus}"]`);
  if (c) c.focus({ preventScroll: false });
}

function autoGrow(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }

function setupCardModal() {
  const t = $('cardTitleInput');
  const d = $('cardDesc');
  t.addEventListener('input', () => {
    const f = findCard(ui.openCardId);
    if (!f) return;
    f.card.title = t.value.replace(/\n/g, ' ');
    f.card.updatedAt = now();
    autoGrow(t);
    changed();
    render();
  });
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); d.focus(); } });
  d.addEventListener('input', () => {
    const f = findCard(ui.openCardId);
    if (!f) return;
    f.card.description = d.value;
    f.card.updatedAt = now();
    autoGrow(d);
    changed();
    render();
  });
  $('moveBtn').addEventListener('click', () => {
    const f = findCard(ui.openCardId);
    if (!f) return;
    const toList = $('moveList').value;
    const pos = $('movePos').value === 'top' ? 0 : Infinity;
    moveCard(f.card.id, toList, pos);
    render();
    fillCardModal();
    setStatus('Moved', 'ok');
  });
  $('deleteCardBtn').addEventListener('click', async () => {
    const f = findCard(ui.openCardId);
    if (!f) return;
    const ok = await confirmBox('Delete this card?', `"${f.card.title}" will be deleted. This can't be undone.`, 'Delete card');
    if (!ok) return;
    f.list.cards.splice(f.index, 1);
    changed();
    cardReturnFocus = null;
    $('cardModal').hidden = true;
    ui.openCardId = null;
    render();
  });
  $('cardClose').addEventListener('click', closeCard);
  $('cardModal').addEventListener('click', (e) => { if (e.target === $('cardModal')) closeCard(); });
  $('cardModal').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('dialog').hidden) { e.preventDefault(); closeCard(); }
    if (e.key === 'Tab') { // keep focus inside the window
      const f = [...$('cardModal').querySelectorAll('button, textarea, select')].filter((x) => !x.disabled && x.offsetParent !== null);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
}

// ===================================================================
// Keyboard moving (also the screen-reader friendly way to move cards)
// ===================================================================
function onCardKey(e, cardId) {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(cardId); return; }
  if (!e.altKey) return;
  const f = findCard(cardId);
  const li = board.lists.indexOf(f.list);
  let toList = f.list, toIndex = f.index;
  if (e.key === 'ArrowLeft' && li > 0) { toList = board.lists[li - 1]; toIndex = Math.min(f.index, toList.cards.length); }
  else if (e.key === 'ArrowRight' && li < board.lists.length - 1) { toList = board.lists[li + 1]; toIndex = Math.min(f.index, toList.cards.length); }
  else if (e.key === 'ArrowUp' && f.index > 0) toIndex = f.index - 1;
  else if (e.key === 'ArrowDown' && f.index < f.list.cards.length - 1) toIndex = f.index + 1;
  else return;
  e.preventDefault();
  moveCard(cardId, toList.id, toIndex);
  render();
  const c = $('board').querySelector(`.card[data-id="${cardId}"]`);
  if (c) { c.focus(); c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  setStatus(`Moved to "${toList.title}", position ${toIndex + 1}`, 'ok');
}

// ===================================================================
// Drag and drop with Pointer Events (mouse, touch and pen)
// ===================================================================
let drag = null;
let suppressClick = false;
const HOLD_MS = 250;     // press-and-hold time on touch screens
const MOUSE_SLOP = 5;    // px a mouse must move before a drag starts
const TOUCH_SLOP = 8;    // px a finger may wander during the hold

function onPointerDown(e, cardEl, cardId) {
  if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  drag = {
    cardEl, cardId, pointerId: e.pointerId, type: e.pointerType,
    startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
    started: false, timer: null, ghost: null, placeholder: null, raf: 0,
  };
  if (e.pointerType !== 'mouse') {
    drag.timer = setTimeout(() => { if (drag && !drag.started) startDrag(); }, HOLD_MS);
  }
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
  if (!drag.started) {
    if (drag.type === 'mouse' && dist > MOUSE_SLOP) startDrag();
    else if (drag.type !== 'mouse' && dist > TOUCH_SLOP) endDrag(false); // it was a swipe: let the page scroll
    return;
  }
  e.preventDefault();
  moveGhost();
  updatePlaceholder();
}

function onPointerUp(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  endDrag(drag.started);
}

function onPointerCancel(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  endDrag(false);
}

function startDrag() {
  const d = drag;
  d.started = true;
  clearTimeout(d.timer);
  closeMenu();
  const rect = d.cardEl.getBoundingClientRect();
  d.offsetX = d.startX - rect.left;
  d.offsetY = d.startY - rect.top;
  try { d.cardEl.setPointerCapture(d.pointerId); } catch (err) { /* not critical */ }

  d.placeholder = el('div', 'placeholder');
  d.placeholder.style.height = rect.height + 'px';
  d.cardEl.parentNode.insertBefore(d.placeholder, d.cardEl);

  d.ghost = d.cardEl.cloneNode(true);
  d.ghost.classList.add('drag-ghost');
  d.ghost.removeAttribute('tabindex');
  d.ghost.style.width = rect.width + 'px';
  document.body.appendChild(d.ghost);
  d.cardEl.classList.add('drag-source');
  document.body.classList.add('dragging');
  if (navigator.vibrate && d.type === 'touch') navigator.vibrate(15);
  moveGhost();
  autoScroll();
}

function moveGhost() {
  const d = drag;
  d.ghost.style.left = d.x - d.offsetX + 'px';
  d.ghost.style.top = d.y - d.offsetY + 'px';
}

/** Puts the gray placeholder where the card would land, based on the pointer position. */
function updatePlaceholder() {
  const d = drag;
  const under = document.elementFromPoint(d.x, d.y);
  const listEl = under && under.closest('.list');
  if (!listEl) return;
  const cardsEl = listEl.querySelector('.cards');
  const cards = [...cardsEl.querySelectorAll('.card:not(.drag-source)')];
  let before = null;
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (d.y < r.top + r.height / 2) { before = c; break; }
  }
  if (before) {
    if (d.placeholder.nextElementSibling !== before || d.placeholder.parentNode !== cardsEl) cardsEl.insertBefore(d.placeholder, before);
  } else if (d.placeholder.parentNode !== cardsEl || d.placeholder !== cardsEl.lastElementChild) {
    cardsEl.appendChild(d.placeholder);
  }
  const hint = cardsEl.querySelector('.no-cards');
  if (hint) hint.hidden = true;
}

/** Scrolls the board sideways near its edges, and a long list up/down near its ends. */
function autoScroll() {
  if (!drag || !drag.started) return;
  const d = drag;
  const boardEl = $('board');
  const br = boardEl.getBoundingClientRect();
  const edge = 60;
  let moved = false;
  if (d.x < br.left + edge) { boardEl.scrollLeft -= Math.ceil((br.left + edge - d.x) / 4); moved = true; }
  else if (d.x > br.right - edge) { boardEl.scrollLeft += Math.ceil((d.x - (br.right - edge)) / 4); moved = true; }
  const under = document.elementFromPoint(d.x, d.y);
  const cardsEl = under && under.closest('.list') && under.closest('.list').querySelector('.cards');
  if (cardsEl) {
    const r = cardsEl.getBoundingClientRect();
    if (d.y < r.top + 40) { cardsEl.scrollTop -= 8; moved = true; }
    else if (d.y > r.bottom - 40) { cardsEl.scrollTop += 8; moved = true; }
  }
  if (moved) updatePlaceholder();
  d.raf = requestAnimationFrame(autoScroll);
}

function endDrag(drop) {
  const d = drag;
  if (!d) return;
  drag = null;
  clearTimeout(d.timer);
  cancelAnimationFrame(d.raf);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerCancel);
  if (!d.started) return; // it was a click or a scroll

  // a drag must never also count as a click on the card
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 60);

  if (drop && d.placeholder.parentNode) {
    const cardsEl = d.placeholder.parentNode;
    const listId = cardsEl.closest('.list').dataset.id;
    let index = 0;
    for (const child of cardsEl.children) {
      if (child === d.placeholder) break;
      if (child.classList.contains('card') && !child.classList.contains('drag-source')) index++;
    }
    moveCard(d.cardId, listId, index);
  }
  d.ghost.remove();
  document.body.classList.remove('dragging');
  render();
  const c = $('board').querySelector(`.card[data-id="${d.cardId}"]`);
  if (c && d.type !== 'touch') c.focus({ preventScroll: true });
}

// While dragging on a touch screen, stop the page from scrolling under the finger.
document.addEventListener('touchmove', (e) => { if (drag && drag.started) e.preventDefault(); }, { passive: false });

// ===================================================================
// Start
// ===================================================================
function setupEvents() {
  $('boardMenuBtn').addEventListener('click', () => openMenu($('boardMenuBtn'), boardMenuItems()));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (drag && drag.started) { endDrag(false); return; }
    closeMenu();
  });
  window.addEventListener('resize', closeMenu);
  window.addEventListener('pagehide', () => { if (saveTimer) persistNow(); });
}

function startApp() {
  board = loadLocal();
  render();
  persistNow();
}

setupBoardTitle();
setupCardModal();
setupImport();
setupEvents();
startApp();
