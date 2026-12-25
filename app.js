import { CONFIG } from './config.js?v=20261225100000';
import {
  parseCSV, rowsToItems, buildProducts, categories, filterProducts, sizeGroups, formatPrice, orderText, sizeHint,
} from './catalog.js?v=20261225100000';
import { call, ordersEnabled, stubCatalogRows } from './api.js?v=20261225100000';
import { infoHtml } from './info.js?v=20261225100000';
import { createAdmin } from './admin.js?v=20261225100000';
import { frameAll, framed } from './frame.js?v=20261225100000';

const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg?.initData);
const $app = document.getElementById('app');
const $bottom = document.getElementById('bottom');
const $btn = document.getElementById('bottom-btn');

let products = [];
let orderable = []; // «Можно заказать»: вещи «Закупки» с «в бота» = да [{id, бренд, название, категория, фото, размеры}]
let stack = [{ v: 'home' }];
const filters = { brands: new Set(), sizes: new Set(), query: '' };
let selectedSize = null;
let ownSize = '';      // «Ваш размер» на экране вещи под заказ
let cart = loadCart();
let bottomAction = null;
let sheetOpen = false;  // шторка фильтров на экране списка
let hintOpen = false;   // подсказка по размеру на экране товара
let cartNote = '';      // комментарий к заявке
let cartError = '';     // ошибка последней отправки заявки
let sending = false;
let catalogLoaded = false; // главную можно перерисовать (ответ `me`), только когда каталог уже есть

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = name => /^https?:\/\//.test(name) ? name : `${CONFIG.imgBase}${name}?v=${CONFIG.version}`;
// Фото Dewu (fit) идут в рамке supply (frame.js): пока кадр собирается, src нет, потом его ставит frameAll.
const imgTag = (n, fit, lazy = false) => fit
  ? `<img data-frame="${esc(img(n))}"${framed(img(n)) ? ` src="${esc(framed(img(n)))}"` : ''} alt="">`
  : `<img src="${esc(img(n))}" alt=""${lazy ? ' loading="lazy"' : ''}>`;
const photo = p => p.photos[0] ? imgTag(p.photos[0], p.fit, true) : '';

function loadCart() {
  try { return JSON.parse(localStorage.getItem('cart') || '[]'); } catch { return []; }
}
function saveCart() { localStorage.setItem('cart', JSON.stringify(cart)); }

// В корзине вещь под заказ - строка «p:<ключ>|<размер>», цены у неё нет (price null).
const pickEntry = (key, size) => `p:${key}|${size}`;
function findPick(entry) {
  if (!entry.startsWith('p:')) return null;
  const cut = entry.indexOf('|');
  const it = orderable.find(x => x.id === entry.slice(2, cut));
  if (cut < 0 || !it) return null;
  const p = { key: entry, name: it.название, brand: it.бренд, photos: it.фото, fit: true };
  return { p, v: { id: entry, size: entry.slice(cut + 1), price: null, pick: it.id } };
}
function findVariant(id) {
  if (id.startsWith('p:')) return findPick(id);
  for (const p of products) {
    const v = p.variants.find(x => x.id === id);
    if (v) return { p, v };
  }
  return null;
}
function cartLines() { return cart.map(findVariant).filter(Boolean); }
const cartTotal = () => cartLines().reduce((s, { v }) => s + (v.price ?? 0), 0);
const cartHasPicks = () => cartLines().some(({ v }) => v.pick);
const priceOf = v => (v.price === null ? 'цена по запросу' : formatPrice(v.price));

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function go(view) {
  stack.push(view); selectedSize = null; ownSize = ''; sheetOpen = false; hintOpen = false; cartError = ''; render(); window.scrollTo(0, 0);
}
function back() {
  if (sheetOpen) { sheetOpen = false; render(); return; }
  if (stack.length > 1) { stack.pop(); render(); window.scrollTo(0, 0); } }

function setBottom(label, action, disabled = false) {
  if (!label) { $bottom.hidden = true; bottomAction = null; return; }
  $bottom.hidden = false; $btn.textContent = label; $btn.disabled = disabled; bottomAction = action;
}
$btn.addEventListener('click', () => bottomAction && bottomAction());

