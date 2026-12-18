// Фото Dewu для «Можно заказать» в рамке, как у вещей в наличии: кадр 4:5, сверху плашка supply,
// вещь без белых полей вписана в один и тот же размер - карточки выглядят одинаково.
// Картинка собирается в canvas (CDN Poizon отдаёт фото с Access-Control-Allow-Origin: *).

const W = 640, H = 800, BANNER_H = 78, PAD = 48;
const WHITE = 235; // светлее - считается фоном
const done = new Map();    // ссылка -> blob: URL готового кадра
const pending = new Map(); // ссылка -> Promise

function load(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error(`фото не загрузилось: ${src}`));
    im.src = src;
  });
}

// Границы вещи: прямоугольник пикселей темнее фона (по уменьшенной копии - быстро).
export function contentBox(data, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 0 && (data[i] < WHITE || data[i + 1] < WHITE || data[i + 2] < WHITE)) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

let bannerPromise = null;
async function compose(src, bannerSrc) {
  bannerPromise ??= load(bannerSrc);
  const [im, banner] = await Promise.all([load(src), bannerPromise]);
  const sw = 160, sh = Math.max(1, Math.round(im.naturalHeight * sw / im.naturalWidth));
  const probe = document.createElement('canvas');
  probe.width = sw; probe.height = sh;
  const pc = probe.getContext('2d', { willReadFrequently: true });
  pc.drawImage(im, 0, 0, sw, sh);
  const b = contentBox(pc.getImageData(0, 0, sw, sh).data, sw, sh);
  const k = im.naturalWidth / sw;
  const box = { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k };
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const c = out.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  const aw = W - 2 * PAD, ah = H - BANNER_H - 2 * PAD;
  const s = Math.min(aw / box.w, ah / box.h);
  const dw = box.w * s, dh = box.h * s;
  c.drawImage(im, box.x, box.y, box.w, box.h, (W - dw) / 2, BANNER_H + PAD + (ah - dh) / 2, dw, dh);
  c.drawImage(banner, 0, 0, W, BANNER_H);
  const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error(`кадр не собрался: ${src}`);
  return URL.createObjectURL(blob);
}

export const framed = src => done.get(src);

// Все <img data-frame="ссылка"> внутри root получают готовый кадр. Не вышло - видно исходное фото
// целиком (класс raw) и ошибка в консоли: покупатель хотя бы видит вещь.
export function frameAll(root, bannerSrc) {
  for (const el of root.querySelectorAll('img[data-frame]')) {
    const src = el.dataset.frame;
    if (done.has(src)) { el.src = done.get(src); continue; }
    if (!pending.has(src)) {
      pending.set(src, compose(src, bannerSrc).then(url => { done.set(src, url); return url; }));
    }
    pending.get(src).then(url => { if (el.dataset.frame === src) el.src = url; }, err => {
      console.error(err);
      el.classList.add('raw'); el.src = src;
    });
  }
}
