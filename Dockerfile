# syntax=docker/dockerfile:1

FROM node:24.19.0-bookworm-slim AS voice-media
RUN apt-get update \
  && apt-get install -y --no-install-recommends build-essential pkg-config nasm xz-utils libopus-dev \
  && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 \
    https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz /tmp/ffmpeg.tar.xz
# A fixed PCM-WAV → Ogg/Opus encoder, not a general media/network tool.
RUN mkdir /tmp/ffmpeg && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp/ffmpeg --strip-components=1 \
  && cd /tmp/ffmpeg \
  && ./configure --prefix=/opt/voice --disable-autodetect --disable-network \
    --disable-devices --disable-doc --disable-debug --disable-ffplay --disable-ffprobe \
    --disable-shared --enable-static --disable-everything --enable-ffmpeg \
    --enable-protocol=pipe --enable-demuxer=wav --enable-decoder=pcm_s16le \
    --enable-libopus --enable-encoder=libopus --enable-muxer=ogg \
    --enable-filter=aresample,aformat,anull \
  && make -j2 ffmpeg \
  && install -Dm755 ffmpeg /opt/voice/bin/ffmpeg \
  && install -Dm644 COPYING.LGPLv2.1 /opt/voice/share/COPYING.LGPLv2.1 \
  && install -Dm644 LICENSE.md /opt/voice/share/LICENSE.md \
  && /opt/voice/bin/ffmpeg -version > /opt/voice/share/build-version.txt

FROM node:24.19.0-bookworm-slim AS build

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends build-essential python3 \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
ENV HUSKY=0
RUN --mount=type=cache,target=/root/.npm \
  npm ci \
  && (cd node_modules/nodejieba && ../.bin/node-pre-gyp rebuild)

COPY tsconfig.json ./
COPY src ./src
COPY assets ./assets
RUN npm run build \
  && npm prune --omit=dev

FROM node:24.19.0-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends dumb-init libopus0 \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /app/data \
  && chown node:node /app/data

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/assets ./assets
COPY --from=voice-media /opt/voice/bin/ffmpeg /usr/local/bin/ffmpeg
COPY --from=voice-media /opt/voice/share/ /usr/share/doc/nyarbot-voice-ffmpeg/

USER node

RUN node dist/scripts/container-smoke.js

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/app.js"]
