# DayZ HTTP→UDP Relay

<p align="center">
  <img src="assets/github-readme-banner.png" alt="HTTP → UDP Relay banner" width="100%">
</p>

HTTPS→UDP реле для опроса DayZ-серверов по протоколу A2S.

Браузерный плагин не умеет UDP, поэтому ходит сюда по HTTPS. Контейнер уже стучится на query-порт игрового сервера.

**Privacy policy** (для магазина расширений):
[dayz-plugin-privacy.html](./dayz-plugin-privacy.html) · [PRIVACY.md](./PRIVACY.md)

## .env

Скопируйте `.env.example` в `.env` и подставьте свои пути к сертификатам:

```env
PORT=8787
UDP_TIMEOUT_MS=4000
CORS_ORIGIN=*

HOST_CERT_DIR=/path/to/tls/certs

SSL_CERT_FILE=/certs/fullchain.pem
SSL_KEY_FILE=/certs/privkey.pem
```

В `HOST_CERT_DIR` должна лежать пара файлов `fullchain.pem` и `privkey.pem` (или укажите другие имена через `SSL_*`).

## Запуск

```bash
docker-compose up -d --build
```

Если нет `docker-compose` — `docker build` + `docker run` с теми же портами, `.env` и томом сертификатов.

## Проверка

```text
https://YOUR-RELAY-HOST:8787/a2s/info?host=GAME_SERVER_IP&port=QUERY_PORT
```

`port` — query-порт (у GameMonitoring это «адрес для мониторинга»), не игровой.

Эндпоинт: `GET|POST /a2s/info?host=IP&port=QUERY_PORT`