function cartBottom() {
  if (cart.length) setBottom(`Корзина · ${cart.length}${cartTotal() ? ` · ${formatPrice(cartTotal())}` : ''}`, () => go({ v: 'cart' }));
  else setBottom(null);
}

const backLink = () => (!inTelegram && stack.length > 1) ? '<button class="back" data-act="back">‹ Назад</button>' : '';
const topbar = (placeholder) => `<div class="topbar">
    <input class="search" type="search" placeholder="${placeholder}" value="${esc(filters.query)}" data-act="search">
    <button class="cart-ico" data-act="cart">${BAG_ICON}${cart.length ? `<i>${cart.length}</i>` : ''}</button></div>`;

// Иконки категорий в стиле Lucide (футболка - Lucide shirt, ISC); категория без иконки показывается словом.
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
  stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
// Пакет корзины - Lucide shopping-bag (ISC).
const BAG_ICON = svg('<path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667'
  + 'A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/><path d="M3.103 6.034h17.794"/><path d="M16 10a4 4 0 0 1-8 0"/>');
// Фильтры - Lucide sliders-horizontal (ISC).
const FILTER_ICON = svg('<path d="M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3"/>');
// Галочка и копирование - Lucide check, copy (ISC).
const CHECK_ICON = svg('<path d="M20 6 9 17l-5-5"/>');
const COPY_ICON = svg('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>');
const CAT_ICONS = {
  'обувь': svg('<path d="M2 16v-4a1 1 0 0 1 1-1h1.5l2-4.5h3.5l1 2.5c1.5 1.2 4 1.8 6.5 2.3 2.5.5 4.5 1.7 4.5 3.7v1z"/>'
    + '<path d="M2 16h20v1.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5z"/><path d="m9 9.5-1 1.5M11.5 10.5l-1 1.5"/>'),
  'футболки': svg('<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10'
    + 'c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>'),
  'толстовки': svg('<path d="M8.5 4.5 4.6 6a2 2 0 0 0-1.2 1.6L2.5 19h3l.7-8.5V22h11.6V10.5l.7 8.5h3l-.9-11.4'
    + 'a2 2 0 0 0-1.2-1.6l-3.9-1.5"/><path d="M8.5 4.5a3.5 3.5 0 0 1 7 0V7a3.5 3.5 0 0 1-7 0z"/>'
    + '<path d="M10.5 10.5v2M13.5 10.5v2M9 17.5h6"/>'),
};
// Мои заказы и условия - Lucide package, info; линейка размеров - Lucide ruler (ISC).
const ORDERS_ICON = svg('<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4'
  + 'A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/>'
  + '<path d="m7.5 4.27 9 5.15"/>');
// Под заказ - Lucide truck (ISC).
const TRUCK_ICON = svg('<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/>'
  + '<path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>'
  + '<circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>');
const INFO_ICON = svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>');
const RULER_ICON = svg('<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4'
  + 'l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/>'
  + '<path d="m17.5 15.5 2-2"/>');

const card = p => `<button class="card" data-act="product" data-key="${esc(p.key)}">
    <div class="ph">${photo(p)}</div><div class="name">${esc(p.name)}</div>
    <div class="sizes">Размеры: ${p.variants.map(v => esc(v.size)).join(' / ')}</div>
    <div class="price">${formatPrice(p.minPrice)}</div></button>`;

const pickCard = it => `<button class="card" data-act="pick-item" data-key="${esc(it.id)}">
    <div class="ph">${photo({ photos: it.фото, fit: true })}</div>
    <div class="name">${esc(it.название)}</div>
    ${it.размеры.length ? `<div class="sizes">Размеры: ${it.размеры.map(esc).join(' / ')}</div>` : ''}
    <div class="price ask">Цена по запросу</div></button>`;

function openChannel() {
  if (inTelegram) tg.openTelegramLink(CONFIG.channelDirectUrl); else window.open(CONFIG.channelDirectUrl, '_blank');
}

