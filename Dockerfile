FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# npm isn't needed at runtime, and its bundled dependencies carry CVEs, so remove it after installing
RUN npm ci --omit=dev \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY server/ ./server/
COPY public/ ./public/
COPY games/ ./games/

# Editions saved in the editor (and any other game data) live here, outside the image.
ENV GAMES_DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/games > /dev/null || exit 1
CMD ["node", "server/index.js"]
