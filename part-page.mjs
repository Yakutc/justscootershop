import { categories, statuses, conditions, compatibilityFields, compatibilityLabel, rubles, telegramContact } from './public/shared.mjs';

export const partPath = /^\/part\/([a-f0-9-]{36}|demo-[0-9]+)$/;
const partEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function partGallery(item) {
  const sources = item.images || [item.image].filter(Boolean);
  if (!sources.length) return '';
  const slides = sources.map((src, index) =>
    `<div class="gallery-slide"${index ? ' aria-hidden="true"' : ''}><img src="${partEscape(src)}" alt="${partEscape(item.title)} — фото ${index + 1}" draggable="false" ${index ? 'loading="lazy"' : 'fetchpriority="high"'}></div>`
  ).join('');
  const thumbnails = sources.map((src, index) => {
    const caption = item.captions?.[index] || '';
    const name = caption ? 'Фото ' + (index + 1) + ' — ' + caption : 'Фото ' + (index + 1);
    return `<button type="button" aria-pressed="${index === 0}" aria-label="${partEscape(name)}" data-caption="${partEscape(caption)}" data-src="${partEscape(src)}"><span>${index + 1}</span><img src="${partEscape(src)}" alt="" loading="lazy"></button>`;
  }).join('');
  const firstCaption = item.captions?.[0] || '';
  return `<section class="detail-gallery ${item.demo ? 'demo-photo' : ''}" aria-label="Фотографии детали">
    <figure class="part-figure">
      <div id="detail-media" class="detail-media${sources.length > 1 ? ' is-carousel' : ''}">${slides}</div>
      <figcaption id="gallery-caption"${firstCaption ? '' : ' hidden'}>${partEscape(firstCaption)}</figcaption>
    </figure>
    <div class="gallery-tools">
      <div id="gallery-thumbs" class="gallery-thumbs" role="group" aria-label="Снимки детали"${sources.length < 2 ? ' hidden' : ''}>${thumbnails}</div>
      <div class="gallery-actions">
        <span id="gallery-position" role="status"${sources.length < 2 ? ' hidden' : ''}>1 / ${sources.length}</span>
        <a id="gallery-full" href="${partEscape(sources[0])}" target="_blank" rel="noopener">Открыть фото</a>
      </div>
    </div>
  </section>`;
}

function partContact(item, url) {
  if (item.demo) return '<a class="button primary" href="https://t.me/justscootershop">Канал магазина</a>';
  if (item.status === 'sold') return '<a class="button outline" href="/#catalog">Посмотреть другие детали</a>';
  const text = encodeURIComponent('Привет! Хочу уточнить по детали «' + item.title + '».\n' + url);
  const post = /^https:\/\/t\.me\/[a-z0-9_]+\/[1-9]\d*$/i.test(item.telegram || '')
    ? `<a class="part-post" href="${partEscape(item.telegram)}" target="_blank" rel="noopener">Пост в Telegram</a>` : '';
  return `<a class="button primary" href="${telegramContact}?text=${text}" target="_blank" rel="noopener"><span class="icon plane" aria-hidden="true"></span>Спросить о детали</a>${post}`;
}

export function renderPart(template, item, origin) {
  if (!item) {
    return template.replace('{{metadata}}', '<title>Объявление недоступно — Just Scooter Shop</title><meta name="robots" content="noindex">')
      .replace('{{content}}', '<section class="panel part-missing"><h1 id="part-title">Объявление недоступно</h1><p>Посмотрите другие детали в каталоге.</p><a class="button primary" href="/#catalog">Перейти в каталог</a></section>');
  }
  const url = new URL('/part/' + item.id, origin).href;
  const title = partEscape(item.title + ' — Just Scooter Shop');
  const description = partEscape((item.description || '').trim().replace(/\s+/g, ' ').slice(0, 180));
  const image = item.image ? '<meta property="og:image" content="' + partEscape(new URL(item.image, origin).href) + '">' : '';
  const metadata = `<title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${partEscape(url)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${partEscape(url)}">
  ${image}${item.demo ? '<meta name="robots" content="noindex">' : ''}`;

  const specs = Object.entries(item.compatibility || {}).filter(([key]) => Object.hasOwn(compatibilityFields, key))
    .map(([key, value]) => `<div><dt>${compatibilityFields[key].label}</dt><dd>${partEscape(compatibilityLabel(key, value))}</dd></div>`);
  if (conditions[item.condition]) specs.push(`<div><dt>Состояние</dt><dd>${conditions[item.condition]}</dd></div>`);
  if (item.contents) specs.push(`<div><dt>Комплект</dt><dd>${partEscape(item.contents)}</dd></div>`);
  const status = Object.hasOwn(statuses, item.status) ? item.status : 'available';
  const gallery = partGallery(item);
  const content = `<article class="part-detail${gallery ? ' has-photos' : ''}">
    <header class="part-heading">
      <p class="item-category">${partEscape(categories[item.category])}</p>
      <h1 id="part-title">${partEscape(item.title)}</h1>
      <div class="part-price"><strong class="price">${rubles(item.price)}</strong>
        <span class="listing-badge ${item.demo ? '' : 'status-' + status}">${item.demo ? 'Пример объявления' : statuses[status]}</span></div>
    </header>
    ${gallery}
    <div class="part-info">
      ${item.spec ? '<p class="product-spec">' + partEscape(item.spec) + '</p>' : ''}
      ${specs.length ? '<dl class="part-specs">' + specs.join('') + '</dl>' : ''}
      <p class="description">${partEscape(item.description)}</p>
      <div class="part-contact">${partContact(item, url)}
        <button id="copy-part" type="button" class="button outline" hidden>Скопировать ссылку</button>
        <span id="copy-feedback" class="product-spec" role="status"></span>
      </div>
    </div>
  </article>`;
  return template.replace(/{{(metadata|content)}}/g, (_, key) => key === 'metadata' ? metadata : content);
}
