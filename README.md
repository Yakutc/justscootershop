# justscootershop

Русскоязычная витрина запчастей для трюковых самокатов. Заказ и уточнение наличия проходят в Telegram. Администратор публикует объявления с фотографиями по адресу `/workbench`.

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

## Фотографии демонстрационного каталога

- [Root Industries Lotus 110 мм Black / Blu-Ray](https://rootindustries.com/products/root-industries-lotus-wheels-110mm-black-blueray)
- [Ethic DTC Erawan V2 Black](https://x-world-skateshop.com/products/ethic-ethic-dtc-scooter-deck-erawan-v2-black)
- [Ethic DTC Legion V2 IHC Black](https://parallelsupply.com/products/ethic-fork-legion-8-std-v2-ihc-black)
- [Root Industries AIR SCS Rocket Fuel](https://rootindustries.com/products/air-scs-clamp-rocket-fuel)
