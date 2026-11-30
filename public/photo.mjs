import { galleryPhotoLimit } from './shared.mjs?gallery=1';

export const sourcePhotoLimitMB = 25;
const sourceTypes = /^image\/(?:jpeg|png|webp|avif|heic|heif)$/i;
const sourceExtensions = /\.(?:jpe?g|png|webp|avif|heic|heif)$/i;

function frame(image, limit, turns = 0) {
  const scale = Math.min(1, limit / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const rotated = turns % 2 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = rotated ? height : width;
  canvas.height = rotated ? width : height;
  const context = canvas.getContext('2d');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(turns * Math.PI / 2);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  return canvas;
}

export async function readPhoto(file) {
  if (!file.size || !(sourceTypes.test(file.type) || (!file.type && sourceExtensions.test(file.name)))) {
    throw new Error('Выберите JPG, PNG, WebP, AVIF или HEIC.');
  }
  if (file.size > sourcePhotoLimitMB * 1024 * 1024) throw new Error('Максимальный размер файла — ' + sourcePhotoLimitMB + ' МБ.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const canvas = frame(image, 1800);
    const thumbnail = frame(canvas, 192);
    return { name: file.name, canvas, preview: thumbnail.toDataURL('image/webp', .82), turns: 0 };
  } catch {
    throw new Error('Не удалось открыть фото. Попробуйте сохранить его в JPG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function blobFor(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function preparePhoto({ canvas, turns }) {
  for (const [size, quality] of [[1800, .88], [1800, .76], [1400, .8], [1000, .76]]) {
    const output = frame(canvas, size, turns);
    let blob = await blobFor(output, 'image/webp', quality);
    if (blob?.type !== 'image/webp') blob = await blobFor(output, 'image/jpeg', quality);
    output.width = 0;
    if (blob && blob.size <= galleryPhotoLimit) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Не удалось прочитать подготовленное фото.'));
        reader.readAsDataURL(blob);
      });
    }
  }
  throw new Error('Не удалось подготовить фото. Выберите файл меньшего размера.');
}
