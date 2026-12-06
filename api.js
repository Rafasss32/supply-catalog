// Запросы к серверу заказов (Apps Script в таблице каталога).
// POST text/plain — без предзапроса CORS; ответ { ok:true, data } или { ok:false, error }.
import { CONFIG } from './config.js?v=20261113012556';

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
    body: JSON.stringify({ action, initData: window.Telegram?.WebApp?.initData || '', ...params }),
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
  if (action === 'orders.mine') return stubMode === 'empty' ? [] : STUB_ORDERS;
  if (action === 'order.create') {
    if (!params.items?.length) throw new Error('Пустая заявка');
    return { номер: 13, дата: new Date().toISOString(), тип: 'склад', статус: 'Новая', вещи: params.items };
  }
  throw new Error(`Заглушка не знает действие ${action}`);
}

// Каталог в заглушке: если в таблице ещё нет колонки «хит», отмечает хитами первые три товара.
export function stubCatalogRows(rows) {
  if (!stubMode || rows[0].some(h => h.trim().toLowerCase() === 'хит')) return rows;
  const nameCol = rows[0].findIndex(h => h.trim().toLowerCase() === 'название');
  const hits = new Set(rows.slice(1).map(r => r[nameCol]).filter((n, i, a) => a.indexOf(n) === i).slice(0, 3));
  return [[...rows[0], 'хит'], ...rows.slice(1).map(r => [...r, hits.has(r[nameCol]) ? 'да' : ''])];
}
