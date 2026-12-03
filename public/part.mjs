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

function showPhoto(index) {
  media.scrollLeft = slides[index].offsetLeft;
  selectPhoto(index);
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

for (const [index, button] of thumbs.entries()) button.addEventListener('click', () => showPhoto(index));
if (slides.length > 1) {
  media.addEventListener('scroll', () => {
    const width = slides[0].getBoundingClientRect().width;
    if (!width) return;
    const index = Math.max(0, Math.min(slides.length - 1, Math.round(media.scrollLeft / width)));
    if (index !== active) selectPhoto(index);
  }, { passive: true });
}
$('gallery-thumbs')?.addEventListener('keydown', (event) => {
  if (thumbs.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const next = (active + (event.key === 'ArrowLeft' ? -1 : 1) + thumbs.length) % thumbs.length;
  showPhoto(next);
  thumbs[next].focus();
});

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
