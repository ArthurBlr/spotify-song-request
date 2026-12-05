# The page in a container, for a host that runs Docker images (Arkya, …).
# Nothing to install: the project has no dependency. The settings are the
# environment variables of the host, with PUBLIC_URL set to the address of
# the page; the server listens on PORT (3000 when the host sets none).

FROM node:22-alpine

# Hosts scan images and refuse the ones with known flaws in system packages.
RUN apk upgrade --no-cache

ENV NODE_ENV=production
WORKDIR /app

# Readable by any user: some hosts run the image under an account of their own.
COPY --chmod=755 package.json local-server.js ./
COPY --chmod=755 api ./api
COPY --chmod=755 lib ./lib
COPY --chmod=755 public ./public

USER node
# Not `npm start`: an image is updated by building it again, and npm would not
# pass the host's stop signal on to the server.
CMD ["node", "local-server.js"]
