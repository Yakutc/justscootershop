import { categories, node, request, rubles } from '/shared.mjs';

const $ = (id) => document.getElementById(id);
const base = location.pathname;
const login = $('login');
const publish = $('publish');
const feedback = $('feedback');
const publishFeedback = $('publish-feedback');
const listFeedback = $('list-feedback');
const password = $('password');
const panel = $('workspace');
let page = 0;
let dirty = false;
let listingId = crypto.randomUUID();
let leaveAction;

for (const [value, label] of Object.entries(categories)) publish.elements.category.add(new Option(label, value));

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
    if (field.name === 'photo') field.setAttribute('aria-describedby', 'photo-format');
    else if (form === publish) field.removeAttribute('aria-describedby');
  }
}

function showError(form, region, issue) {
  message(region, issue.message || 'Ошибка соединения. Попробуйте ещё раз.', true);
  const field = form.elements[issue.field];
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', field.name === 'photo' ? 'photo-format ' + region.id : region.id);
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
  button.disabled = true;
  try {
    await post('logout');
    publish.reset();
    dirty = false;
    message(publishFeedback);
    show(false);
    password.focus();
  } catch (issue) {
    message(feedback, issue.message || 'Не удалось выйти. Попробуйте ещё раз.', true);
  } finally { button.disabled = false; }
}));

publish.addEventListener('input', () => { dirty = true; });

function readPhoto(file) {
  if (!file?.size) return Promise.resolve('');
  if (file.size > 3 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw Object.assign(new Error('Выберите JPG, PNG или WebP до 3 МБ.'), { field: 'photo' });
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result));
    reader.addEventListener('error', () => reject(Object.assign(new Error('Не удалось прочитать фото. Выберите его заново.'), { field: 'photo' })));
    reader.readAsDataURL(file);
  });
}

publish.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  if (button.disabled) return;
  clearErrors(publish);
  const values = Object.fromEntries(new FormData(publish));
  button.disabled = true;
  publish.setAttribute('aria-busy', 'true');
  message(publishFeedback, 'Публикуем объявление…');
  try {
    values.photo = await readPhoto(values.photo);
    await post('publish', { ...values, id: listingId });
    listingId = crypto.randomUUID();
    publish.reset();
    dirty = false;
    page = 0;
    message(publishFeedback, 'Объявление опубликовано. Оно уже в каталоге.');
    await loadList();
  } catch (issue) {
    if (issue.status === 401) sessionExpired();
    else showError(publish, publishFeedback, issue);
  } finally {
    button.disabled = false;
    publish.removeAttribute('aria-busy');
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
      const info = node('span', null, item.title + ' · ' + rubles(item.price));
      info.append(node('small', 'listing-state', item.published ? 'На витрине' : 'Скрыто'));
      const button = node('button', 'button outline', item.published ? 'Скрыть' : 'Вернуть');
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
          else message(listFeedback, issue.message || 'Не удалось изменить объявление.', true);
          button.disabled = false;
        }
      });
      row.append(info, button);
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
