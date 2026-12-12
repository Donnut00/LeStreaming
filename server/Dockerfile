FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
COPY server/package*.json ./server/
RUN cd server && npm ci
COPY tsconfig*.json vite.web.config.ts vite.admin.config.ts postcss.config.js tailwind.config.js ./
COPY src ./src
COPY server/tsconfig.json ./server/
COPY server/src ./server/src
RUN npm run build:web && npm run build:admin
RUN cd server && npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production \
    WEB_DIST=/app/out/web \
    ADMIN_DIST=/app/out/admin
COPY --from=build /app/out/web /app/out/web
COPY --from=build /app/out/admin /app/out/admin
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY server/migrations ./migrations
USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:4100/api/health || exit 1
CMD ["node", "dist/index.js"]
