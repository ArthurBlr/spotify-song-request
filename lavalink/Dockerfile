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

# The web server in Lavalink 4.2.2 (and 4.3.0), Undertow 2.3.13, keeps the
# buffers of every thread that ever answered, and Lavalink starts a thread for
# each sound it sends: 64 KB are lost each time, and after a few thousand tracks
# there is no memory left to send any. Undertow 2.3.14 lets them go. Its core
# goes in lib/, read before what Lavalink holds: see the ENTRYPOINT. To be
# dropped with the first Lavalink that comes with Undertow 2.3.14 or later.
ARG UNDERTOW=2.3.14.Final
ARG UNDERTOW_SHA256=857584b5386d7c6c3860c4cb00bc268e10139443b0738609f8248fe1fd0274bd

# Hosts scan images and refuse the ones with known flaws in system packages.
USER root
RUN apk upgrade --no-cache && mkdir -m 755 /opt/Lavalink/plugins /opt/Lavalink/lib

# Readable by any user: some hosts run the image under an account of their own.
ADD --chmod=644 --checksum=sha256:${YOUTUBE_PLUGIN_SHA256} \
    https://maven.lavalink.dev/releases/dev/lavalink/youtube/youtube-plugin/${YOUTUBE_PLUGIN}/youtube-plugin-${YOUTUBE_PLUGIN}.jar \
    /opt/Lavalink/plugins/youtube-plugin.jar
ADD --chmod=644 --checksum=sha256:${UNDERTOW_SHA256} \
    https://repo1.maven.org/maven2/io/undertow/undertow-core/${UNDERTOW}/undertow-core-${UNDERTOW}.jar \
    /opt/Lavalink/lib/undertow-core.jar
COPY --chmod=644 application.yml /opt/Lavalink/application.yml

USER lavalink
EXPOSE 2333
# As the base image does, with lib/ ahead of the libraries inside Lavalink.jar.
ENTRYPOINT ["java", "-Dloader.path=lib/", "-cp", "Lavalink.jar", "org.springframework.boot.loader.PropertiesLauncher"]
