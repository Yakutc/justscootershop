import { categories, maxPhotos, galleryPhotoLimit } from './public/shared.mjs';

const legacyPhotoLimit = 3 * 1024 * 1024;
const encodedLength = (bytes) => Math.ceil(bytes / 3) * 4 + 30;
export const listingBodyLimit = maxPhotos * encodedLength(galleryPhotoLimit) + 8192;
const signatures = { 'image/jpeg': [255, 216, 255], 'image/png': [137, 80, 78, 71, 13, 10, 26, 10], 'image/webp': [82, 73, 70, 70] };

export function error(status, message, field) {
  throw Object.assign(new Error(message), { status, field });
}

export function decode(value) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(value);
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function parsePhoto(value, limit) {
  if (typeof value !== 'string') error(400, 'Не удалось прочитать фото.', 'photo');
  if (value.length > encodedLength(limit)) error(413, 'Фото слишком большое. Выберите его заново.', 'photo');
  const match = value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) error(400, 'Поддерживаются JPG, PNG и WebP.', 'photo');
  const [, type, encoded] = match;
  let bytes;
  try { bytes = decode(encoded); } catch { error(400, 'Выберите корректное фото.', 'photo'); }
  const valid = signatures[type].every((byte, i) => byte === bytes[i]) &&
    (type !== 'image/webp' || [87, 69, 66, 80].every((byte, i) => byte === bytes[i + 8]));
  if (!valid || bytes.length > limit) error(400, 'Выберите корректное фото допустимого размера.', 'photo');
  return { bytes, type };
}

export function photoUrls(id, count) {
  return Array.from({ length: count }, (_, index) => '/uploads/' + id + (index ? '/' + (index + 1) : ''));
}

export function productPayload(data) {
  function field(key, label, max, required = false) {
    const value = typeof data[key] === 'string' ? data[key].trim() : '';
    if (required && !value) error(400, label, key);
    if (value.length > max) error(400, 'Максимум ' + max + ' символов.', key);
    return value;
  }
  const title = field('title', 'Введите название детали.', 100, true);
  const category = field('category', 'Выберите категорию.', 20, true);
  if (!Object.hasOwn(categories, category)) error(400, 'Выберите категорию из списка.', 'category');
  const spec = field('spec', '', 100);
  const description = field('description', 'Добавьте состояние или описание детали.', 1500, true);
  const rawPrice = field('price', 'Введите цену в рублях.', 7, true);
  if (!/^\d{1,7}$/.test(rawPrice) || Number(rawPrice) < 1) error(400, 'Укажите целую цену от 1 до 9 999 999 ₽.', 'price');
  let telegram = field('telegram', '', 200);
  if (telegram) {
    if (!/^https:\/\/t\.me\/[a-z0-9_]{5,32}(?:\/[1-9]\d{0,14})?\/?$/i.test(telegram)) error(400, 'Вставьте ссылку https://t.me/имя или https://t.me/канал/123.', 'telegram');
    telegram = telegram.replace(/\/$/, '');
  }
  const listing = { title, category, spec, description, price: Number(rawPrice), telegram };
  if (data.photos === undefined) {
    return { listing, photos: data.photo ? [parsePhoto(data.photo, legacyPhotoLimit)] : [] };
  }
  if (!Array.isArray(data.photos) || data.photos.length > maxPhotos) {
    error(400, 'Добавьте не больше ' + maxPhotos + ' фото.', 'photo');
  }
  return { listing, photos: data.photos.map((value) => parsePhoto(value, galleryPhotoLimit)) };
}
