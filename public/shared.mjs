export const maxPhotos = 5;
export const galleryPhotoLimit = 1024 * 1024;

export const categories = {
  wheels: 'Колёса', clamps: 'Зажимы', forks: 'Вилки', decks: 'Деки',
  bars: 'Рули', grips: 'Грипсы', other: 'Комплектующие'
};
export const channel = 'https://t.me/justscootershop';
const money = new Intl.NumberFormat('ru-RU');
export const rubles = (price) => money.format(price) + ' ₽';

export function node(tag, className, value) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (value != null) item.textContent = value;
  return item;
}

export async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.error || 'Не удалось выполнить запрос. Попробуйте ещё раз.'), { status: response.status, field: data.field });
  }
  return response.json();
}
