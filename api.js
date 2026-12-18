// Запросы к серверу заказов (Apps Script в таблице каталога).
// POST text/plain - без предзапроса CORS; ответ { ok:true, data } или { ok:false, error }.
import { CONFIG } from './config.js?v=20261218210000';
import { initData } from './telegram.js?v=20261218210000';
import { parseCSV } from './catalog.js?v=20261218210000';

// Заглушка для проверки в браузере: только на localhost и только с ?stub=1 (список заказов)
// или ?stub=empty (заказов нет). На сайте магазина stubMode всегда null.
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
export const stubMode = LOCAL_HOSTS.includes(location.hostname)
  ? new URLSearchParams(location.search).get('stub') : null;

// Заказы через приложение включены, когда задан адрес сервера (или работает заглушка).
export const ordersEnabled = () => Boolean(CONFIG.apiUrl || stubMode);

export async function call(action, params = {}) {
  if (stubMode) return stubCall(action, params);
  if (!CONFIG.apiUrl) throw new Error('Не задан адрес сервера заказов (CONFIG.apiUrl)');
  const res = await fetch(CONFIG.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ action, initData: initData(), ...params }),
  });
  if (!res.ok) throw new Error(`Сервер заказов ответил ${res.status}`);
  let body;
  try { body = await res.json(); } catch { throw new Error('Сервер заказов ответил не JSON'); }
  if (!body.ok) throw new Error(body.error || 'Сервер заказов вернул ошибку без текста');
  return body.data;
}

// ---------- заглушка (только localhost) ----------

const STUB_ORDERS = [
  { номер: 12, дата: '2026-12-06T14:20:00+03:00', тип: 'склад', статус: 'Оплачена', цена: 19990,
    вещи: [{ id: '11', размер: '44.5 EU', название: "Кроссовки NOCTA x Nike Air Force 1 'Certified Lover Boy'", цена: 19990 }] },
  { номер: 9, дата: '2026-11-28T11:05:00+03:00', тип: 'заказ', статус: 'В пути', цена: 12400,
    вещи: [{ id: '', размер: 'M', название: 'Худи Stussy Basic', цена: 12400 }] },
  { номер: 4, дата: '2026-11-15T19:40:00+03:00', тип: 'склад', статус: 'Отменена', цена: 3500,
    вещи: [{ id: '14', размер: 'L', название: "Футболка Supply & Demand Co. 'Space Jam'", цена: 3500 }] },
];

async function stubCall(action, params) {
  await new Promise(r => setTimeout(r, 400));
  // ?fail=<действие> - это действие отвечает ошибкой сервера (для экрана ошибки).
  if (STUB_PARAMS.get('fail') === action) throw new Error('script lock is busy for 10000 ms, try again');
  if (action === 'orders.mine') return stubMode === 'empty' ? [] : STUB_ORDERS;
  if (action === 'catalog') return stubCatalog();
  if (action === 'order.create') {
    if (!params.items?.length) throw new Error('Пустая заявка');
    const kind = params.items[0].pick ? 'заказ' : 'склад';
    return { номер: kind === 'заказ' ? 14 : 13, дата: new Date().toISOString(), тип: kind, статус: 'Новая', вещи: params.items };
  }
  if (action === 'me') return { role: STUB_ROLE, name: STUB_ROLE ? 'Safar' : null };
  if (action.startsWith('admin.')) {
    if (!STUB_ROLE || (action.startsWith('admin.pick') && STUB_ROLE !== 'владелец')) throw new Error(`action ${action} is not allowed`);
    return stubAdmin(action, params);
  }
  throw new Error(`Заглушка не знает действие ${action}`);
}

// ---------- заглушка админки: роль из ?role= (владелец по умолчанию, менеджер, нет) ----------

