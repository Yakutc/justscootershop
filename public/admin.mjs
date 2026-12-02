import { categories, compatibilityByCategory, compatibilityFields, conditions, maxPhotos, node, request, rubles, statuses } from '/shared.mjs?handoff=1';
import { readPhoto, preparePhoto } from '/photo.mjs?handoff=1';

const $ = (id) => document.getElementById(id);
const base = location.pathname;
const login = $('login');
const publish = $('publish');
const feedback = $('feedback');
const publishFeedback = $('publish-feedback');
const listFeedback = $('list-feedback');
const password = $('password');
const panel = $('workspace');
const photoInput = $('photo');
const photoList = $('draft-photos');
const photoFeedback = $('photo-feedback');
const saveDraft = $('save-draft');
const publishButton = publish.querySelector('[type=submit]');
const draftPhotos = [];
let readingPhotos = false;
let publishing = false;
let opening = false;
let editing = null;
let page = 0;
let dirty = false;
let listingId = crypto.randomUUID();
let leaveAction;

for (const [name, options] of Object.entries({ category: categories, condition: conditions, status: statuses })) {
  for (const [value, label] of Object.entries(options)) publish.elements[name].add(new Option(label, value));
}

function renderCompatibilityInputs(values = {}) {
  const inputs = $('compatibility-inputs');
  const keys = compatibilityByCategory[publish.elements.category.value] || [];
  inputs.replaceChildren(...keys.map((key) => {
    const { label, options, unit } = compatibilityFields[key];
    if (options) {
      const field = node('fieldset', 'compatibility-checks');
      field.append(node('legend', '', label));
      for (const option of options) {
        const checkbox = node('input');
        checkbox.type = 'checkbox';
        checkbox.name = key;
        checkbox.value = option;
        checkbox.checked = Boolean(values[key]?.includes(option));
        const choice = node('label', 'compatibility-choice');
        choice.append(checkbox, option);
        field.append(choice);
      }
      return field;
    }
    const field = node('label', '', label + ', ' + unit);
    const input = node('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.name = key;
    input.maxLength = 7;
    input.value = values[key] || '';
    field.append(input);
    return field;
  }));
  $('compatibility-editor').hidden = !keys.length;
}

publish.elements.category.addEventListener('change', () => renderCompatibilityInputs());

function message(region, text = '', error = false) {
  region.textContent = text;
  region.toggleAttribute('data-error', error);
}

function show(signedIn) {
  login.hidden = signedIn;
  panel.hidden = !signedIn;
  $('logout').hidden = !signedIn;
  $('page-title').textContent = signedIn ? 'Управление магазином' : 'Вход в админку';
}

function post(action, data = {}) {
  return request(base + '/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
}

function clearErrors(form) {
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid');
    if (field.name === 'photo') field.setAttribute('aria-describedby', 'photo-format photo-feedback');
    else if (form === publish) field.removeAttribute('aria-describedby');
  }
}

function showError(form, region, issue) {
  message(region, issue.message || 'Ошибка соединения. Попробуйте ещё раз.', true);
  const field = issue.field && Array.from(form.elements).find((element) => element.name === issue.field);
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', field.name === 'photo' ? 'photo-format photo-feedback ' + region.id : region.id);
    field.focus();
  }
}

function sessionExpired() {
  show(false);
  message(feedback, dirty ? 'Сессия истекла. Войдите снова: введённые данные сохранены на этой странице.' : 'Сессия истекла. Войдите снова.', true);
  password.focus();
}

async function start() {
  try {
    const data = await request(base + '/session');
    show(data.signedIn);
    message(feedback);
    if (data.signedIn) loadList();
  } catch (issue) {
    message(feedback, issue.message || 'Не удалось проверить вход. Обновите страницу.', true);
  }
}

$('reveal').addEventListener('click', () => {
  const revealed = password.type === 'password';
  password.type = revealed ? 'text' : 'password';
  $('reveal').setAttribute('aria-pressed', String(revealed));
  $('reveal').textContent = revealed ? 'Скрыть пароль' : 'Показать пароль';
});

