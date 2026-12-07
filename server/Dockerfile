# TeXTogether compile server: full TeX Live + Node.js
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim AS node

FROM texlive/texlive:latest
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 ca-certificates && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 10001 tex && mkdir -p /data && chown tex /data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
USER tex
ENV PORT=8080 DATA_DIR=/tmp/textogether NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.js"]