function viewHome() {
  const cats = categories(products);
  const face = name => CAT_ICONS[name.toLowerCase()] || esc(name.toUpperCase());
  const tile = c => `<button class="tile all cat" data-act="cat" data-cat="${esc(c.name)}">${face(c.name)}
      <span class="cnt">${c.count}</span><span class="lbl">${esc(c.name)}</span></button>`;
  const hits = products.filter(p => p.hit);
  $app.innerHTML = `${topbar('Поиск по названию или бренду')}
    <div class="banner"><b>Всё в наличии на складе в Махачкале</b>
      <span>Под заказ доступны любые вещи - напишите нам в сообщения канала</span></div>
    <div class="links">
      ${ordersEnabled() ? `<button class="link-tile" data-act="mine">${ORDERS_ICON}Мои заказы</button>` : ''}
      <button class="link-tile" data-act="info">${INFO_ICON}Как это работает</button></div>
    ${admin.entryHtml()}
    <div class="head"><b>В наличии</b></div>
    <div class="tiles">
      <button class="tile all" data-act="cat" data-cat="">NEW<span class="cnt">${products.length}</span><span class="lbl">Новинки</span></button>
      ${cats.map(tile).join('')}
    </div>
    ${orderable.length ? `<div class="head"><b>Можно заказать</b></div>
      <div class="sub">Привезём под заказ за 15–25 дней, цену назовёт менеджер</div>
      <div class="tiles"><button class="tile all cat wide" data-act="picks">${TRUCK_ICON}
        <span class="cnt">${orderable.length}</span><span class="lbl">Под заказ</span></button></div>` : ''}
    ${hits.length ? `<div class="head"><b>Популярное</b></div><div class="grid">${hits.map(card).join('')}</div>` : ''}`;
  cartBottom();
}

// «Можно заказать» целиком: вещи «Закупки», что владельцы отправили в бота.
function viewPicks() {
  $app.innerHTML = `${backLink()}
    <div class="head"><b>Под заказ <span class="muted">${orderable.length} шт.</span></b></div>
    <div class="sub">Привезём под заказ за 15–25 дней, цену назовёт менеджер</div>
    ${orderable.length ? `<div class="grid">${orderable.map(pickCard).join('')}</div>` : '<div class="empty">Сейчас вещей под заказ нет</div>'}`;
  cartBottom();
}

function viewList({ category }) {
  const inCat = products.filter(p => !category || p.category === category);
  const brands = [...new Set(inCat.map(p => p.brand).filter(Boolean))].sort();
  const groups = sizeGroups(products, { category, ...filters });
  const sizeCount = groups.reduce((n, g) => n + g.sizes.length, 0);
  const list = filterProducts(products, { category, ...filters });
  const chip = (kind, value, set) => `<button class="chip ${set.has(value) ? 'on' : ''}" data-act="${kind}" data-val="${esc(value)}">${esc(value)}</button>`;
  const sizeChip = ({ size, label, count }) => `<button class="chip ${filters.sizes.has(size) ? 'on' : ''}" data-act="size"
      data-val="${esc(size)}">${esc(label)}<span class="n">${count}</span></button>`;
  const brandBlock = brands.length > 1 || filters.brands.size
    ? `<div class="chips-label">Бренд</div><div class="chips wrap">${brands.map(b => chip('brand', b, filters.brands)).join('')}</div>` : '';
  const sizeBlock = sizeCount > 1 || filters.sizes.size ? groups.map(g => `<div class="chips-label">${groups.length > 1 ? `Размер · ${g.label}` : 'Размер'}</div>
      <div class="chips wrap">${g.sizes.map(sizeChip).join('')}</div>`).join('') : '';
  const picked = filters.brands.size + filters.sizes.size;
  const filterBtn = brandBlock || sizeBlock ? `<button class="filter-btn ${picked ? 'on' : ''}" data-act="filters">${FILTER_ICON}Фильтры${picked ? `<i>${picked}</i>` : ''}</button>` : '';
  const sheet = sheetOpen ? `<div class="sheet-bg" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-label="Фильтры"><div class="sheet-head"><b>Фильтры</b>
      ${picked ? '<button class="sheet-reset" data-act="reset">Сбросить</button>' : ''}</div>
      ${brandBlock}${sizeBlock}
      <div class="sheet-foot"><button class="main-btn" data-act="close-sheet">${list.length ? `Показать ${list.length} шт.` : 'Ничего не найдено'}</button></div></div>` : '';
  $app.innerHTML = `${backLink()}${topbar('Поиск')}
    <div class="head"><b>${esc(category || (filters.query.trim() ? 'Все товары' : 'Новинки'))} <span class="muted">${list.length} шт.</span></b>${filterBtn}</div>
    ${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '<div class="empty">Ничего не нашлось - сбросьте фильтры</div>'}${sheet}`;
  document.body.classList.toggle('no-scroll', sheetOpen);
  if (sheetOpen) setBottom(null); else cartBottom();
}