login.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  if (button.disabled) return;
  clearErrors(login);
  message(feedback);
  button.disabled = true;
  try {
    await post('login', { password: password.value });
    login.reset();
    show(true);
    publish.elements.title.focus();
    loadList();
  } catch (issue) {
    showError(login, feedback, issue);
  } finally { button.disabled = false; }
});

function guardLeave(action) {
  if (publishing || readingPhotos || opening) return;
  if (!dirty) return action();
  leaveAction = action;
  $('leave-confirm').showModal();
}
$('leave-confirm').addEventListener('close', () => {
  if ($('leave-confirm').returnValue === 'leave') leaveAction?.();
  $('leave-confirm').returnValue = '';
  leaveAction = undefined;
});
document.querySelectorAll('.leave, .site-header .logo').forEach((link) => {
  link.addEventListener('click', (event) => {
    if (!dirty || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    guardLeave(() => { dirty = false; location.assign(link.href); });
  });
});
window.addEventListener('beforeunload', (event) => {
  if (dirty) { event.preventDefault(); event.returnValue = ''; }
});

$('logout').addEventListener('click', () => guardLeave(async () => {
  const button = $('logout');
  if (button.disabled || publishing || readingPhotos) return;
  button.disabled = true;
  try {
    await post('logout');
    resetDraft();
    dirty = false;
    message(publishFeedback);
    show(false);
    password.focus();
  } catch (issue) {
    message(feedback, issue.message || 'Не удалось выйти. Попробуйте ещё раз.', true);
  } finally { button.disabled = false; }
}));

publish.addEventListener('input', () => { dirty = true; });

function resetDraft() {
  publish.reset();
  editing = null;
  $('editor-title').textContent = 'Новое объявление';
  $('cancel-edit').hidden = true;
  saveDraft.hidden = false;
  publishButton.textContent = 'Опубликовать';
  renderCompatibilityInputs();
  for (const { canvas } of draftPhotos) if (canvas) canvas.width = 0;
  draftPhotos.length = 0;
  renderPhotos();
  message(photoFeedback);
}

async function openDraft(id) {
  opening = true;
  publish.inert = true;
  message(listFeedback, 'Открываем объявление…');
  try {
    const item = await request(base + '/listing?id=' + encodeURIComponent(id));
    resetDraft();
    clearErrors(publish);
    message(publishFeedback);
    editing = { id, revision: item.revision };
    for (const key of ['title', 'category', 'price', 'spec', 'description', 'telegram', 'status', 'condition', 'contents']) {
      publish.elements[key].value = key === 'price' && !item.price ? '' : item[key] ?? '';
    }
    renderCompatibilityInputs(item.compatibility);
    for (const [index, src] of item.images.entries()) {
      draftPhotos.push({ index, preview: src, turns: 0, name: 'Фото ' + (index + 1), caption: item.captions[index] || '' });
    }
    renderPhotos();
    dirty = false;
    $('editor-title').textContent = 'Редактирование объявления';
    $('cancel-edit').hidden = false;
    saveDraft.hidden = true;
    publishButton.textContent = 'Сохранить изменения';
    message(listFeedback);
  } catch (issue) {
    if (issue.status === 401) sessionExpired();
    else message(listFeedback, issue.message || 'Не удалось открыть объявление.', true);
  } finally {
    opening = false;
    publish.inert = false;
  }
  if (editing?.id === id && !panel.hidden) publish.elements.title.focus();
}

$('cancel-edit').addEventListener('click', () => guardLeave(() => {
  const id = editing?.id;
  resetDraft();
  clearErrors(publish);
  message(publishFeedback);
  dirty = false;
  ($('admin-list').querySelector('[data-edit="' + CSS.escape(id || '') + '"]') || $('listing-title')).focus();
}));

function photoButton(label, title, action) {
  const button = node('button', 'button outline', label);
  button.type = 'button';
  button.setAttribute('aria-label', label + ' — ' + title);
  button.addEventListener('click', action);
  return button;
}

function renderPhotos() {
  photoList.replaceChildren(...draftPhotos.map((photo, index) => {
    const row = node('li', 'draft-photo');
    const preview = node('div', 'draft-preview');
    const image = node('img');
    image.src = photo.preview;
    image.alt = '';
    image.dataset.turn = photo.turns;
    preview.append(image);
    const body = node('div', 'draft-info');
    body.append(node('p', 'draft-name', photo.name));
    if (index === 0) body.append(node('small', 'draft-cover', 'Обложка каталога'));
    const controls = node('div', 'draft-actions');
    function rotate(direction) {
      dirty = true;
      photo.turns = (photo.turns + direction + 4) % 4;
      image.dataset.turn = photo.turns;
      message(photoFeedback, photo.name + ' · поворот ' + photo.turns * 90 + '°');
    }
    controls.append(
      photoButton('Влево', photo.name, () => rotate(-1)),
      photoButton('Вправо', photo.name, () => rotate(1))
    );
    if (index !== 0) controls.append(photoButton('На обложку', photo.name, () => {
      dirty = true;
      draftPhotos.splice(index, 1);
      draftPhotos.unshift(photo);
      renderPhotos();
      photoList.querySelector('button').focus();
      message(photoFeedback, 'Обложка — ' + photo.name);
    }));
    controls.append(photoButton('Убрать', photo.name, () => {
      if (photo.canvas) photo.canvas.width = 0;
      dirty = true;
      draftPhotos.splice(index, 1);
      renderPhotos();
      (photoList.children[Math.min(index, draftPhotos.length - 1)]?.querySelector('button') || photoInput).focus();
      message(photoFeedback, 'Убрано фото ' + photo.name);
    }));
    const label = node('label', 'draft-caption', 'Подпись к фото');
    const caption = node('input');
    caption.type = 'text';
    caption.maxLength = 140;
    caption.placeholder = 'Например, потёртости снизу';
    caption.value = photo.caption || '';
    caption.setAttribute('aria-label', 'Подпись — ' + photo.name);
    caption.addEventListener('input', () => { photo.caption = caption.value; });
    label.append(caption);
    body.append(controls, label);
    row.append(preview, body);
    return row;
  }));
}

async function addPhotos(files) {
  if (!files.length || readingPhotos || publishing || opening || $('logout').disabled) return;
  const remaining = maxPhotos - draftPhotos.length;
  const issues = [];
  if (files.length > remaining) issues.push('Лимит — ' + maxPhotos + ' фото на объявление. Уберите один из кадров, чтобы добавить новый.');
  readingPhotos = true;
  photoInput.disabled = true;
  publishButton.disabled = saveDraft.disabled = true;
  photoList.inert = true;
  $('logout').disabled = true;
  message(photoFeedback, 'Открываем фото…');
  for (const file of files.slice(0, remaining)) {
    try {
      draftPhotos.push(await readPhoto(file));
      dirty = true;
    } catch (issue) {
      issues.push(file.name + ' — ' + issue.message);
    }
  }
  renderPhotos();
  readingPhotos = false;
  photoInput.disabled = false;
  publishButton.disabled = saveDraft.disabled = false;
  photoList.inert = false;
  $('logout').disabled = false;
  message(photoFeedback, issues.join(' ') || 'Добавлено фото: ' + draftPhotos.length + ' из ' + maxPhotos, Boolean(issues.length));
}

photoInput.addEventListener('change', () => {
  const files = Array.from(photoInput.files);
  photoInput.value = '';
  addPhotos(files);
});
$('photo-drop').addEventListener('dragover', (event) => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
$('photo-drop').addEventListener('drop', (event) => {
  event.preventDefault();
  addPhotos(Array.from(event.dataTransfer.files));
});

publish.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (publishing || readingPhotos || opening || $('logout').disabled) return;
  clearErrors(publish);
  const formData = new FormData(publish);
  const values = Object.fromEntries(formData);
  delete values.photo;
  values.compatibility = {};
  for (const key of compatibilityByCategory[values.category] || []) {
    values.compatibility[key] = compatibilityFields[key].options ? formData.getAll(key) : formData.get(key)?.trim();
    delete values[key];
  }
  const editingItem = editing;
  const visibility = event.submitter?.value === 'draft' ? 'draft' : 'published';
  publishing = true;
  const controls = Array.from(publish.elements).filter((control) => !control.disabled);
  for (const control of controls) control.disabled = true;
  $('logout').disabled = true;
  publish.setAttribute('aria-busy', 'true');
  message(publishFeedback, 'Подготавливаем фото…');
  let issueToShow;
  let published = false;
  try {
    const photos = [];
    for (const photo of draftPhotos) {
      try {
        const caption = photo.caption || '';
        if (photo.index !== undefined && !photo.turns) {
          photos.push({ index: photo.index, caption });
          continue;
        }
        let source = photo;
        if (!photo.canvas) {
          const response = await fetch(photo.preview);
          if (!response.ok) throw Object.assign(new Error('Не удалось загрузить сохранённое фото.'), { status: response.status });
          const file = new File([await response.blob()], 'listing-photo', { type: response.headers.get('Content-Type') });
          source = { ...await readPhoto(file), turns: photo.turns };
        }
        try { photos.push({ data: await preparePhoto(source), caption }); }
        finally { if (source !== photo) source.canvas.width = 0; }
      } catch (issue) {
        throw Object.assign(issue, { field: 'photo' });
      }
    }
    message(publishFeedback, editingItem || visibility === 'draft' ? 'Сохраняем объявление…' : 'Публикуем объявление…');
    await post(editingItem ? 'edit' : 'publish', { ...values, photos, visibility, ...(editingItem || { id: listingId }) });
    published = true;
    listingId = crypto.randomUUID();
    resetDraft();
    dirty = false;
    if (!editingItem) page = 0;
    const success = editingItem ? 'Изменения сохранены.' : 'Объявление опубликовано. Оно уже в каталоге.';
    message(publishFeedback, visibility === 'draft' ? 'Черновик сохранён.' : success);
    await loadList();
  } catch (issue) {
    if (issue.status === 401) sessionExpired();
    else issueToShow = issue;
  } finally {
    publishing = false;
    for (const control of controls) control.disabled = false;
    $('logout').disabled = false;
    publish.removeAttribute('aria-busy');
  }
  if (issueToShow) showError(publish, publishFeedback, issueToShow);
  if (published) ($('admin-list').querySelector('[data-edit="' + CSS.escape(editingItem?.id || '') + '"]') || $('listing-title')).focus();
});

