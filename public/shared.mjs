export const maxPhotos = 5;
export const galleryPhotoLimit = 1024 * 1024;

export const categories = {
  wheels: 'Колёса', clamps: 'Зажимы', forks: 'Вилки', decks: 'Деки',
  bars: 'Рули', grips: 'Грипсы', other: 'Комплектующие'
};
export const statuses = { available: 'В наличии', reserved: 'Бронь', sold: 'Продано' };
export const conditions = { new: 'Новое', excellent: 'Отличное', good: 'Хорошее', worn: 'Заметный износ' };
export const compatibilityFields = {
  diameter: { label: 'Диаметр колеса', unit: 'мм' },
  width: { label: 'Ширина', unit: 'мм' },
  length: { label: 'Длина', unit: 'мм' },
  compression: { label: 'Компрессия', options: ['IHC', 'HIC', 'SCS', 'ICS', 'ICS-10'] },
  axle: { label: 'Стандарт оси', options: ['8 STD', '12 STD'] }
};
export const compatibilityByCategory = {
  wheels: ['diameter', 'width'],
  forks: ['compression', 'axle'],
  decks: ['length', 'width']
};
export const compatibilityLabel = (key, value) => {
  const values = [value].flat().join(' / ').replace(/(\d)\.(?=\d)/g, '$1,');
  return values + (compatibilityFields[key].unit ? ' ' + compatibilityFields[key].unit : '');
};
export const channel = 'https://t.me/justscootershop';
export const telegramContact = 'https://t.me/Dragonnn6666';
const money = new Intl.NumberFormat('ru-RU');
export const rubles = (price) => money.format(price) + ' ₽';

export function photoCarousel(track, onChange) {
  const slides = Array.from(track.children);
  let selected = 0;

  function update(index) {
    if (index === selected) return;
    selected = index;
    onChange(index);
  }

  track.addEventListener('scroll', () => {
    const width = slides[0].getBoundingClientRect().width;
    if (!width) return;
    const index = Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / width)));
    update(index);
  }, { passive: true });

  return (index) => {
    track.scrollLeft = slides[index].offsetLeft;
    update(index);
  };
}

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
