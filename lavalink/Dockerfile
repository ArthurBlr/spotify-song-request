# Lavalink with its YouTube plugin, for a host that runs Docker images.
# The plugin is in the image: nothing is downloaded when the container starts,
# and nothing is written to disk. The settings are in application.yml.
#
# When YouTube changes something and the sound stops, a newer plugin is the
# usual cure: https://github.com/lavalink-devs/youtube-source/releases
# Change the version and the checksum below, and build again.

FROM ghcr.io/lavalink-devs/lavalink:4.2.2-alpine

ARG YOUTUBE_PLUGIN=1.18.2
ARG YOUTUBE_PLUGIN_SHA256=fc1128b606b54fda124b78d261c3878198116028baf00f7bd014f44bab95d77d

# Hosts scan images and refuse the ones with known flaws in system packages.
USER root
RUN apk upgrade --no-cache && mkdir -m 755 /opt/Lavalink/plugins

# Readable by any user: some hosts run the image under an account of their own.
ADD --chmod=644 --checksum=sha256:${YOUTUBE_PLUGIN_SHA256} \
    https://maven.lavalink.dev/releases/dev/lavalink/youtube/youtube-plugin/${YOUTUBE_PLUGIN}/youtube-plugin-${YOUTUBE_PLUGIN}.jar \
    /opt/Lavalink/plugins/youtube-plugin.jar
COPY --chmod=644 application.yml /opt/Lavalink/application.yml

USER lavalink
EXPOSE 2333
