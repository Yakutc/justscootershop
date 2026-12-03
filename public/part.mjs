import { photoCarousel } from './shared.mjs?catalog-swipe=1';

const $ = (id) => document.getElementById(id);
const thumbs = Array.from($('gallery-thumbs')?.children || []);
const media = $('detail-media');
const slides = Array.from(media?.children || []);
let active = 0;

function selectPhoto(index) {
  const target = thumbs[index];
  const { caption, src } = target.dataset;
  active = index;
  $('gallery-full').href = src;
  $('gallery-caption').textContent = caption;
  $('gallery-caption').hidden = !caption;
  $('gallery-position').textContent = (index + 1) + ' / ' + thumbs.length;
  for (const [position, button] of thumbs.entries()) {
    const selected = index === position;
    button.setAttribute('aria-pressed', String(selected));
    if (selected) slides[position].removeAttribute('aria-hidden');
    else slides[position].setAttribute('aria-hidden', 'true');
  }
}

for (const slide of slides) {
  const image = slide.querySelector('img');
  function showUnavailable() {
    const fallback = document.createElement('p');
    fallback.className = 'image-placeholder';
    fallback.textContent = 'Фото недоступно';
    image.replaceWith(fallback);
  }
  if (image.complete && !image.naturalWidth) showUnavailable();
  else image.addEventListener('error', showUnavailable, { once: true });
}

if (slides.length > 1) {
  const showPhoto = photoCarousel(media, selectPhoto);
  for (const [index, button] of thumbs.entries()) button.addEventListener('click', () => showPhoto(index));
  $('gallery-thumbs').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = (active + (event.key === 'ArrowLeft' ? -1 : 1) + thumbs.length) % thumbs.length;
    showPhoto(next);
    thumbs[next].focus();
  });
}

const copy = $('copy-part');
if (copy && navigator.clipboard) {
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(document.querySelector('link[rel=canonical]').href);
      $('copy-feedback').textContent = 'Ссылка скопирована.';
    } catch {
      $('copy-feedback').textContent = 'Скопируйте ссылку из адресной строки.';
    }
  });
}