const STUB_PARAMS = new URLSearchParams(location.search);
const STUB_ROLE = (r => (r === 'менеджер' ? 'менеджер' : r === 'нет' ? null : 'владелец'))(STUB_PARAMS.get('role'));
const STUB_ME = 'Safar';
// Цепочки статусов и «Отменена» - как в orders/logic.js.
const STUB_CHAINS = {
  заказ: ['Новая', 'Подтверждена', 'Оплачена', 'Выкуплена', 'В пути', 'В Махачкале', 'Выдана'],
  склад: ['Новая', 'Оплачена', 'В пути', 'Выдана'],
};
const STUB_CANCEL = { заказ: ['Новая', 'Подтверждена', 'Оплачена'], склад: ['Новая', 'Оплачена'] };
const stubNext = (kind, from) => {
  const chain = STUB_CHAINS[kind];
  const i = chain.indexOf(from);
  return [...(i >= 0 && i + 1 < chain.length ? [chain[i + 1]] : []), ...(STUB_CANCEL[kind].includes(from) ? ['Отменена'] : [])];
};

const stubAdminOrders = [
  { номер: 15, дата: '2026-12-07T10:12:00+03:00', покупатель_id: 512340001, покупатель: 'Амина @amina_m', тип: 'склад',
    статус: 'Новая', цена: 19990, кто: '', комментарий: 'Можно забрать в субботу?', бот_пишет: '',
    вещи: [{ id: '11', размер: '44.5 EU', название: "Кроссовки NOCTA x Nike Air Force 1 'Certified Lover Boy'", цена: 19990 }] },
  { номер: 14, дата: '2026-12-06T21:40:00+03:00', покупатель_id: 512340002, покупатель: 'Руслан', тип: 'заказ',
    статус: 'Новая', цена: '', кто: 'Safar', комментарий: '', бот_пишет: '',
    вещи: [{ id: '', размер: 'L', название: 'Худи Stussy 8 Ball', цена: '' }] },
  { номер: 12, дата: '2026-12-06T14:20:00+03:00', покупатель_id: 512340003, покупатель: 'Магомед @mag05', тип: 'заказ',
    статус: 'Подтверждена', цена: 14500, кто: 'Safar', комментарий: 'Ждёт оплату до вечера', бот_пишет: '',
    вещи: [{ id: '', размер: '42 EU', название: 'New Balance 530 White Silver', цена: 14500 }] },
  { номер: 10, дата: '2026-12-02T12:00:00+03:00', покупатель_id: '', покупатель: 'Из Instagram: Заира', тип: 'заказ',
    статус: 'Оплачена', цена: 9800, кто: 'Ислам', комментарий: '', бот_пишет: '',
    вещи: [{ id: '', размер: 'M', название: 'Футболка Carhartt WIP Script', цена: 9800 }] },
  { номер: 9, дата: '2026-11-28T11:05:00+03:00', покупатель_id: 512340004, покупатель: 'Ахмед', тип: 'заказ',
    статус: 'В пути', цена: 12400, кто: 'Ислам', комментарий: '', бот_пишет: 'нет',
    вещи: [{ id: '', размер: 'M', название: 'Худи Stussy Basic', цена: 12400 }] },
  { номер: 4, дата: '2026-11-15T19:40:00+03:00', покупатель_id: 512340005, покупатель: 'Тимур', тип: 'склад',
    статус: 'Отменена', цена: 3500, кто: 'Safar', комментарий: 'Передумал', бот_пишет: '',
    вещи: [{ id: '14', размер: 'L', название: "Футболка Supply & Demand Co. 'Space Jam'", цена: 3500 }] },
];
const stubBroken = [{ номер: 11, error: 'order 11: «вещи» is not JSON: [{"id":"7","размер":"M"' }];
const stubHistory = {
  15: [{ время: '2026-12-07T10:12:00+03:00', кто: 'Амина @amina_m', поле: 'статус', было: '', стало: 'Новая' }],
  12: [
    { время: '2026-12-06T14:20:00+03:00', кто: 'Safar', поле: 'статус', было: '', стало: 'Новая' },
    { время: '2026-12-06T14:31:00+03:00', кто: 'Safar', поле: 'кто', было: '', стало: 'Safar' },
    { время: '2026-12-06T15:02:00+03:00', кто: 'Safar', поле: 'цена', было: '', стало: '14500' },
    { время: '2026-12-06T15:03:00+03:00', кто: 'Safar', поле: 'статус', было: 'Новая', стало: 'Подтверждена' },
  ],
};
const stubOut = o => ({ ...o, next: stubNext(o.тип, o.статус) });
const stubFind = id => {
  const o = stubAdminOrders.find(x => String(x.номер) === String(id));
  if (!o) throw new Error(`order ${id} not found`);
  return o;
};

