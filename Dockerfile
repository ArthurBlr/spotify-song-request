# The page in a container: on your computer with `npm start` (see compose.yaml),
# or at a host that runs Docker images (Arkya, …). The server has no dependency:
# the image holds Node and the files of the project, nothing installed. The
# settings are environment variables, with PUBLIC_URL set to the address of the
# page at a host; the server listens on PORT (3000 when none is set).

# The parts of the page written in Svelte (ui/), built by Vite into public/ui/.
# This stage is thrown away: only the files it makes go into the image.
FROM node:22-alpine AS ui
WORKDIR /build
COPY package.json package-lock.json vite.config.js ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY ui ./ui
# Some of these parts draw by rules the server keeps in lib/: Vite takes them from there.
COPY lib ./lib
RUN npm run build

FROM node:22-alpine

# Hosts scan images and refuse the ones with known flaws in system packages.
# npm, npx and corepack come with the base image and are never run here: their
# own packages are where the scans find most flaws, so they go.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

ENV NODE_ENV=production
# The addresses seen from a container are not the computer's: the server does not print them.
ENV IN_CONTAINER=1
WORKDIR /app

# Readable by any user: some hosts run the image under an account of their own.
COPY --chmod=755 package.json local-server.js ./
COPY --chmod=755 api ./api
COPY --chmod=755 lib ./lib
COPY --chmod=755 public ./public
COPY --chmod=755 --from=ui /build/public/ui ./public/ui

USER node
# Not `npm start`: an image is updated by building it again, and npm would not
# pass the host's stop signal on to the server.
CMD ["node", "local-server.js"]
