// Подпись Telegram (initData) для сервера заказов.
// Обычно её отдаёт скрипт telegram.org/js/telegram-web-app.js, но где telegram.org недоступен
// (сеть блокирует, а приложение Telegram ходит через прокси), скрипт не загружается.
// Тогда берём ту же строку из адреса: Telegram открывает страницу с #tgWebAppData=<initData>.

const fromHash = (() => {
  const params = new URLSearchParams(location.hash.slice(1));
  return params.get('tgWebAppData') || '';
})();

export function initData() {
  return window.Telegram?.WebApp?.initData || fromHash;
}