const STUB_PICKS = [
  { брать: 'да', кто: 'Safar: да; Ислам: да', бренд: 'Nike', название: 'Nike Dunk Low Retro Panda', категория: 'обувь',
    продано: '12万+', 'Китай от ¥': '549', 'Китай до ¥': '699', 'наша цена от ₽': '13900', размеры: '40–45',
    'ссылка Dewu': 'https://dw4.co/t/A/1aBcD', фото: 'https://cdn-img.thepoizon.ru/pro-img/origin-img/20250303/93a2ee7e681d4013b978ee4a67d9240d.jpg post11-2.jpg', 'в бота': 'да' },
  { брать: '', кто: 'Safar: ?', бренд: 'Stussy', название: 'Stussy 8 Ball Hoodie', категория: 'толстовки',
    продано: '3万+', 'Китай от ¥': '689', 'Китай до ¥': '689', 'наша цена от ₽': '16500', размеры: 'S–XL',
    'ссылка Dewu': 'https://dw4.co/t/A/2eFgH', фото: 'post16-1.jpg', 'в бота': '' },
  { брать: '', кто: '', бренд: 'Carhartt WIP', название: 'Carhartt WIP Script Tee', категория: 'футболки',
    продано: '8000+', 'Китай от ¥': '259', 'Китай до ¥': '299', 'наша цена от ₽': '7400', размеры: 'M–XXL',
    'ссылка Dewu': 'https://dw4.co/t/A/3iJkL', фото: 'post18-1.jpg' },
];