const telegramDialog = $('telegram-draft');
const telegramText = $('telegram-text');

async function openTelegramDraft(item, button) {
  button.disabled = true;
  try {
    const current = await request(base + '/listing?id=' + encodeURIComponent(item.id));
    if (!current.published) throw new Error('Сначала опубликуйте объявление.');
    const title = current.title + ' · ' + rubles(current.price);
    const condition = conditions[current.condition];
    const url = new URL('/part/' + item.id, location.origin);
    telegramText.value = [
      title,
      statuses[current.status] || statuses.available,
      condition && 'Состояние — ' + condition,
      current.contents && 'Комплект — ' + current.contents,
      current.spec,
      current.description,
      url.href,
    ].filter(Boolean).join('\n\n');
    const cover = current.images[0];
    $('telegram-cover').hidden = !cover;
    $('download-telegram').hidden = !cover;
    if (cover) {
      $('telegram-image').src = cover;
      $('download-telegram').href = cover;
    } else {
      $('telegram-image').removeAttribute('src');
      $('download-telegram').removeAttribute('href');
    }
    message($('telegram-feedback'));
    telegramDialog.showModal();
    telegramText.focus();
  } catch (issue) {
    if (issue.status === 401) sessionExpired();
    else message(listFeedback, issue.message || 'Не удалось подготовить пост.', true);
  } finally { button.disabled = false; }
}

