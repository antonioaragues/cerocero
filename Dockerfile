# cerocero on Node: API, PWA and scheduler in one process, data in /data (SQLite + blobs).
# Node runs the TypeScript sources directly (type stripping), so there is no build step.
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production

# Only runtime dependencies (zod)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY index.html ./
COPY public ./public
COPY migrations ./migrations
COPY src ./src

RUN mkdir -p /data && chown node:node /data
USER node

ENV PORT=8787 \
    DATA_DIR=/data \
    ENVIRONMENT=production
VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "src/adapters/node/main.ts"]
