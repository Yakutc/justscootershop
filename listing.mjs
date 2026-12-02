import { categories, compatibilityByCategory, compatibilityFields, conditions, maxPhotos, galleryPhotoLimit, statuses } from './public/shared.mjs';

const legacyPhotoLimit = 3 * 1024 * 1024;
const encodedLength = (bytes) => Math.ceil(bytes / 3) * 4 + 30;
export const listingBodyLimit = maxPhotos * encodedLength(galleryPhotoLimit) + 16384;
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

export function photoUrls(id, count, revision = 0, prefix = '/uploads/') {
  return Array.from({ length: count }, (_, index) =>
    prefix + id + (index ? '/' + (index + 1) : '') + (revision ? '?v=' + revision : ''));
}

export function publicListing(item, count) {
  const { id, title, category, price, spec, description, telegram, status = 'available',
    condition = '', contents = '', compatibility = {}, captions = [], revision = 0 } = item;
  const images = photoUrls(id, count, revision);
  return { id, title, category, price, spec, description, telegram, status, condition, contents,
    compatibility, captions, image: images[0] || '', images };
}

export function newListingVisibility(value = 'published') {
  if (!['published', 'draft', 'hidden'].includes(value)) error(400, 'Неизвестный режим публикации.');
  return { published: Number(value === 'published'), draft: value === 'draft' };
}

export function verifyListingPrice(price) {
  if (!Number.isInteger(price) || price < 1 || price > 9999999) {
    error(400, 'Укажите цену от 1 до 9 999 999 ₽ перед публикацией.', 'price');
  }
}

export function verifyRevision(input, listing) {
  if (!listing) error(404, 'Объявление не найдено.');
  if (input.revision !== (listing.revision ?? 0)) {
    error(409, 'Объявление изменилось. Скопируйте свои правки и откройте его заново.');
  }
}

function parseGallery(photos, existingCount) {
  if (!Array.isArray(photos) || photos.length > maxPhotos) {
    error(400, 'Добавьте не больше ' + maxPhotos + ' фото.', 'photo');
  }
  return photos.map((value) => {
    if (typeof value === 'string') return { ...parsePhoto(value, galleryPhotoLimit), caption: '' };
    if (!value || typeof value !== 'object') error(400, 'Не удалось прочитать фото.', 'photo');
    const caption = typeof value.caption === 'string' ? value.caption.trim() : '';
    if (caption.length > 140) error(400, 'Подпись к фото должна быть не длиннее 140 символов.', 'photo');
    if (value.data !== undefined) return { ...parsePhoto(value.data, galleryPhotoLimit), caption };
    if (!Number.isInteger(value.index) || value.index < 0 || value.index >= existingCount) {
      error(400, 'Фото объявления не найдено. Откройте объявление заново.', 'photo');
    }
    return { index: value.index, caption };
  });
}

export function productPayload(data, existingCount = 0, draft = false) {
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
  const rawPrice = field('price', 'Введите цену в рублях.', 7, !draft);
  if (!draft || rawPrice) {
    if (!/^\d{1,7}$/.test(rawPrice)) error(400, 'Укажите целую цену в рублях.', 'price');
    verifyListingPrice(Number(rawPrice));
  }
  let telegram = field('telegram', '', 200);
  if (telegram) {
    if (!/^https:\/\/t\.me\/[a-z0-9_]{5,32}(?:\/[1-9]\d{0,14})?\/?$/i.test(telegram)) error(400, 'Вставьте ссылку https://t.me/имя или https://t.me/канал/123.', 'telegram');
    telegram = telegram.replace(/\/$/, '');
  }
  const status = field('status', '', 20) || 'available';
  if (!Object.hasOwn(statuses, status)) error(400, 'Выберите статус из списка.', 'status');
  const condition = field('condition', '', 20);
  if (condition && !Object.hasOwn(conditions, condition)) error(400, 'Укажите состояние из списка.', 'condition');
  const contents = field('contents', '', 240);

  const compatibility = {};
  for (const key of compatibilityByCategory[category] || []) {
    const value = data.compatibility?.[key];
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) continue;
    const { label, options } = compatibilityFields[key];
    if (options) {
      if (!Array.isArray(value) || value.length > options.length || value.some((entry) => !options.includes(entry))) {
        error(400, 'Проверьте поле «' + label + '».', key);
      }
      compatibility[key] = options.filter((option) => value.includes(option));
    } else {
      if (typeof value !== 'string' || !/^\d{1,4}(?:[.,]\d{1,2})?$/.test(value) || Number(value.replace(',', '.')) < 1) {
        error(400, 'Укажите размер в миллиметрах.', key);
      }
      compatibility[key] = Number(value.replace(',', '.'));
    }
  }

  const listing = { title, category, spec, description, price: Number(rawPrice), telegram, status, condition, contents, compatibility };
  if (data.photos === undefined) {
    return { listing, photos: data.photo ? [parsePhoto(data.photo, legacyPhotoLimit)] : [] };
  }
  return { listing, photos: parseGallery(data.photos, existingCount) };
}
