# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# Only the workspaces the API needs; shared is built explicitly below, so drop its prepare hook for the install.
RUN npm pkg delete scripts.prepare --prefix packages/shared && npm ci --ignore-scripts -w @hangout/shared -w @hangout/api
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @hangout/shared && npm run build -w @hangout/api

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# shared is prebuilt (dist copied below); drop its prepare so the prod install does not need tsup.
RUN npm pkg delete scripts.prepare --prefix packages/shared && npm ci --ignore-scripts --omit=dev -w @hangout/shared -w @hangout/api
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=build /repo/apps/api/dist apps/api/dist
WORKDIR /repo/apps/api
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
