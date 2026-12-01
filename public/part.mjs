const $ = (id) => document.getElementById(id);
const thumbs = Array.from($('gallery-thumbs')?.children || []);
let active = 0;

function showPhoto(index) {
  const target = thumbs[index];
  const { caption, src } = target.dataset;
  active = index;
  const image = document.createElement('img');
  image.alt = $('part-title').textContent + ' — фото ' + (index + 1);
  image.src = src;
  image.addEventListener('error', () => {
    const fallback = document.createElement('p');
    fallback.className = 'image-placeholder';
    fallback.textContent = 'Фото недоступно';
    image.replaceWith(fallback);
  });
  $('detail-media').replaceChildren(image);
  $('gallery-full').href = src;
  $('gallery-caption').textContent = caption;
  $('gallery-caption').hidden = !caption;
  $('gallery-position').textContent = (index + 1) + ' / ' + thumbs.length;
  for (const [position, button] of thumbs.entries()) button.setAttribute('aria-pressed', String(index === position));
}

for (const [index, button] of thumbs.entries()) button.addEventListener('click', () => showPhoto(index));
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