// Фото товара листаются пальцем, точки внизу показывают, какое открыто. fit - фото Dewu в рамке supply.
const galleryHtml = (photos, fit = false) => `<div class="gallery" data-gallery>${photos.map(n => imgTag(n, fit)).join('')}</div>
    ${photos.length > 1 ? `<div class="dots">${photos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}`;
function watchGallery() {
  const gal = $app.querySelector('[data-gallery]');
  gal?.addEventListener('scroll', () => {
    const i = Math.round(gal.scrollLeft / gal.clientWidth);
    $app.querySelectorAll('.dots i').forEach((d, j) => d.classList.toggle('on', i === j));
  });
}

function viewProduct({ key }) {
  const p = products.find(x => x.key === key);
  if (!p) { $app.innerHTML = `${backLink()}<div class="state">Этого товара уже нет в наличии</div>`; setBottom(null); return; }
  if (p.variants.length === 1) selectedSize = p.variants[0].id;
  const v = p.variants.find(x => x.id === selectedSize);
  $app.innerHTML = `${backLink()}
    ${galleryHtml(p.photos)}
    <div class="brand">${esc(p.brand)}</div><div class="title">${esc(p.name)}</div>
    <div class="box"><div class="p">${formatPrice(v ? v.price : p.minPrice)}</div></div>
    <div class="box"><h3>Размер в наличии</h3><div class="sizes-row">
      ${p.variants.map(x => `<button class="sz ${x.id === selectedSize ? 'on' : ''}" data-act="pick" data-id="${esc(x.id)}">${esc(x.size)}${x.stock === 1 ? '<span class="left">1 шт</span>' : ''}</button>`).join('')}
    </div>${sizeHintHtml(p)}</div>`;
  watchGallery();
  if (v && cart.includes(v.id)) setBottom('Уже в корзине - перейти', () => go({ v: 'cart' }));
  else if (v) setBottom(`Добавить в корзину · ${v.size}`, () => {
    cart.push(v.id); saveCart(); tg?.HapticFeedback?.notificationOccurred('success'); toast('Добавлено в корзину'); render();
  });
  else setBottom('Выберите размер', null, true);
}

// Вещь под заказ: размер из списка подборщика или свой («Ваш размер»), цена - по запросу.
function viewPickItem({ key }) {
  const it = orderable.find(x => x.id === key);
  if (!it) { $app.innerHTML = `${backLink()}<div class="state">Эту вещь уже нельзя заказать</div>`; setBottom(null); return; }
  const size = (ownSize.trim() || selectedSize || '').trim();
  $app.innerHTML = `${backLink()}
    ${galleryHtml(it.фото, true)}
    <div class="brand">${esc(it.бренд)}</div><div class="title">${esc(it.название)}</div>
    <div class="box"><div class="p">Цена по запросу</div>
      <div class="muted">Под заказ, 15–25 дней. Менеджер назовёт цену с доставкой до Махачкалы.</div></div>
    <div class="box"><h3>Размер</h3>
      ${it.размеры.length ? `<div class="sizes-row">${it.размеры.map(sz => `<button class="sz ${sz === selectedSize && !ownSize.trim() ? 'on' : ''}"
        data-act="pick-size" data-val="${esc(sz)}">${esc(sz)}</button>`).join('')}</div>` : ''}
      <input class="field own-size" maxlength="20" data-act="own-size" value="${esc(ownSize)}"
        placeholder="${it.размеры.length ? 'Или ваш размер' : 'Ваш размер'}, например 42.5 или M"></div>`;
  watchGallery();
  const entry = size ? pickEntry(it.id, size) : null;
  if (entry && cart.includes(entry)) setBottom('Уже в корзине - перейти', () => go({ v: 'cart' }));
  else if (entry) setBottom(`Добавить в корзину · ${size}`, () => {
    cart.push(entry); saveCart(); tg?.HapticFeedback?.notificationOccurred('success'); toast('Добавлено в корзину'); render();
  });
  else setBottom('Выберите размер', null, true);
}

function viewCart() {
  const lines = cartLines();
  if (!lines.length) {
    $app.innerHTML = `${backLink()}<div class="state">Корзина пустая</div>`; setBottom('В каталог', () => { stack = [{ v: 'home' }]; render(); });
    return;
  }
  $app.innerHTML = `${backLink()}<div class="head"><b>Корзина</b><span class="muted">${lines.length} шт.</span></div>
    ${lines.map(({ p, v }) => `<div class="cart-item"><div class="ph">${photo(p)}</div>
      <div class="info"><div class="n">${esc(p.name)}</div><div class="s">Размер ${esc(v.size)}${v.pick ? ' · под заказ' : ''}</div><div class="pr ${v.pick ? 'ask' : ''}">${priceOf(v)}</div></div>
      <button class="del" data-act="del" data-id="${esc(v.id)}" aria-label="Убрать">✕</button></div>`).join('')}
    ${cartTotal() ? `<div class="total"><span>${cartHasPicks() ? 'Итого за вещи в наличии' : 'Итого'}</span><b>${formatPrice(cartTotal())}</b></div>` : ''}
    ${cartHasPicks() ? '<div class="note">Цену вещей под заказ менеджер назовёт в Telegram. Вещи в наличии и под заказ придут двумя заявками.</div>' : ''}
    ${ordersEnabled() ? `<textarea class="cart-note" rows="2" maxlength="500" data-act="note"
      placeholder="Комментарий к заявке, если нужно">${esc(cartNote)}</textarea>` : ''}
    ${cartError ? `<div class="error">Не удалось отправить заявку: ${esc(cartError)}.
      Попробуйте ещё раз или напишите нам в сообщения канала.</div>` : ''}
    <div class="note">Оплаты в приложении нет. Менеджер подтвердит наличие и договорится об оплате и доставке.</div>
    ${ordersEnabled() ? '<button class="link-btn" data-act="channel">Или написать в сообщения канала</button>' : ''}`;
  const toChannel = () => go({ v: 'done', text: orderText(lines.map(({ p, v }) => ({ name: p.name, size: v.size, price: v.price }))) });
  if (sending) setBottom('Отправляем заявку…', null, true);
  else setBottom(`Оформить заявку${cartTotal() ? ` · ${formatPrice(cartTotal())}` : ''}`, ordersEnabled() ? () => submitOrder(lines) : toChannel);
}

// Бот может написать покупателю, только если тот разрешил. Спрашиваем перед заявкой, пока не разрешит;
// вне Telegram или в старом клиенте без requestWriteAccess - пропускаем.
function askWriteAccess() {
  if (localStorage.getItem('writeAccess') === 'yes') return Promise.resolve();
  if (!inTelegram || typeof tg.requestWriteAccess !== 'function' || !tg.isVersionAtLeast?.('6.9')) return Promise.resolve();
  return new Promise(resolve => {
    try {
      tg.requestWriteAccess(granted => { if (granted) localStorage.setItem('writeAccess', 'yes'); resolve(); });
    } catch (err) { console.error('requestWriteAccess:', err); resolve(); }
  });
}

async function submitOrder(lines) {
  if (sending) return;
  sending = true; cartError = ''; render();
  try {
    await askWriteAccess();
    // У заказа один тип: вещи в наличии (склад) и под заказ уходят двумя заявками; отправленные сразу уходят из корзины.
    const groups = [lines.filter(({ v }) => !v.pick), lines.filter(({ v }) => v.pick)].filter(g => g.length);
    const orders = [];
    for (const group of groups) {
      const items = group.map(({ v }) => (v.pick ? { pick: v.pick, size: v.size } : { id: v.id, size: v.size }));
      orders.push(await call('order.create', { items, note: cartNote.trim() }));
      cart = cart.filter(id => !group.some(({ v }) => v.id === id)); saveCart();
    }
    cartNote = '';
    tg?.HapticFeedback?.notificationOccurred('success');
    stack = [{ v: 'home' }, { v: 'sent', orders }];
  } catch (err) {
    console.error(err);
    cartError = /is not in the bot list/.test(err.message)
      ? 'одну из вещей под заказ уже нельзя заказать - уберите её из корзины' : err.message;
  } finally {
    sending = false; render(); window.scrollTo(0, 0);
  }
}

function sizeHintHtml(p) {
  const hint = sizeHint(p);
  if (!hint) return '';
  const table = `<table class="size-table"><tr>${hint.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>
    ${hint.rows.map(r => `<tr class="${r.have ? 'have' : ''}">${r.cells.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>
    <p>${esc(hint.note)}</p><p class="muted">Цветом - размеры в наличии. У брендов размеры бывают разными: сомневаетесь - напишите нам.</p>`;
  return `<button class="hint-btn ${hintOpen ? 'on' : ''}" data-act="hint">${RULER_ICON}Как выбрать размер</button>
    ${hintOpen ? `<div class="hint">${table}</div>` : ''}`;
}

function viewSent({ orders }) {
  const nums = orders.map(o => o?.номер).filter(Boolean);
  $app.innerHTML = `<div class="done"><div class="ok">${CHECK_ICON}</div><h2>${orders.length > 1 ? 'Заявки отправлены' : 'Заявка отправлена'}</h2>
    ${nums.length ? `<div class="copied">${nums.length > 1 ? 'Заказы' : 'Заказ'} № ${nums.map(esc).join(', ')}</div>` : ''}
    <p class="sent-text">Менеджер напишет вам в Telegram в течение часа (с&nbsp;10:00 до&nbsp;22:00), подтвердит наличие
      и договорится об оплате и доставке.</p>
    <button class="link-btn" data-act="home">Вернуться в каталог</button></div>`;
  setBottom('Мои заказы', () => go({ v: 'mine' }));
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const formatDate = s => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s) : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
// Что значит статус для покупателя: [заказ под заказ, заказ со склада].
const STATUS_HINT = {
  'Новая': ['Менеджер скоро напишет вам', 'Менеджер скоро напишет вам'],
  'Подтверждена': ['Ждём оплату', 'Ждём оплату'],
  'Оплачена': ['Выкупаем вещь', 'Готовим вещь к выдаче'],
  'Выкуплена': ['Вещь выкуплена, скоро отправим', 'Вещь выкуплена, скоро отправим'],
  'В пути': ['Едет в Махачкалу', 'Везём вам'],
  'В Махачкале': ['Приехал, договоримся о выдаче', 'Приехал, договоримся о выдаче'],
  'Выдана': ['Вы получили заказ', 'Вы получили заказ'],
  'Отменена': ['Заказ отменён', 'Заказ отменён'],
};

function orderCard(o) {
  const items = Array.isArray(o.вещи) ? o.вещи : [];
  const price = Number(o.цена) > 0 ? Number(o.цена) : items.reduce((s, it) => s + (Number(it.цена) || 0), 0);
  const hint = STATUS_HINT[o.статус]?.[o.тип === 'склад' ? 1 : 0];
  const tone = o.статус === 'Отменена' ? 'off' : o.статус === 'Выдана' ? 'ok' : '';
  return `<div class="order"><div class="order-top"><b>Заказ № ${esc(o.номер)}</b><span class="st ${tone}">${esc(o.статус)}</span></div>
    <div class="muted">${esc(formatDate(o.дата))}${o.тип === 'склад' ? ' · со склада' : o.тип === 'заказ' ? ' · под заказ' : ''}</div>
    <ul>${items.map(it => `<li>${esc(it.название || it.id)}${it.размер ? `, размер ${esc(it.размер)}` : ''}</li>`).join('')}</ul>
    <div class="order-foot"><span>${esc(hint || '')}</span>${price ? `<b>${formatPrice(price)}</b>` : ''}</div></div>`;
}

function viewMine(view) {
  cartBottom();
  const head = `${backLink()}<div class="head"><b>Мои заказы</b></div>`;
  if (view.error) {
    $app.innerHTML = `${head}<div class="state">Не удалось загрузить заказы<br><span class="muted">${esc(view.error)}</span><br>
      <button class="retry" data-act="mine-retry">Попробовать ещё раз</button></div>`;
    return;
  }
  if (!view.orders) {
    $app.innerHTML = `${head}<div class="state">Загружаем заказы…</div>`;
    if (!view.loading) {
      view.loading = true;
      call('orders.mine').then(list => { view.orders = list; }).catch(err => { console.error(err); view.error = err.message; })
        .finally(() => { view.loading = false; if (stack[stack.length - 1] === view) render(); });
    }
    return;
  }
  $app.innerHTML = view.orders.length ? `${head}${view.orders.map(orderCard).join('')}`
    : `${head}<div class="state">Заказов пока нет<br><span class="muted">Оформите заявку из корзины - она появится здесь.</span><br>
      <button class="retry" data-act="home">В каталог</button></div>`;
}

function viewInfo() {
  $app.innerHTML = `${backLink()}${infoHtml(esc)}
    <button class="link-btn" data-act="open-channel">Написать в сообщения канала</button>`;
  cartBottom();
}

async function copy(text, textarea) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    textarea.focus(); textarea.select();
    return document.execCommand('copy');
  }
}

