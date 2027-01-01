# The web version: the whole app in a browser, and a host for accounts and locked files.
#   docker run -d --name material-storage -p 8787:8787 -v material-storage:/data ghcr.io/ding-ding-projects/material-storage
# The pages are the same for every kind of computer, so they are built once, on the computer that builds.
# Built inside an imitated ARM computer, this step sometimes never ended.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY host/package.json host/
COPY ui/package.json ui/
COPY desktop/package.json desktop/
COPY share/package.json share/
RUN npm ci --ignore-scripts --no-audit --no-fund --workspace core --workspace host --workspace ui --workspace share --include-workspace-root
COPY . .
ARG BUILD_COMMIT= BUILD_CHANGED= STORAGE_VERSION=0.1.0
RUN npm run build -w ui && node share/build.mjs ui/dist/open.html && node scripts/build-facts.mjs && node scripts/licences.mjs ui/dist/third-party.txt

FROM node:22-alpine
ARG STORAGE_VERSION=0.1.0
LABEL org.opencontainers.image.title="Material Storage" org.opencontainers.image.source="https://github.com/Ding-Ding-Projects/material-storage" org.opencontainers.image.description="Your files, locked on your device. The app in a browser, and a host for accounts and locked files." org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production STORAGE_DIR=/data PORT=8787 STORAGE_VERSION=$STORAGE_VERSION
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/core core
COPY --from=build /app/host host
COPY --from=build /app/ui/dist host/web
COPY --from=build /app/node_modules/libsodium-sumo node_modules/libsodium-sumo
COPY --from=build /app/node_modules/libsodium-wrappers-sumo node_modules/libsodium-wrappers-sumo
RUN mkdir -p node_modules/@material-storage /data && ln -s ../../core node_modules/@material-storage/core && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8787/api/v1/about || exit 1
CMD ["node", "host/src/main.js"]
