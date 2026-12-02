# HTTPS→UDP реле для A2S (DayZ / Source Query)
FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY server.js ./

ENV PORT=8787
ENV UDP_TIMEOUT_MS=4000
ENV CORS_ORIGIN=*

EXPOSE 8787

# Без USER node — чтобы читать смонтированные сертификаты
CMD ["node", "server.js"]