function viewDone({ text }) {
  $app.innerHTML = `${backLink()}<div class="done"><div class="ok">${CHECK_ICON}</div><h2>Осталось отправить</h2>
    <div class="copied">${CHECK_ICON}Текст заявки уже скопирован</div>
    <ol class="steps"><li>Откройте сообщения канала</li>
      <li>Вставьте текст и отправьте. Менеджер ответит вам в ближайшее время</li></ol>
    <div class="order-box"><textarea class="order-text" rows="1" readonly>${esc(text)}</textarea>
      <button class="copy-btn" data-act="copy" aria-label="Скопировать ещё раз">${COPY_ICON}</button></div></div>`;
  const ta = $app.querySelector('.order-text');
  ta.style.height = `${ta.scrollHeight}px`;
  copy(text, ta).then(ok => toast(ok ? 'Текст заявки скопирован' : 'Не удалось скопировать - выделите текст вручную'));
  $app.querySelector('[data-act="copy"]').onclick = () => copy(text, ta).then(ok => ok && toast('Скопировано'));
  setBottom('Открыть сообщения канала', () => {
    cart = []; saveCart();
    if (inTelegram) tg.openTelegramLink(CONFIG.channelDirectUrl); else window.open(CONFIG.channelDirectUrl, '_blank');
  });
}

