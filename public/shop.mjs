import { categories, channel, node, request, rubles } from './shared.mjs';

const $ = (id) => document.getElementById(id);
const query = $('query');
const sort = $('sort');
const filters = $('filters');
const products = $('products');
const dialog = $('details');
const perPage = 12;
let items = [];
let limit = perPage;
let ready = false;
let composing = false;
let category = '';

function readFilters() {
  const params = new URLSearchParams(location.search);
  category = Object.hasOwn(categories, params.get('category')) ? params.get('category') : '';
  sort.value = ['recent', 'low', 'high'].includes(params.get('sort')) ? params.get('sort') : 'recent';
  query.value = (params.get('q') || '').slice(0, 100);
}

function commitFilters() {
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (query.value.trim()) params.set('q', query.value.trim());
  if (sort.value !== 'recent') params.set('sort', sort.value);
  history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
  limit = perPage;
  render();
}

function media(item) {
  if (!item.image) return node('span', 'image-placeholder', 'Фото пока нет');
  const img = node('img');
  img.src = item.image;
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => img.replaceWith(node('span', 'image-placeholder', 'Фото недоступно'));
  return img;
}

function details(item) {
  $('detail-media').replaceChildren(media(item));
  $('detail-title').textContent = item.title;
  $('detail-category').textContent = categories[item.category] + (item.demo ? ' · Пример' : '');
  $('detail-price').textContent = rubles(item.price);
  $('detail-spec').textContent = item.spec;
  $('detail-description').textContent = item.demo ? item.description + ' Это пример оформления объявления.' : item.description;
  $('detail-link').href = item.telegram || (item.demo ? channel : 'https://t.me/JSS_Admin');
  $('detail-action').textContent = item.telegram ? 'Открыть в Telegram' : item.demo ? 'Канал магазина' : 'Написать администратору';
  dialog.showModal();
}

function card(item) {
  const article = node('article', 'product');
  const cover = node('div', 'product-cover');
  cover.append(media(item));
  const body = node('div', 'product-body');
  body.append(node('p', 'item-category', categories[item.category]), node('h3', '', item.title), node('p', 'product-spec', item.spec));
  const bottom = node('div', 'product-bottom');
  const button = node('button', 'button outline card-action', 'Подробнее');
  button.type = 'button';
  button.setAttribute('aria-label', 'Подробнее — ' + item.title);
  button.addEventListener('click', () => details(item));
  bottom.append(node('strong', 'price', rubles(item.price)), button);
  body.append(bottom);
  article.append(cover, body);
  return article;
}

function render() {
  $('clear').hidden = !query.value;
  for (const button of filters.children) button.setAttribute('aria-pressed', String(button.dataset.category === category));
  if (!ready) return;
  const terms = query.value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е').split(/\s+/).filter(Boolean);
  const matching = items.filter((item) => {
    if (category && item.category !== category) return false;
    const searchable = [item.title, item.spec, categories[item.category]].join(' ').toLocaleLowerCase('ru').replaceAll('ё', 'е');
    return terms.every((term) => searchable.includes(term));
  });
  if (sort.value === 'low') matching.sort((a, b) => a.price - b.price);
  if (sort.value === 'high') matching.sort((a, b) => b.price - a.price);
  products.replaceChildren(...matching.slice(0, limit).map(card));
  const count = matching.length;
  const noun = {one: 'объявление', few: 'объявления', many: 'объявлений', other: 'объявления'}[new Intl.PluralRules('ru').select(count)];
  $('status').textContent = count ? count + ' ' + noun : items.length ? 'Ничего не найдено. Измените запрос или категорию.' : 'Объявления скоро появятся.';
  $('more').hidden = count <= limit;
}

async function load() {
  $('retry').hidden = true;
  $('status').textContent = 'Загружаем каталог…';
  try {
    const data = await request('/api/products');
    items = data.items;
    if (data.demo) $('catalog-caption').textContent = 'Демонстрационные объявления';
    renderFilters();
    ready = true;
    render();
  } catch {
    $('status').textContent = 'Не удалось загрузить каталог.';
    $('retry').hidden = false;
  }
}

function renderFilters() {
  const listed = new Set(items.map((item) => item.category));
  filters.replaceChildren();
  for (const [key, label] of [['', 'Все детали'], ...Object.entries(categories).filter(([id]) => listed.has(id) || id === category)]) {
    const button = node('button', 'filter', label);
    button.type = 'button';
    button.dataset.category = key;
    button.addEventListener('click', () => {
      category = key;
      commitFilters();
    });
    filters.append(button);
  }
}

readFilters();
renderFilters();
render();
load();
query.addEventListener('compositionstart', () => { composing = true; });
query.addEventListener('compositionend', () => { composing = false; commitFilters(); });
query.addEventListener('input', () => { if (!composing) commitFilters(); });
$('clear').addEventListener('click', () => { query.value = ''; commitFilters(); query.focus(); });
$('retry').addEventListener('click', load);
sort.addEventListener('change', commitFilters);
$('more').addEventListener('click', () => {
  const firstNew = limit;
  limit += perPage;
  render();
  products.children[firstNew]?.querySelector('button').focus();
});
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
window.addEventListener('popstate', () => { readFilters(); renderFilters(); render(); });

const specimens = {
  wheels: ['Root Industries', 'Lotus', '110 × 24 мм', 'wheel', 'Пара колёс'],
  decks: ['Ethic DTC', 'Erawan V2', '8 STD', 'deck', 'Дека'],
  forks: ['Ethic DTC', 'Legion V2', 'IHC · 8 STD', 'fork', 'Вилка'],
  clamps: ['Root Industries', 'AIR SCS', 'SCS · 4 болта', 'clamp', 'Зажим'],
};

for (const button of document.querySelectorAll('[data-part]')) {
  button.addEventListener('click', () => {
    const [brand, model, spec, file, label] = specimens[button.dataset.part];
    const photo = $('specimen-photo');
    photo.src = '/media/' + file + '.webp';
    photo.alt = [label, brand, model].join(' ');
    $('specimen-series').textContent = brand;
    $('specimen-model').textContent = model;
    $('specimen-spec').textContent = spec;
    $('specimen-announcement').textContent = [brand, model, spec].join(', ');
    for (const other of button.parentElement.children) {
      other.setAttribute('aria-pressed', String(other === button));
    }
  });
}
