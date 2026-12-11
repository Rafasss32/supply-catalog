// Настройки магазина. Таблица открыта «всем, у кого есть ссылка - читатель».
export const CONFIG = {
  shopName: 'SUPPLY',
  sheetCsvUrl: 'https://docs.google.com/spreadsheets/d/1C4uwcLPyTKCzRvAgPpdrMePLnBaqQR_6Fj9aEw7g_R0/gviz/tq?tqx=out:csv&gid=1512740420',
  // Личные сообщения канала (официальная ссылка Telegram на direct messages канала)
  channelDirectUrl: 'https://t.me/SUPPLYMHK?direct',
  // Адрес веб-приложения Apps Script (сервер заказов). Пусто - заявка, как раньше, через сообщения канала.
  apiUrl: 'https://script.google.com/macros/s/AKfycbyi1ryMUgGsy2-0_Fg-iICCZ2crH0IUU9yRzQePwV9PDzOk-OM40_ccddirtXFTLJAb/exec',
  imgBase: 'img/',
  // publish.sh подставляет время публикации, чтобы Telegram не показывал старые фото из кэша
  version: '20261113012556',
};
