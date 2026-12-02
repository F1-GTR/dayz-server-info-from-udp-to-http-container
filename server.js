/**
 * HTTPS→UDP реле для Steam/DayZ A2S_INFO.
 * Сертификаты задаются в .env (SSL_CERT_FILE, SSL_KEY_FILE).
 */

"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const dgram = require("dgram");
const { URL } = require("url");

/**
 * Читает простой .env из папки реле (KEY=VALUE), не перетирает уже заданные env.
 * @param {string} filePath
 */
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const text = fs.readFileSync(filePath, "utf8");
  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      return;
    }
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  });
}

loadEnvFile(path.join(__dirname, ".env"));

/** Порт HTTPS-сервера (внутри контейнера). */
const LISTEN_PORT = Number(process.env.PORT || 8787);

/** Таймаут одного UDP-запроса, мс. */
const UDP_TIMEOUT_MS = Number(process.env.UDP_TIMEOUT_MS || 4000);

/** Разрешённые Origin для CORS (* = любой). */
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

/** Пути к сертификату и ключу (обязательны для HTTPS). */
const SSL_CERT_FILE = process.env.SSL_CERT_FILE || "";
const SSL_KEY_FILE = process.env.SSL_KEY_FILE || "";

const A2S_INFO_PAYLOAD = Buffer.from(
  "\xFF\xFF\xFF\xFF\x54Source Engine Query\x00",
  "binary"
);

/**
 * Читает C-строку (до \0) из буфера.
 * @param {Buffer} buf
 * @param {{ offset: number }} cursor
 * @returns {string}
 */
function readCString(buf, cursor) {
  const start = cursor.offset;
  let end = start;
  while (end < buf.length && buf[end] !== 0) {
    end += 1;
  }
  const value = buf.toString("utf8", start, end);
  cursor.offset = end + 1;
  return value;
}

/**
 * Разбирает ответ A2S_INFO (тип 0x49).
 * @param {Buffer} buf
 * @returns {object}
 */
function parseA2SInfo(buf) {
  if (buf.length < 6 || buf.readUInt32LE(0) !== 0xffffffff) {
    throw new Error("Неверный заголовок A2S-ответа");
  }

  const type = buf[4];
  if (type !== 0x49) {
    throw new Error(`Ожидался INFO (0x49), получен 0x${type.toString(16)}`);
  }

  const cursor = { offset: 5 };
  const protocol = buf[cursor.offset];
  cursor.offset += 1;

  const name = readCString(buf, cursor);
  const map = readCString(buf, cursor);
  const folder = readCString(buf, cursor);
  const game = readCString(buf, cursor);

  if (cursor.offset + 2 > buf.length) {
    throw new Error("Обрезанный A2S-ответ (appId)");
  }
  const appId = buf.readUInt16LE(cursor.offset);
  cursor.offset += 2;

  if (cursor.offset + 4 > buf.length) {
    throw new Error("Обрезанный A2S-ответ (players)");
  }
  const players = buf[cursor.offset];
  const maxPlayers = buf[cursor.offset + 1];
  const bots = buf[cursor.offset + 2];
  const serverType = String.fromCharCode(buf[cursor.offset + 3]);
  cursor.offset += 4;

  if (cursor.offset + 3 > buf.length) {
    throw new Error("Обрезанный A2S-ответ (flags)");
  }
  const environment = String.fromCharCode(buf[cursor.offset]);
  const visibility = buf[cursor.offset + 1];
  const vac = buf[cursor.offset + 2];
  cursor.offset += 3;

  const version = readCString(buf, cursor);

  let edf = 0;
  let gamePort = null;
  let steamId = null;
  let keywords = null;
  let gameId = null;

  if (cursor.offset < buf.length) {
    edf = buf[cursor.offset];
    cursor.offset += 1;

    if (edf & 0x80) {
      if (cursor.offset + 2 <= buf.length) {
        gamePort = buf.readUInt16LE(cursor.offset);
        cursor.offset += 2;
      }
    }
    if (edf & 0x10) {
      if (cursor.offset + 8 <= buf.length) {
        steamId = buf.readBigUInt64LE(cursor.offset).toString();
        cursor.offset += 8;
      }
    }
    if (edf & 0x40) {
      if (cursor.offset + 2 <= buf.length) {
        cursor.offset += 2;
        readCString(buf, cursor);
      }
    }
    if (edf & 0x20) {
      keywords = readCString(buf, cursor);
    }
    if (edf & 0x01) {
      if (cursor.offset + 8 <= buf.length) {
        gameId = buf.readBigUInt64LE(cursor.offset).toString();
        cursor.offset += 8;
      }
    }
  }

  return {
    protocol,
    name,
    map,
    folder,
    game,
    appId,
    players,
    maxPlayers,
    bots,
    serverType,
    environment,
    password: visibility === 1,
    vac: vac === 1,
    version,
    gamePort,
    steamId,
    keywords,
    gameId,
  };
}

