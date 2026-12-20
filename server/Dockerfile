# Build from the REPO ROOT so the server can reuse cards.js / engine.js:
#   docker build -f server/Dockerfile -t wyrd-server .
FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app

# deps first (cached layer)
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

# the shared rules: engine.js requires only cards.js today; if it ever grows another module, COPY it here too
COPY cards.js engine.js ./
COPY server/*.js ./server/

USER node
ENV PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "server/server.js"]
