# Just Scooter Shop

Витрина б/у запчастей для трюковых самокатов. Покупатель подбирает деталь в каталоге, смотрит её состояние на фото и связывается с продавцом в Telegram.

[Открыть витрину](https://justscootershop.pages.dev/) · [Канал магазина](https://t.me/justscootershop)

## Возможности

- Поиск, сортировка по цене и фильтры по категориям и совместимости. Для колёс учитываются диаметр и ширина, для вилок — компрессия и стандарт оси, для дек — длина и ширина.
- У каждой детали есть постоянная ссылка, галерея с подписями, состояние, комплектация и статус продажи. Кнопка связи открывает Telegram с черновиком сообщения о детали.
- В закрытой админке можно публиковать, редактировать и скрывать объявления, а также отмечать их как «В наличии», «Бронь» или «Продано».
- Для объявления можно загрузить до пяти фотографий, повернуть их, изменить подписи и выбрать обложку.

Сайт сделал [yakutc](https://github.com/Yakutc).

## Cloudflare Pages

- Команда сборки — `npm run build`, каталог сборки — `dist`. Приложение использует Pages Functions в режиме `_worker.js`.
- Создайте базу D1, примените `migrations/0001_object_storage.sql` и привяжите базу как `DB` в настройках Pages.
- В секрет `JSS_ADMIN_HASH` запишите SHA-256 случайного пароля администратора в 64-символьном нижнем регистре. Сам пароль храните отдельно.
- `JSS_DEMO=1` показывает примеры товаров до первой публикации. Без этой переменной каталог начинается пустым.

## Запуск на VPS

Нужен Node.js 24+. Выберите этот способ, если нужен публичный адрес с прямым доступом из российских сетей.

1. Скопируйте `.env.example` в `.env` и задайте уникальный пароль в `JSS_ADMIN_PASSWORD`.
2. Задайте `JSS_ORIGIN=https://ваш-домен` и запустите `npm start`. Объявления и фото хранятся в SQLite в `data/`.
3. Направьте HTTPS-трафик с домена на `127.0.0.1:3000` через Nginx или Caddy. Проверьте доступность домена из российских сетей.

## Фотографии витрины

- [Ethic Atlas 110, чёрное колесо](https://www.hellride.ru/catalog/zapchasti-dlya-tryukovyh-samokatov/kolesa/koleso-dlya-samokata-ethic-atlas-110/8105)
- [Ethic Pandemonium V2 460, полированная дека](https://www.hellride.ru/catalog/zapchasti-dlya-tryukovyh-samokatov/deki/deka-ethic-pandemonium-v2-460-polirovannyi/5939)
- [Racy Lite V3 SCS / HIC, чёрная вилка](https://www.hellride.ru/catalog/zapchasti-dlya-tryukovyh-samokatov/vilki/vilka-racy-light-v3-scs-hic-cernyi/4878)
- [Ethic Sylphe Double V2 34,9, чёрный зажим](https://www.hellride.ru/catalog/zapchasti-dlya-tryukovyh-samokatov/zazimy/zazim-ethic-sylphe-double-v2-349-hic/8102)

## Фотографии демонстрационного каталога

- [Root Industries Lotus 110 мм Black / Blu-Ray](https://rootindustries.com/products/root-industries-lotus-wheels-110mm-black-blueray)
- [Ethic DTC Erawan V2 Black](https://x-world-skateshop.com/products/ethic-ethic-dtc-scooter-deck-erawan-v2-black)
- [Ethic DTC Legion V2 IHC Black](https://parallelsupply.com/products/ethic-fork-legion-8-std-v2-ihc-black)
- [Root Industries AIR SCS Rocket Fuel](https://rootindustries.com/products/air-scs-clamp-rocket-fuel)

## Перенос каталога

Команда экспорта выгружает опубликованные, скрытые и черновые объявления вместе с фотографиями. Архив содержит данные каталога и ссылки на исходные посты. Храните его отдельно от публичного репозитория.

1. Для исходного сайта укажите путь к файлу с паролем администратора в переменной `JSS_TRANSFER_PASSWORD_FILE`.
2. Выполните `node scripts/catalog-transfer.mjs export https://исходный-сайт catalog.json`.
3. Разверните проект с новой базой, настройте отдельный пароль и укажите путь к его файлу в той же переменной.
4. Выполните `node scripts/catalog-transfer.mjs restore https://новый-сайт catalog.json`. Для установки со своим адресом админки передайте её путь четвёртым аргументом.
5. Сверьте число объявлений и откройте несколько карточек с фотографиями. Идентификаторы объявлений сохраняются. Ссылки на новом сайте используют новый домен.

Пароли и сессии сохраняются отдельно от архива.