// Админка (admin.js): экраны adm, admOrder, admNew, admPicks; плитка на главной - только владельцу и менеджеру.
const admin = createAdmin({
  $app, esc, go, render, setBottom, formatPrice, formatDate, toast, backLink,
  top: () => stack[stack.length - 1],
  ready: () => catalogLoaded,
  products: () => products,
  replaceTop: view => { stack[stack.length - 1] = view; render(); window.scrollTo(0, 0); },
  // Только https: ссылки приходят из листа «Закупка», javascript: и прочие схемы не открываем.
  openLink: url => {
    if (!/^https:\/\//i.test(String(url))) { toast('Ссылка не https - не открываю'); return; }
    if (inTelegram) tg.openLink(url); else window.open(url, '_blank', 'noopener');
  },
});

function render() {
  const view = stack[stack.length - 1];
  if (inTelegram) stack.length > 1 ? tg.BackButton.show() : tg.BackButton.hide();
  ({ home: viewHome, list: viewList, product: viewProduct, cart: viewCart, done: viewDone,
    sent: viewSent, mine: viewMine, info: viewInfo, pickItem: viewPickItem, picks: viewPicks, ...admin.views })[view.v](view);
  frameAll($app, img('banner.png'));
}

$app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act } = el.dataset;
  if (admin.onClick(act, el)) return;
  if (act === 'back') back();
  else if (act === 'cart') go({ v: 'cart' });
  else if (act === 'cat') { filters.brands.clear(); filters.sizes.clear(); go({ v: 'list', category: el.dataset.cat }); }
  else if (act === 'product') go({ v: 'product', key: el.dataset.key });
  else if (act === 'pick') { selectedSize = el.dataset.id; render(); }
  else if (act === 'pick-item') go({ v: 'pickItem', key: el.dataset.key });
  else if (act === 'picks') go({ v: 'picks' });
  else if (act === 'pick-size') { selectedSize = el.dataset.val; ownSize = ''; render(); }
  else if (act === 'del') { cart = cart.filter(id => id !== el.dataset.id); saveCart(); render(); }
  else if (act === 'filters') { sheetOpen = true; render(); }
  else if (act === 'close-sheet') { sheetOpen = false; render(); }
  else if (act === 'reset') { filters.brands.clear(); filters.sizes.clear(); render(); }
  else if (act === 'mine') go({ v: 'mine' });
  else if (act === 'mine-retry') { stack[stack.length - 1] = { v: 'mine' }; render(); }
  else if (act === 'info') go({ v: 'info' });
  else if (act === 'home') { stack = [{ v: 'home' }]; render(); window.scrollTo(0, 0); }
  else if (act === 'hint') { hintOpen = !hintOpen; render(); }
  else if (act === 'channel') {
    const lines = cartLines();
    go({ v: 'done', text: orderText(lines.map(({ p, v }) => ({ name: p.name, size: v.size, price: v.price }))) });
  }
  else if (act === 'open-channel') openChannel();
  else if (act === 'brand' || act === 'size') {
    const set = act === 'brand' ? filters.brands : filters.sizes;
    set.has(el.dataset.val) ? set.delete(el.dataset.val) : set.add(el.dataset.val);
    render();
  }
});
$app.addEventListener('input', e => {
  if (admin.onInput(e)) return;
  if (e.target.dataset.act === 'note') { cartNote = e.target.value; return; }
  if (e.target.dataset.act === 'own-size') {
    // Перерисовка только кнопки и выбора: поле ввода остаётся, фокус не теряется.
    ownSize = e.target.value; const pos = e.target.selectionStart; render();
    const input = $app.querySelector('.own-size'); input.focus(); input.setSelectionRange(pos, pos);
    return;
  }
  if (e.target.dataset.act !== 'search') return;
  filters.query = e.target.value;
  const view = stack[stack.length - 1];
  if (view.v === 'home' && filters.query.trim()) { stack.push({ v: 'list', category: '' }); }
  render();
  const input = $app.querySelector('.search');
  input.focus(); input.setSelectionRange(input.value.length, input.value.length);
});

