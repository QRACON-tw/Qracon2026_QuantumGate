FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
ENV NODE_ENV=production \
    PORT=8080 \
    DB_PATH=/data/qgate.db
# 資料庫放在 /data，部署時請掛載永久磁碟，否則重新部署會清空資料
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