function stubAdmin(action, params) {
  if (action === 'admin.orders') {
    const list = stubAdminOrders.filter(o => (!params.status || o.статус === params.status) && (!params.mine || o.кто === STUB_ME));
    return { orders: list.map(stubOut), broken: params.status || params.mine ? [] : stubBroken };
  }
  if (action === 'admin.order') {
    const o = stubFind(params.orderId);
    return { ...stubOut(o), history: stubHistory[o.номер] || [] };
  }
  if (action === 'admin.order.set') {
    const o = stubFind(params.orderId);
    const was = o[params.field];
    if (params.field === 'статус') {
      if (!stubNext(o.тип, o.статус).includes(params.value)) throw new Error(`order ${o.номер}: status cannot go from ${o.статус} to ${params.value}`);
      if (params.value === 'Подтверждена' && String(o.цена).trim() === '') throw new Error(`order ${o.номер}: set the price before «Подтверждена»`);
    }
    o[params.field] = params.value;
    (stubHistory[o.номер] ||= []).push({ время: new Date().toISOString(), кто: STUB_ME, поле: params.field, было: was, стало: params.value });
    return stubOut(o);
  }
  if (action === 'admin.order.price') {
    const o = stubFind(params.orderId);
    if (String(o.покупатель_id).trim() === '') throw new Error(`order ${o.номер} has no buyer Telegram id`);
    return { sent: o.бот_пишет !== 'нет' };
  }
  if (action === 'admin.order.create') {
    if (!String(params.buyer || '').trim()) throw new Error('buyer is empty');
    if (!params.items?.length) throw new Error('items must be a non-empty array');
    const вещи = params.items.map((it, n) => {
      if (it.id) return { id: it.id, размер: it.size, название: it.name || "Вещь из каталога", цена: it.price ?? '' };
      if (params.kind === 'склад') throw new Error(`item ${n + 1} «${it.name}» has no catalog id: a склад order takes catalog items only`);
      if (!it.name || !it.size) throw new Error(`item ${n + 1} needs id, or name and size`);
      return { id: '', размер: it.size, название: it.name, цена: it.price ?? '' };
    });
    const sum = вещи.every(v => v.цена !== '') ? вещи.reduce((s, v) => s + Number(v.цена), 0) : '';
    const o = { номер: Math.max(...stubAdminOrders.map(x => x.номер)) + 1, дата: new Date().toISOString(),
      покупатель_id: params.telegramId || '', покупатель: params.buyer, тип: params.kind, статус: 'Новая',
      цена: params.price ?? sum, кто: '', комментарий: '', бот_пишет: '', вещи };
    stubAdminOrders.unshift(o);
    stubHistory[o.номер] = [{ время: o.дата, кто: STUB_ME, поле: 'статус', было: '', стало: 'Новая' }];
    return stubOut(o);
  }
  if (action === 'admin.picks') return stubMode === 'empty' ? [] : STUB_PICKS;
  if (action === 'admin.pick.bot') {
    const row = STUB_PICKS.find(r => r['ссылка Dewu'] === params.pickId);
    if (!row) throw new Error(`no pick with ссылка Dewu ${params.pickId}`);
    row['в бота'] = params.value ? 'да' : '';
    return row;
  }
  if (action === 'admin.pick.vote') {
    const row = STUB_PICKS.find(r => r['ссылка Dewu'] === params.pickId);
    if (!row) throw new Error(`no pick with ссылка Dewu ${params.pickId}`);
    const votes = row.кто ? row.кто.split(';').map(p => p.trim().split(':').map(s => s.trim())) : [];
    const mine = votes.find(v => v[0] === STUB_ME);
    if (mine) mine[1] = params.value; else votes.push([STUB_ME, params.value]);
    row.кто = votes.map(v => `${v[0]}: ${v[1]}`).join('; ');
    row.брать = ['Safar', 'Ислам'].every(n => votes.some(v => v[0] === n && v[1] === 'да')) ? 'да' : '';
    return row;
  }
  throw new Error(`Заглушка не знает действие ${action}`);
}

// Каталог заглушки: строки - из открытой ссылки на таблицу (только для проверки на localhost),
// «Можно заказать» - вещи STUB_PICKS с «в бота» = да, как их отдаёт скрипт (без юаней и ссылок).
async function stubCatalog() {
  const res = await fetch(CONFIG.sheetCsvUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`таблица ответила ${res.status}`);
  const [columns, ...rows] = parseCSV(await res.text());
  const order = stubMode === 'empty' ? [] : STUB_PICKS.filter(r => r['в бота'] === 'да').map((r, i) => ({
    id: `pstub${i}`, бренд: r.бренд, название: r.название, категория: r.категория, фото: r.фото.split(/\s+/).filter(Boolean),
    размеры: i ? [] : ['40', '41', '42', '42.5', '43', '44'] }));
  return { columns: columns.map(c => c.trim().toLowerCase()), rows, order };
}

// Каталог в заглушке: если в таблице ещё нет колонки «хит», отмечает хитами первые три товара.
export function stubCatalogRows(rows) {
  if (!stubMode || rows[0].some(h => h.trim().toLowerCase() === 'хит')) return rows;
  const nameCol = rows[0].findIndex(h => h.trim().toLowerCase() === 'название');
  const hits = new Set(rows.slice(1).map(r => r[nameCol]).filter((n, i, a) => a.indexOf(n) === i).slice(0, 3));
  return [[...rows[0], 'хит'], ...rows.slice(1).map(r => [...r, hits.has(r[nameCol]) ? 'да' : ''])];
}