async function load() {
  $app.innerHTML = '<div class="state">Загружаем каталог…</div>';
  admin.loadRole();
  try {
    // Каталог и «Можно заказать» отдаёт скрипт заказов (только открытые поля); без него - прежняя ссылка на таблицу.
    let rows;
    if (ordersEnabled()) {
      const data = await call('catalog');
      rows = [data.columns, ...data.rows];
      orderable = data.order;
    } else {
      const res = await fetch(CONFIG.sheetCsvUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`таблица ответила ${res.status}`);
      rows = parseCSV(await res.text());
    }
    const { items, errors } = rowsToItems(stubCatalogRows(rows));
    if (errors.length) console.error('Строки таблицы пропущены:', errors);
    products = buildProducts(items);
    catalogLoaded = true;
    const before = cart.length;
    cart = cart.filter(id => findVariant(id));
    if (cart.length !== before) { saveCart(); toast('Часть товаров из корзины уже продана'); }
    render();
  } catch (err) {
    console.error(err);
    $app.innerHTML = `<div class="state">Не удалось загрузить каталог<br><span class="muted">${esc(err.message)}</span><br>
      <button class="retry" id="retry">Попробовать ещё раз</button></div>`;
    document.getElementById('retry').onclick = load;
    setBottom(null);
  }
}

if (tg) {
  tg.ready(); tg.expand();
  tg.BackButton.onClick(back);
}
load();
