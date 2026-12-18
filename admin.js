// Админка: вход по `me`, «Заказы», «Карточка заказа», «Новый заказ», «Подбор» (только владелец).
// Действия сервера - orders/README.md в репозитории SUPPLY. Ошибки сервера (по-английски) показываем по-русски.
import { call, ordersEnabled, stubMode } from './api.js?v=20261219000000';
import { initData } from './telegram.js?v=20261219000000';

const STATUSES = ['Новая', 'Подтверждена', 'Оплачена', 'Выкуплена', 'В пути', 'В Махачкале', 'Выдана', 'Отменена'];
const VOTES = [['да', 'Да'], ['нет', 'Нет'], ['?', 'Не знаю']];

// Ошибки сервера (orders/main.js, orders/logic.js) → понятный текст. Незнакомая - «Сервер ответил: …» целиком.
const ERRORS = [
  [/^action (\S+) is not allowed/, () => 'У вас нет прав на это действие. Проверьте свою строку в листе «Админы».'],
  [/initData signature is not valid/, () => 'Сервер не узнал вас: откройте приложение заново из Telegram.'],
  [/script lock is busy/, () => 'Сервер занят другим запросом. Попробуйте ещё раз через несколько секунд.'],
  [/status cannot go from (.+) to (.+)$/, m => `Нельзя перевести из «${m[1]}» в «${m[2]}». Обновите заказ - статус мог уже смениться.`],
  [/set the price before «Подтверждена»/, () => 'Сначала укажите цену - без неё нельзя перевести в «Подтверждена».'],
  [/has no buyer Telegram id/, () => 'У заказа нет Telegram id покупателя - бот не может ему написать. Напишите покупателю сами.'],
  [/^order (\S+) not found/, m => `Заказ № ${m[1]} не найден в листе «Заказы».`],
  [/^order (\S+): «вещи» is not (JSON|a JSON array)/, m => `В строке заказа № ${m[1]} испорчена ячейка «вещи». Исправьте её в листе «Заказы».`],
  [/^buyer is empty/, () => 'Укажите покупателя.'],
  [/telegramId must be a whole number/, () => 'Telegram id - только цифры.'],
  [/items must be a non-empty array/, () => 'Добавьте хотя бы одну вещь.'],
  [/has no catalog id: a склад order takes catalog items only/, () => 'Со склада можно взять только вещи из каталога.'],
  [/needs id, or name and size/, () => 'У вещи без каталога нужны название и размер.'],
  [/catalog has no item id (\S+)/, m => `В каталоге нет вещи с id ${m[1]}.`],
  [/catalog item (\S+) has size (.+), not (.+)$/, m => `У вещи ${m[1]} в каталоге размер ${m[2]}, а не ${m[3]}.`],
  [/catalog item (\S+) is out of stock/, m => `Вещь ${m[1]} уже продана (остаток 0).`],
  [/price «(.*)» is not a number/, m => `Цена «${m[1]}» - не число.`],
  [/unknown order type/, () => 'Выберите тип заказа: под заказ или со склада.'],
  [/no pick with ссылка Dewu/, () => 'Этой вещи уже нет в листе «Закупка». Обновите список.'],
  [/has no имя - votes are kept by name/, () => 'В листе «Админы» у вас не заполнено имя - голоса пишутся по имени.'],
  [/^no sheet «(.+?)»/, m => `В таблице нет листа «${m[1]}». Владельцу: запустите setup() в редакторе скрипта.`],
  [/has no column «(.+?)»/, m => `В таблице нет колонки «${m[1]}». Владельцу: запустите setup() в редакторе скрипта.`],
  [/script property (\S+) is not set/, m => `На сервере не задано свойство ${m[1]}.`],
  [/Failed to fetch|NetworkError|Load failed/, () => 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'],
];
export function ruError(err) {
  const text = String(err?.message ?? err);
  if (/[а-яё]/i.test(text) && !/[a-z]{4,}/.test(text.replace(/«[^»]*»/g, ''))) return text; // уже по-русски
  for (const [re, say] of ERRORS) {
    const m = text.match(re);
    if (m) return say(m);
  }
  return `Сервер ответил: ${text}`;
}

export function createAdmin(app) {
  const { esc, go, render, top, setBottom, formatPrice, formatDate, toast, products } = app;
  const state = { role: undefined, name: null, meError: '', loading: false }; // role: undefined - ещё не спросили

  // Имя для «Беру» и своих голосов - из «Админы» (отдаёт `me`), как у кнопки в группе.
  function myName() {
    if (state.name) return state.name;
    throw new Error('Сервер не назвал ваше имя из листа «Админы» - обновите приложение.');
  }

  function loadRole() {
    if (!ordersEnabled() || state.loading) return;
    // Не из Telegram (сайт в браузере) - подписи нет, значит и админки нет: сервер не спрашиваем.
    if (!stubMode && !initData()) { state.role = null; return; }
    state.loading = true; state.meError = '';
    call('me').then(d => { state.role = d.role || null; state.name = d.name || null; })
      .catch(err => { console.error(err); state.meError = ruError(err); })
      .finally(() => { state.loading = false; if (app.ready() && top().v === 'home') render(); });
  }

  // Плитка «Админка» на главной: только владельцу и менеджеру; ошибка `me` - строкой с повтором.
  function entryHtml() {
    if (state.meError) {
      return `<div class="error">Сервер заказов не ответил: ${esc(state.meError)}
        <button class="err-retry" data-act="me-retry">Повторить</button></div>`;
    }
    if (!state.role) return '';
    return `<button class="link-tile admin-tile" data-act="adm">${KEY_ICON}Админка · ${esc(state.role)}</button>`;
  }

  const isOwner = () => state.role === 'владелец';
  const tone = s => (s === 'Отменена' ? 'off' : s === 'Выдана' ? 'ok' : s === 'Новая' ? 'new' : '');
  const pill = s => `<span class="st ${tone(s)}">${esc(s)}</span>`;
  const kindText = k => (k === 'склад' ? 'со склада' : k === 'заказ' ? 'под заказ' : esc(k || ''));
  const money = v => (String(v ?? '').trim() === '' ? '' : Number.isFinite(Number(v)) ? formatPrice(Number(v)) : esc(v));
  const errBox = text => (text ? `<div class="error" role="alert">${esc(text)}</div>` : '');

  // Вкладки «Заказы | Подбор» - только у владельца.
  const tabs = active => (isOwner() ? `<div class="seg">
      <button class="${active === 'adm' ? 'on' : ''}" data-act="adm-tab" data-to="adm">Заказы</button>
      <button class="${active === 'admPicks' ? 'on' : ''}" data-act="adm-tab" data-to="admPicks">Подбор</button></div>` : '');

  // ---------- «Заказы» ----------

  function viewOrders(view) {
    view.status ??= ''; view.mine ??= false;
    setBottom('Новый заказ', () => go({ v: 'admNew', items: [] }));
    const chip = (val, label) => `<button class="chip ${view.status === val ? 'on' : ''}" data-act="adm-status"
      data-val="${esc(val)}">${esc(label)}</button>`;
    const head = `${app.backLink()}${tabs('adm')}<div class="head"><b>Заказы</b>
      <button class="chip ${view.mine ? 'on' : ''}" data-act="adm-mine">Мои</button></div>
      <div class="chips">${chip('', 'Все')}${STATUSES.map(s => chip(s, s)).join('')}</div>`;
    if (view.error) {
      app.$app.innerHTML = `${head}<div class="state">Не удалось загрузить заказы<br>
        <span class="muted">${esc(view.error)}</span><br><button class="retry" data-act="adm-reload">Попробовать ещё раз</button></div>`;
      return;
    }
    if (!view.data) {
      app.$app.innerHTML = `${head}<div class="state">Загружаем заказы…</div>`;
      load(view, () => call('admin.orders', { status: view.status || undefined, mine: view.mine || undefined }), 'data');
      return;
    }
    const { orders = [], broken = [] } = view.data;
    const brokenHtml = broken.map(b => `<div class="broken"><b>Строка заказа № ${esc(b.номер ?? '?')} не читается</b>
      <span>${esc(ruError(b.error))}</span><span class="muted">${esc(b.error)}</span></div>`).join('');
    const empty = view.status || view.mine ? 'С этим фильтром заказов нет' : 'Заказов пока нет';
    app.$app.innerHTML = `${head}${brokenHtml}
      ${orders.length ? orders.map(orderRow).join('') : `<div class="empty">${empty}</div>`}`;
  }

  function orderRow(o) {
    const items = Array.isArray(o.вещи) ? o.вещи : [];
    const who = String(o.кто ?? '').trim();
    return `<button class="order adm-row" data-act="adm-open" data-id="${esc(o.номер)}">
      <div class="order-top"><b>№ ${esc(o.номер)} · ${esc(o.покупатель || 'без имени')}</b>${pill(o.статус)}</div>
      <div class="muted">${esc(formatDate(o.дата))} · ${kindText(o.тип)}</div>
      <ul>${items.map(it => `<li>${esc(it.название || it.id)}${it.размер ? `, ${esc(it.размер)}` : ''}</li>`).join('')}</ul>
      <div class="order-foot"><span class="${who ? '' : 'warn'}">${who ? `Взял: ${esc(who)}` : 'Никто не взял'}</span>
        ${money(o.цена) ? `<b>${money(o.цена)}</b>` : '<span>без цены</span>'}</div></button>`;
  }

  // Общая загрузка: результат в view[key], ошибка - в view.error (по-русски), экран перерисовывается.
  function load(view, request, key) {
    if (view.loading) return;
    view.loading = true;
    request().then(d => { view[key] = d; }).catch(err => { console.error(err); view.error = ruError(err); })
      .finally(() => { view.loading = false; if (top() === view) render(); });
  }

  // ---------- «Карточка заказа» ----------

  function viewOrder(view) {
    setBottom(null);
    const head = `${app.backLink()}<div class="head"><b>Заказ № ${esc(view.orderId)}</b>${view.order ? pill(view.order.статус) : ''}</div>`;
    if (!view.order) {
      app.$app.innerHTML = view.error && !view.loading
        ? `${head}<div class="state">Не удалось открыть заказ<br><span class="muted">${esc(view.error)}</span><br>
          <button class="retry" data-act="adm-reload">Попробовать ещё раз</button></div>`
        : `${head}<div class="state">Загружаем заказ…</div>`;
      if (!view.error) load(view, () => call('admin.order', { orderId: view.orderId }), 'order');
      return;
    }
    const o = view.order;
    const items = Array.isArray(o.вещи) ? o.вещи : [];
    const who = String(o.кто ?? '').trim();
    const tgId = String(o.покупатель_id ?? '').trim();
    const busy = Boolean(view.busy);
    const dis = busy ? 'disabled' : '';
    const next = Array.isArray(o.next) ? o.next : [];
    const confirm = view.confirm ? `<div class="confirm">Перевести в «${esc(view.confirm)}»?
        ${view.confirm === 'Отменена' ? 'Заказ закроется.' : 'Покупателю уйдёт сообщение, если бот может ему писать.'}
        <div class="row"><button class="btn primary" data-act="adm-status-yes" ${dis}>Да, перевести</button>
        <button class="btn" data-act="adm-status-no" ${dis}>Нет</button></div></div>` : '';
    const priceResult = view.sent === undefined ? ''
      : view.sent ? '<div class="okbox">Цена отправлена покупателю в Telegram.</div>'
        : '<div class="warnbox">Telegram не доставил сообщение: покупатель не разрешил боту писать. Напишите ему сами.</div>';
    app.$app.innerHTML = `${head}
      ${errBox(view.actionError)}
      <dl class="kv box">
        <dt>Покупатель</dt><dd>${esc(o.покупатель || '-')}</dd>
        <dt>Telegram id</dt><dd>${tgId ? esc(tgId) : '<span class="warn">нет - бот не напишет</span>'}</dd>
        <dt>Тип</dt><dd>${kindText(o.тип)}</dd>
        <dt>Создан</dt><dd>${esc(formatDate(o.дата))}</dd>
        <dt>Взял</dt><dd>${who ? esc(who) : '<span class="warn">никто</span>'}</dd>
        ${o.бот_пишет === 'нет' ? '<dt>Бот</dt><dd class="warn">покупатель не разрешил боту писать</dd>' : ''}
      </dl>
      ${who ? '' : `<button class="main-btn take" data-act="adm-take" ${dis}>Беру</button>`}
      <div class="box"><h3>Вещи</h3><ul class="items">${items.map(it => `<li><span>${esc(it.название || it.id)}${it.размер
        ? `, ${esc(it.размер)}` : ''}${it.id ? ` <span class="muted">· id ${esc(it.id)}</span>` : ''}${it.ссылка
          ? ` <button class="link-btn dewu" data-act="adm-dewu" data-url="${esc(it.ссылка)}">Dewu</button>` : ''}</span><b>${money(it.цена)}</b></li>`).join('')}</ul></div>
      <div class="box"><h3>Статус</h3>
        ${next.length ? `<div class="row wrap">${next.map(s => `<button class="btn ${s === 'Отменена' ? 'danger' : 'primary'}"
          data-act="adm-status-ask" data-val="${esc(s)}" ${dis}>${esc(s)}</button>`).join('')}</div>`
          : '<p class="muted">Заказ закрыт - дальше статусов нет.</p>'}${confirm}</div>
      <div class="box"><h3>Цена, ₽</h3><div class="row">
        <input class="field" inputmode="numeric" data-act="adm-price" value="${esc(view.price ?? o.цена ?? '')}" placeholder="Например, 14500">
        <button class="btn" data-act="adm-save" data-field="цена" ${dis}>Сохранить</button></div>
        <button class="btn wide" data-act="adm-send-price" ${tgId && !busy ? '' : 'disabled'}>Отправить цену покупателю</button>
        ${tgId ? '' : '<p class="muted">Нет Telegram id - цену нужно написать покупателю самим.</p>'}${priceResult}</div>
      <div class="box"><h3>Комментарий</h3>
        <textarea class="field" rows="2" data-act="adm-comment" placeholder="Видят только админы">${esc(view.comment ?? o.комментарий ?? '')}</textarea>
        <button class="btn" data-act="adm-save" data-field="комментарий" ${dis}>Сохранить</button></div>
      <div class="box"><h3>История</h3>${historyHtml(o.history)}</div>`;
  }

  function historyHtml(rows) {
    if (!Array.isArray(rows) || !rows.length) return '<p class="muted">Изменений пока нет.</p>';
    const when = s => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s)
      : `${formatDate(s)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    return `<ol class="hist">${[...rows].reverse().map(h => `<li><span class="muted">${esc(when(h.время))} · ${esc(h.кто || '-')}</span>
      <span>${esc(h.поле)}: ${String(h.было ?? '') === '' ? '' : `${esc(h.было)} → `}<b>${esc(h.стало ?? '')}</b></span></li>`).join('')}</ol>`;
  }

  // Действие в карточке: ошибка - в рамке сверху, успех - тост и свежий заказ с историей.
  async function act(view, request, done) {
    if (view.busy) return;
    view.busy = true; view.actionError = ''; render();
    try {
      const res = await request();
      done(res);
    } catch (err) {
      console.error(err);
      view.actionError = ruError(err);
      window.scrollTo(0, 0);
    } finally {
      view.busy = false;
      if (top() === view) render();
    }
  }
  const setField = (view, field, value, msg) => act(view, () => call('admin.order.set', { orderId: view.orderId, field, value }),
    () => { toast(msg); view.order = null; view.confirm = null; view.error = ''; view.price = undefined; view.comment = undefined; });

  // ---------- «Новый заказ» ----------

  function variants() {
    return products().flatMap(p => p.variants.map(v => ({ id: v.id, size: v.size, price: v.price, name: p.name })));
  }

  function viewNew(view) {
    view.kind ??= 'заказ'; view.free ??= { name: '', size: '', price: '' };
    const all = variants();
    const kindBtn = (k, label) => `<button class="${view.kind === k ? 'on' : ''}" data-act="adm-kind" data-val="${k}">${label}</button>`;
    const itemsHtml = view.items.length ? `<ul class="items">${view.items.map((it, i) => `<li><span>${esc(it.name)}, ${esc(it.size)}
        <span class="muted">· ${it.id ? `каталог, id ${esc(it.id)}` : 'не из каталога'}</span></span>
        <b>${money(it.price)}</b><button class="del" data-act="adm-item-del" data-i="${i}" aria-label="Убрать">✕</button></li>`).join('')}</ul>`
      : '<p class="muted">Вещей пока нет - добавьте из каталога или впишите.</p>';
    app.$app.innerHTML = `${app.backLink()}<div class="head"><b>Новый заказ</b></div>
      ${errBox(view.error)}
      <div class="box form">
        <label>Покупатель<input class="field" data-act="adm-f" data-f="buyer" value="${esc(view.buyer ?? '')}"
          placeholder="Имя и откуда: @ник, Instagram…"></label>
        <label>Telegram id покупателя <span class="muted">- если есть, бот напишет ему статусы</span>
          <input class="field" inputmode="numeric" data-act="adm-f" data-f="tgId" value="${esc(view.tgId ?? '')}" placeholder="Например, 408051532"></label>
        <div class="lbl">Тип</div><div class="seg">${kindBtn('заказ', 'Под заказ')}${kindBtn('склад', 'Со склада')}</div>
      </div>
      <div class="box"><h3>Вещи</h3>${itemsHtml}
        <div class="lbl">Из каталога</div>
        <div class="row"><select class="field" data-act="adm-f" data-f="pick">
          <option value="">${all.length ? 'Выберите вещь и размер' : 'Каталог не загружен'}</option>
          ${all.map(v => `<option value="${esc(v.id)}" ${view.pick === v.id ? 'selected' : ''}>${esc(v.name)} - ${esc(v.size)} - ${esc(formatPrice(v.price))}</option>`).join('')}
        </select><button class="btn" data-act="adm-add-cat">Добавить</button></div>
        ${view.kind === 'заказ' ? `<div class="lbl">Не из каталога</div>
          <input class="field" data-act="adm-free" data-f="name" value="${esc(view.free.name)}" placeholder="Название вещи">
          <div class="row"><input class="field" data-act="adm-free" data-f="size" value="${esc(view.free.size)}" placeholder="Размер">
            <input class="field" inputmode="numeric" data-act="adm-free" data-f="price" value="${esc(view.free.price)}" placeholder="Цена, ₽">
            <button class="btn" data-act="adm-add-free">Добавить</button></div>`
          : '<p class="muted">Со склада - только вещи из каталога.</p>'}
      </div>
      <div class="box form"><label>Цена заказа, ₽ <span class="muted">- пусто: сумма цен вещей</span>
        <input class="field" inputmode="numeric" data-act="adm-f" data-f="price" value="${esc(view.price ?? '')}"></label></div>`;
    setBottom(view.busy ? 'Создаём заказ…' : 'Создать заказ', () => createOrder(view), Boolean(view.busy));
  }

  async function createOrder(view) {
    const buyer = String(view.buyer ?? '').trim();
    const tgId = String(view.tgId ?? '').trim();
    const price = String(view.price ?? '').trim();
    view.error = !buyer ? 'Укажите покупателя.'
      : tgId && !/^\d+$/.test(tgId) ? 'Telegram id - только цифры.'
        : !view.items.length ? 'Добавьте хотя бы одну вещь.'
          : view.kind === 'склад' && view.items.some(it => !it.id) ? 'Со склада можно взять только вещи из каталога - уберите остальные или выберите «Под заказ».'
            : price && !/^\d+$/.test(price) ? 'Цена - только цифры.' : '';
    if (view.error) { render(); window.scrollTo(0, 0); return; }
    view.busy = true; render();
    try {
      const order = await call('admin.order.create', {
        buyer, telegramId: tgId || undefined, kind: view.kind, price: price ? Number(price) : undefined,
        items: view.items.map(it => (it.id ? { id: it.id, size: it.size }
          : { name: it.name, size: it.size, ...(it.price === '' ? {} : { price: Number(it.price) }) })),
      });
      toast(`Заказ № ${order.номер} создан`);
      app.replaceTop({ v: 'admOrder', orderId: order.номер });
    } catch (err) {
      console.error(err);
      view.error = ruError(err);
      view.busy = false; render(); window.scrollTo(0, 0);
    }
  }

  // ---------- «Подбор» (только владелец) ----------

  function viewPicks(view) {
    setBottom(null);
    const head = `${app.backLink()}${tabs('admPicks')}<div class="head"><b>Подбор</b><span class="muted">лист «Закупка»</span></div>`;
    if (!isOwner()) {
      app.$app.innerHTML = `${head}<div class="state">«Подбор» видит только владелец.</div>`;
      return;
    }
    if (view.error) {
      app.$app.innerHTML = `${head}<div class="state">Не удалось загрузить подбор<br><span class="muted">${esc(view.error)}</span><br>
        <button class="retry" data-act="adm-reload">Попробовать ещё раз</button></div>`;
      return;
    }
    if (!view.rows) {
      app.$app.innerHTML = `${head}<div class="state">Загружаем подбор…</div>`;
      load(view, () => call('admin.picks'), 'rows');
      return;
    }
    let me = '';
    try { me = myName(); } catch { /* имя нужно только для подсветки своего голоса */ }
    app.$app.innerHTML = `${head}${errBox(view.actionError)}
      ${view.rows.length ? view.rows.map((r, i) => pickCard(r, i, me, view)).join('')
        : '<div class="empty">В «Закупке» пока пусто - выгрузите подбор с ПК кнопкой «Выгрузить в админку».</div>'}`;
  }

  function pickCard(r, i, me, view) {
    const link = String(r['ссылка Dewu'] ?? '').trim();
    const photoSrc = String(r.фото ?? '').trim().split(/\s+/)[0]; // в «фото» - ссылки через пробел, первая - главная
    const src = /^https?:\/\//.test(photoSrc) ? photoSrc : photoSrc ? `img/${photoSrc}` : '';
    const votes = String(r.кто ?? '').split(';').map(s => s.trim()).filter(Boolean);
    const mine = votes.map(v => v.split(':')).find(v => v[0].trim() === me)?.[1]?.trim();
    const yuan = [r['Китай от ¥'], r['Китай до ¥']].filter(v => String(v ?? '').trim() !== '');
    const yuanText = yuan.length === 2 && String(yuan[0]) !== String(yuan[1]) ? `¥${yuan[0]}–${yuan[1]}` : yuan.length ? `¥${yuan[0]}` : '¥ -';
    const take = String(r.брать ?? '').trim() === 'да';
    const inBot = String(r['в бота'] ?? '').trim().toLowerCase() === 'да';
    return `<div class="pick">
      <div class="ph">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}</div>
      <div class="pick-info">
        <div class="order-top"><b>${esc(pickTitle(r))}</b>
          ${take ? '<span class="st ok">Берём</span>' : ''}${inBot ? '<span class="st ok">В боте</span>' : ''}</div>
        <div class="pick-price"><b>${esc(yuanText)}</b>${r['наша цена от ₽'] ? `<span class="muted"> · наша от ${money(r['наша цена от ₽'])}</span>` : ''}</div>
        ${r.размеры ? `<div class="muted">Размеры: ${esc(r.размеры)}</div>` : ''}
        ${link ? `<button class="link-btn dewu" data-act="adm-dewu" data-url="${esc(link)}">Открыть на Dewu</button>` : '<div class="warn">Нет ссылки Dewu - голосовать нельзя</div>'}
        <div class="votes">${votes.length ? `Голоса: ${esc(votes.join('; '))}` : 'Голосов пока нет'}</div>
        <div class="seg vote">${VOTES.map(([v, label]) => `<button class="${mine === v ? 'on' : ''}" data-act="adm-vote" data-i="${i}"
          data-val="${esc(v)}" ${link && view.busy === undefined ? '' : 'disabled'}>${label}</button>`).join('')}</div>
        <button class="btn bot-btn" data-act="adm-bot" data-i="${i}" ${link && view.busy === undefined ? '' : 'disabled'}>${inBot
          ? 'Убрать из бота' : 'В бота: «Можно заказать»'}</button>
      </div></div>`;
  }

  // Название без повтора бренда: «Nike Dunk Low», а не «Nike · Nike Dunk Low».
  function pickTitle(r) {
    const brand = String(r.бренд ?? '').trim();
    const name = String(r.название ?? '').trim();
    if (!name) return brand || String(r.запрос ?? '').trim() || 'Без названия';
    return brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} · ${name}` : name;
  }

  async function vote(view, i, value) {
    if (view.busy !== undefined) return;
    view.busy = i; view.actionError = ''; render();
    try {
      view.rows[i] = await call('admin.pick.vote', { pickId: view.rows[i]['ссылка Dewu'], value });
    } catch (err) {
      console.error(err);
      view.actionError = ruError(err);
    } finally {
      view.busy = undefined;
      if (top() === view) render();
    }
  }

  // «в бота»: вещь видна покупателям в «Можно заказать» (лист «Закупка», колонка «в бота»).
  async function toBot(view, i) {
    if (view.busy !== undefined) return;
    const on = String(view.rows[i]['в бота'] ?? '').trim().toLowerCase() !== 'да';
    view.busy = i; view.actionError = ''; render();
    try {
      view.rows[i] = await call('admin.pick.bot', { pickId: view.rows[i]['ссылка Dewu'], value: on });
      toast(on ? 'Вещь в «Можно заказать»' : 'Вещь убрана из бота');
    } catch (err) {
      console.error(err);
      view.actionError = ruError(err);
    } finally {
      view.busy = undefined;
      if (top() === view) render();
    }
  }

  // ---------- нажатия и ввод ----------

  function onClick(a, el) {
    const view = top();
    if (a === 'me-retry') loadRole();
    else if (a === 'adm') go({ v: 'adm' });
    else if (a === 'adm-tab') app.replaceTop({ v: el.dataset.to });
    else if (a === 'adm-status') { view.status = el.dataset.val; view.data = null; render(); }
    else if (a === 'adm-mine') { view.mine = !view.mine; view.data = null; render(); }
    else if (a === 'adm-reload') { app.replaceTop({ ...view, error: '', data: null, order: null, rows: null, loading: false }); }
    else if (a === 'adm-open') go({ v: 'admOrder', orderId: el.dataset.id });
    else if (a === 'adm-take') {
      let name;
      try { name = myName(); } catch (err) { view.actionError = ruError(err); render(); return true; }
      setField(view, 'кто', name, 'Заказ ваш');
    }
    else if (a === 'adm-status-ask') { view.confirm = el.dataset.val; render(); }
    else if (a === 'adm-status-no') { view.confirm = null; render(); }
    else if (a === 'adm-status-yes') setField(view, 'статус', view.confirm, `Статус: ${view.confirm}`);
    else if (a === 'adm-save') {
      const field = el.dataset.field;
      const value = String((field === 'цена' ? view.price ?? view.order.цена : view.comment ?? view.order.комментарий) ?? '').trim();
      if (field === 'цена' && value !== '' && !/^\d+$/.test(value)) { view.actionError = 'Цена - только цифры, без пробелов и ₽.'; render(); return true; }
      setField(view, field, field === 'цена' && value !== '' ? Number(value) : value, field === 'цена' ? 'Цена сохранена' : 'Комментарий сохранён');
    }
    else if (a === 'adm-send-price') act(view, () => call('admin.order.price', { orderId: view.orderId }), res => { view.sent = Boolean(res.sent); });
    else if (a === 'adm-kind') { view.kind = el.dataset.val; render(); }
    else if (a === 'adm-add-cat') {
      const v = variants().find(x => x.id === view.pick);
      if (!v) { view.error = 'Выберите вещь из списка каталога.'; render(); return true; }
      view.items.push({ id: v.id, size: v.size, name: v.name, price: v.price }); view.pick = ''; view.error = ''; render();
    }
    else if (a === 'adm-add-free') {
      const f = view.free;
      if (!f.name.trim() || !f.size.trim()) { view.error = 'У вещи без каталога нужны название и размер.'; render(); return true; }
      if (f.price.trim() && !/^\d+$/.test(f.price.trim())) { view.error = 'Цена вещи - только цифры.'; render(); return true; }
      view.items.push({ name: f.name.trim(), size: f.size.trim(), price: f.price.trim() });
      view.free = { name: '', size: '', price: '' }; view.error = ''; render();
    }
    else if (a === 'adm-item-del') { view.items.splice(Number(el.dataset.i), 1); render(); }
    else if (a === 'adm-vote') vote(view, Number(el.dataset.i), el.dataset.val);
    else if (a === 'adm-bot') toBot(view, Number(el.dataset.i));
    else if (a === 'adm-dewu') app.openLink(el.dataset.url);
    else return false;
    return true;
  }

  function onInput(e) {
    const view = top();
    const { act: a, f } = e.target.dataset;
    if (a === 'adm-price') view.price = e.target.value;
    else if (a === 'adm-comment') view.comment = e.target.value;
    else if (a === 'adm-f') view[f] = e.target.value;
    else if (a === 'adm-free') view.free[f] = e.target.value;
    else return false;
    return true;
  }

  return { loadRole, entryHtml, views: { adm: viewOrders, admOrder: viewOrder, admNew: viewNew, admPicks: viewPicks }, onClick, onInput };
}

// Ключ - Lucide key-round (ISC).
const KEY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
  stroke-linejoin="round"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1
  a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/>
  <circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>`;