$('copy-telegram').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(telegramText.value);
    message($('telegram-feedback'), 'Текст скопирован.');
  } catch {
    telegramText.focus();
    telegramText.select();
    message($('telegram-feedback'), 'Текст выделен. Скопируйте его с клавиатуры.', true);
  }
});

async function loadList(announcement = '', focusId = '') {
  $('admin-list').setAttribute('aria-busy', 'true');
  $('prev').disabled = $('next').disabled = true;
  message(listFeedback, 'Загружаем объявления…');
  try {
    const data = await request(base + '/list?page=' + page);
    const list = $('admin-list');
    const entries = data.items.map((item) => {
      const row = node('li');
      const info = node('span', null, item.title + ' · ' + (item.price ? rubles(item.price) : 'Цена не указана'));
      info.append(node('small', 'listing-state', item.draft ? 'Черновик' : (statuses[item.status] || statuses.available) + ' · ' + (item.published ? 'На витрине' : 'Скрыто')));
      const actions = node('div', 'listing-actions');
      const edit = node('button', 'button outline', 'Изменить');
      edit.type = 'button';
      edit.dataset.edit = item.id;
      edit.setAttribute('aria-label', 'Изменить — ' + item.title);
      edit.addEventListener('click', () => guardLeave(() => openDraft(item.id)));
      actions.append(edit);
      if (item.published) {
        const telegram = node('button', 'button outline', 'Подготовить пост');
        telegram.type = 'button';
        telegram.setAttribute('aria-label', 'Подготовить пост — ' + item.title);
        telegram.addEventListener('click', () => openTelegramDraft(item, telegram));
        actions.append(telegram);
      }
      const button = node('button', 'button outline', item.published ? 'Скрыть' : item.draft ? 'Опубликовать' : 'Вернуть');
      button.type = 'button';
      button.dataset.item = item.id;
      button.setAttribute('aria-label', button.textContent + ' — ' + item.title);
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await post(item.published ? 'hide' : 'restore', { id: item.id });
          await loadList(item.published ? 'Объявление скрыто.' : 'Объявление снова на витрине.', item.id);
        } catch (issue) {
          if (issue.status === 401) sessionExpired();
          else if (issue.field === 'price' && item.draft) {
            guardLeave(async () => {
              await openDraft(item.id);
              if (editing?.id === item.id) showError(publish, publishFeedback, issue);
            });
          } else message(listFeedback, issue.message || 'Не удалось изменить объявление.', true);
          button.disabled = false;
        }
      });
      actions.append(button);
      row.append(info, actions);
      return row;
    });
    list.replaceChildren(...entries);
    message(listFeedback, announcement || (entries.length ? '' : 'Объявлений пока нет.'));
    $('prev').hidden = page === 0;
    $('next').hidden = !data.hasNext;
    if (focusId) list.querySelector('[data-item="' + CSS.escape(focusId) + '"]')?.focus();
  } catch (issue) {
    if (issue.status === 401) sessionExpired();
    else {
      message(listFeedback, issue.message || 'Не удалось загрузить список.', true);
      const retry = node('button', 'button outline', 'Повторить загрузку');
      retry.type = 'button';
      retry.addEventListener('click', () => loadList());
      listFeedback.append(' ', retry);
    }
  } finally {
    $('admin-list').removeAttribute('aria-busy');
    $('prev').disabled = $('next').disabled = false;
  }
}
$('prev').addEventListener('click', async () => { page--; await loadList(); $('listing-title').focus(); });
$('next').addEventListener('click', async () => { page++; await loadList(); $('listing-title').focus(); });
start();