/**
 * Один UDP-обмен с опциональным challenge.
 * @param {string} host
 * @param {number} port
 * @returns {Promise<{ info: object, pingMs: number }>}
 */
function queryA2SInfo(host, port) {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    let settled = false;
    const startedAt = Date.now();

    const finish = (err, value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch (_e) {
        // ignore
      }
      if (err) {
        reject(err);
      } else {
        resolve(value);
      }
    };

    const timer = setTimeout(() => {
      finish(new Error(`Таймаут UDP ${UDP_TIMEOUT_MS} мс`));
    }, UDP_TIMEOUT_MS);

    socket.on("error", (err) => finish(err));

    socket.on("message", (msg) => {
      try {
        if (msg.length >= 5 && msg.readUInt32LE(0) === 0xffffffff && msg[4] === 0x41) {
          if (msg.length < 9) {
            finish(new Error("Слишком короткий challenge"));
            return;
          }
          const challenge = msg.subarray(5, 9);
          const withChallenge = Buffer.concat([A2S_INFO_PAYLOAD, challenge]);
          socket.send(withChallenge, port, host);
          return;
        }

        const info = parseA2SInfo(msg);
        finish(null, { info, pingMs: Date.now() - startedAt });
      } catch (err) {
        finish(err);
      }
    });

    socket.send(A2S_INFO_PAYLOAD, port, host, (err) => {
      if (err) {
        finish(err);
      }
    });
  });
}

/**
 * CORS-заголовки для плагина.
 * @param {http.ServerResponse} res
 */
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

/**
 * JSON-ответ.
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {object} body
 */
function sendJson(res, status, body) {
  setCors(res);
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

/**
 * Читает тело запроса как текст.
 * @param {http.IncomingMessage} req
 * @returns {Promise<string>}
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 4096) {
        reject(new Error("Слишком большое тело запроса"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Достаёт host/port из query или JSON-тела.
 * @param {URL} url
 * @param {object|null} body
 * @returns {{ host: string, port: number }}
 */
function extractTarget(url, body) {
  const host =
    (body && (body.host || body.ip)) ||
    url.searchParams.get("host") ||
    url.searchParams.get("ip");
  const portRaw =
    (body && (body.port || body.queryPort || body.query_port)) ||
    url.searchParams.get("port") ||
    url.searchParams.get("queryPort") ||
    url.searchParams.get("query_port");

  if (!host || typeof host !== "string") {
    throw new Error("Нужен параметр host (IP или имя хоста)");
  }
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
    throw new Error("Недопустимый host");
  }

  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Нужен корректный port (1–65535), это query-порт DayZ");
  }

  return { host, port };
}

/**
 * Обработчик HTTP(S)-запросов. Только /a2s/info.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
async function handleRequest(req, res) {
  const url = new URL(req.url || "/", `https://${req.headers.host || "localhost"}`);

  if (req.method === "OPTIONS") {
    setCors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === "/a2s/info" && (req.method === "GET" || req.method === "POST")) {
    try {
      let body = null;
      if (req.method === "POST") {
        const raw = await readBody(req);
        body = raw ? JSON.parse(raw) : {};
      }

      const { host, port } = extractTarget(url, body);
      const { info, pingMs } = await queryA2SInfo(host, port);
      const queriedAt = new Date().toISOString();

      sendJson(res, 200, {
        ok: true,
        host,
        port,
        pingMs,
        queriedAt,
        name: info.name,
        map: info.map,
        game: info.game,
        folder: info.folder,
        players: info.players,
        maxPlayers: info.maxPlayers,
        bots: info.bots,
        version: info.version,
        password: info.password,
        vac: info.vac,
        appId: info.appId,
        gamePort: info.gamePort,
        steamId: info.steamId,
        keywords: info.keywords,
        environment: info.environment,
        serverType: info.serverType,
      });
    } catch (err) {
      sendJson(res, 502, {
        ok: false,
        error: err && err.message ? err.message : String(err),
        queriedAt: new Date().toISOString(),
      });
    }
    return;
  }

  res.writeHead(404);
  res.end();
}

if (!SSL_CERT_FILE || !SSL_KEY_FILE) {
  // eslint-disable-next-line no-console
  console.error(
    "Нужны SSL_CERT_FILE и SSL_KEY_FILE в .env (пути к сертификату и ключу)."
  );
  process.exit(1);
}

let cert;
let key;
try {
  cert = fs.readFileSync(SSL_CERT_FILE);
  key = fs.readFileSync(SSL_KEY_FILE);
} catch (err) {
  // eslint-disable-next-line no-console
  console.error("Не удалось прочитать сертификат/ключ:", err.message);
  process.exit(1);
}

const server = https.createServer({ cert, key }, (req, res) => {
  handleRequest(req, res).catch((err) => {
    sendJson(res, 500, {
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  });
});

server.listen(LISTEN_PORT, "0.0.0.0", () => {
  // eslint-disable-next-line no-console
  console.log(`http_to_udp_relay слушает https://0.0.0.0:${LISTEN_PORT}`);
});
