# syntax=docker/dockerfile:1
FROM node:24-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS node
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS base
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends \
       python3 libstdc++6 file jq unzip 7zip libx264-164 libopus0 \
    && rm -rf /var/lib/apt/lists/*

# Local-file media tools only: do not pull Debian FFmpeg's networking, XML,
# desktop and device dependency graph into a worker that cannot use them.
FROM base AS media
RUN apt-get update && apt-get install -y --no-install-recommends \
       build-essential pkg-config nasm xz-utils libx264-dev libopus-dev zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*
# Upstream PGP signature verified against FCF986EA15E6E293A5644F10B4322F04D67658D8.
ADD --checksum=sha256:1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 \
    https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz /tmp/ffmpeg.tar.xz
RUN mkdir /tmp/ffmpeg && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp/ffmpeg --strip-components=1 \
    && cd /tmp/ffmpeg \
    && ./configure --prefix=/opt/ffmpeg --disable-autodetect --disable-network \
       --disable-devices --disable-ffplay --disable-doc --disable-debug \
       --disable-shared --enable-static --enable-gpl --enable-libx264 \
       --enable-libopus --enable-zlib \
    && make -j2 ffmpeg ffprobe \
    && install -Dm755 ffmpeg /opt/ffmpeg/bin/ffmpeg \
    && install -Dm755 ffprobe /opt/ffmpeg/bin/ffprobe \
    && install -Dm644 COPYING.GPLv2 /opt/ffmpeg/share/COPYING.GPLv2 \
    && install -Dm644 LICENSE.md /opt/ffmpeg/share/LICENSE.md \
    && /opt/ffmpeg/bin/ffmpeg -version > /opt/ffmpeg/share/build-version.txt

FROM base AS python
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/python \
    && /opt/python/bin/pip install --no-cache-dir \
       --only-binary=:all: \
       numpy==2.4.6 sympy==1.14.0 simpy==4.1.2 mpmath==1.3.0 \
       pypdf==7.3.1 python-docx==1.2.0 openpyxl==3.1.5 python-pptx==1.0.2 \
       Pillow==13.0.0 beautifulsoup4==4.15.0 defusedxml==0.7.1 \
       EbookLib==0.21 matplotlib==3.11.2 \
    && /opt/python/bin/pip uninstall -y setuptools pip

FROM node AS drawing
WORKDIR /opt/drawing
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY smoke-drawing.mjs ./

# Copy runtimes only: no npm, npx, corepack, Yarn or Python package installers.
FROM base
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=media /opt/ffmpeg/bin/ /usr/local/bin/
COPY --from=media /opt/ffmpeg/share/ /usr/share/doc/nyarbot-ffmpeg/
COPY --from=python /opt/python /opt/python
COPY --from=drawing /opt/drawing /opt/drawing
COPY matplotlibrc /opt/drawing/matplotlibrc
COPY --chmod=755 export-image.py /usr/local/bin/export-image
COPY test-export-image.py /tmp/test-export-image.py
COPY --chmod=755 safe-extract.py /usr/local/bin/safe-extract
COPY --chmod=755 read-epub.py /usr/local/bin/read-epub
ENV PATH="/opt/python/bin:${PATH}" HOME=/work MPLBACKEND=Agg MPLCONFIGDIR=/work/.matplotlib \
    MATPLOTLIBRC=/opt/drawing/matplotlibrc \
    NODE_PATH=/opt/drawing/node_modules
RUN node /opt/drawing/smoke-drawing.mjs /tmp \
    && for package in libxml2 libtiff6 libx11-6 libx11-data libxrender1; do \
         if [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null)" = installed ]; then \
           echo "Unexpected drawing dependency: $package" >&2; exit 1; \
         fi; \
       done \
    && python /tmp/test-export-image.py \
    && MPLCONFIGDIR=/tmp/matplotlib python -c "import matplotlib.pyplot as p; p.plot([1,2,3]); p.title('plot'); p.savefig('/tmp/plot.png')" \
    && python -c "from PIL import Image; [Image.open('/tmp/'+n+'.png').verify() for n in ('canvas','three','plot')]" \
    && rm /tmp/canvas.png /tmp/three.png /tmp/plot.png /tmp/test-export-image.py
USER 65534:65534
WORKDIR /work
CMD ["sleep", "180"]
