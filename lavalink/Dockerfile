# Lavalink with its YouTube plugin, for a host that runs Docker images.
# The plugin is in the image: nothing is downloaded when the container starts,
# and nothing is written to disk. The settings are in application.yml.
#
# The plugin is built here from its source, at a given commit, with one fix of
# ours (youtube-plugin.patch): when YouTube only offers its muxed format
# (itag 18), which says nothing of its size, the stream the page reads stopped
# after 11 862 015 bytes, the end of its first piece. Long tracks lost their
# last seconds, or a whole minute. The fix asks YouTube for the real size
# first, as the plugin already does when Lavalink plays a track itself.
#
# When YouTube changes something and the sound stops, a newer plugin is the
# usual cure: https://github.com/lavalink-devs/youtube-source/commits/main
# Change the commit below, check that the patch still applies, build again.
# This one, 7e11ffa (5 Dec 2026), is newer than release 1.18.2, whose TV
# client YouTube refuses with a Google account ("The page needs to be
# reloaded").

FROM eclipse-temurin:17-jdk-alpine AS plugin
ARG YOUTUBE_SOURCE_COMMIT=7e11ffa8e378047f92cf6f61306be769d3bddb80
RUN apk add --no-cache git
WORKDIR /src
RUN git init -q && git remote add origin https://github.com/lavalink-devs/youtube-source.git \
 && git fetch -q --depth 1 origin ${YOUTUBE_SOURCE_COMMIT} && git checkout -q FETCH_HEAD
COPY youtube-plugin.patch .
RUN git apply youtube-plugin.patch \
 && ./gradlew --no-daemon -q :plugin:jar \
 && cp plugin/build/libs/youtube-plugin-*.jar /youtube-plugin.jar

FROM ghcr.io/lavalink-devs/lavalink:4.2.2-alpine

# Hosts scan images and refuse the ones with known flaws in system packages.
USER root
RUN apk upgrade --no-cache && mkdir -m 755 /opt/Lavalink/plugins

# Readable by any user: some hosts run the image under an account of their own.
COPY --from=plugin --chmod=644 /youtube-plugin.jar /opt/Lavalink/plugins/youtube-plugin.jar
COPY --chmod=644 application.yml /opt/Lavalink/application.yml

USER lavalink
EXPOSE 2333
