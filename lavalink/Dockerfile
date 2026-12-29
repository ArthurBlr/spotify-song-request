# Lavalink with its YouTube plugin, for a host that runs Docker images.
# The plugin is in the image: nothing is downloaded when the container starts,
# and nothing is written to disk. The settings are in application.yml.
#
# When YouTube changes something and the sound stops, a newer plugin is the
# usual cure: https://github.com/lavalink-devs/youtube-source/releases
# Change the version and the checksum below, and build again.

FROM ghcr.io/lavalink-devs/lavalink:4.3.0-alpine AS lavalink

# Lavalink comes with libraries that are years old, with known flaws, and with
# a web server (Undertow 2.3.13) that loses 64 KB with each sound it sends,
# until there is no memory left to send any. Each library of libraries.txt
# takes the place of the older one inside Lavalink.jar: a line is a checksum
# and an address at Maven Central. When Lavalink changes, look at what it comes
# with: a line that is no longer newer goes, and a library it no longer has
# stops the build.
FROM --platform=$BUILDPLATFORM alpine:3.25 AS libraries
RUN apk add --no-cache zip unzip
WORKDIR /work
COPY --from=lavalink /opt/Lavalink/Lavalink.jar .
COPY libraries.txt .
RUN set -eu; \
    mkdir -p BOOT-INF/lib; \
    unzip -q Lavalink.jar BOOT-INF/classpath.idx BOOT-INF/layers.idx; \
    unzip -Z1 Lavalink.jar > held.txt; \
    while read -r sum path; do \
      new="${path##*/}"; folder="${path%/*/*}"; name="${folder##*/}"; \
      old="$(grep -E "^BOOT-INF/lib/$name-[0-9][^/]*\.jar$" held.txt)" || { echo "Lavalink has no $name"; exit 1; }; \
      wget -q -O "BOOT-INF/lib/$new" "https://repo1.maven.org/maven2/$path"; \
      echo "$sum  BOOT-INF/lib/$new" | sha256sum -c -s || { echo "wrong checksum: $new"; exit 1; }; \
      if [ "$old" != "BOOT-INF/lib/$new" ]; then zip -q -d Lavalink.jar "$old"; fi; \
      sed -i "s|\"$old\"|\"BOOT-INF/lib/$new\"|" BOOT-INF/classpath.idx BOOT-INF/layers.idx; \
    done < libraries.txt; \
    # Java reads the jars inside a jar only when they are stored as they are.
    zip -q -0 -X -r Lavalink.jar BOOT-INF

FROM lavalink

ARG YOUTUBE_PLUGIN=1.18.2
ARG YOUTUBE_PLUGIN_SHA256=fc1128b606b54fda124b78d261c3878198116028baf00f7bd014f44bab95d77d

# Hosts scan images and refuse the ones with known flaws in system packages.
USER root
RUN apk upgrade --no-cache

# Readable by any user: some hosts run the image under an account of their own.
COPY --from=libraries --chmod=644 /work/Lavalink.jar /opt/Lavalink/Lavalink.jar
ADD --chmod=644 --checksum=sha256:${YOUTUBE_PLUGIN_SHA256} \
    https://maven.lavalink.dev/releases/dev/lavalink/youtube/youtube-plugin/${YOUTUBE_PLUGIN}/youtube-plugin-${YOUTUBE_PLUGIN}.jar \
    /opt/Lavalink/plugins/youtube-plugin.jar
COPY --chmod=644 application.yml /opt/Lavalink/application.yml

USER lavalink
EXPOSE 2333
