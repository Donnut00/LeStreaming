FROM node:22-alpine AS build
WORKDIR /app
COPY server/package*.json ./server/
RUN cd server && npm ci
COPY server/tsconfig.json ./server/
COPY server/src ./server/src
COPY src ./src
RUN cd server && npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY server/migrations ./migrations
USER node
EXPOSE 4100
CMD ["node", "dist/index.js"]
