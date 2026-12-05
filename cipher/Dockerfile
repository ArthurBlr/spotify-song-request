# The cipher server Lavalink's YouTube plugin relies on: it works out the
# address of the sound of a video (https://github.com/kikkia/yt-cipher).
# Its authors update the image when YouTube changes something: building this
# again takes their latest.
#
# The settings are the environment variables of the host: API_TOKEN, the
# password Lavalink must send, and PORT (8001 when the host sets none).

FROM ghcr.io/kikkia/yt-cipher:master

# The only variant of YouTube's player its authors say works every time.
ENV OVERRIDE_PLAYER_VARIANT=IAS
# It keeps YouTube's player scripts in a cache: under /tmp, the one place a
# host lets a container write to.
ENV XDG_CACHE_HOME=/tmp
# One worker per processor by default, each with its own memory: two are
# plenty for one page.
ENV MAX_THREADS=2

EXPOSE 8001
