# Railway (or any Docker host) builds this. The app lives in server/.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/ ./
ENV NODE_ENV=production
# Database file goes on the Railway volume mounted at /data.
ENV SQLITE_FILE=/data/pha.sqlite
CMD ["node", "src/index.js"]
