FROM node:24-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS node
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS base
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends python3 libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

FROM base AS python
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/python \
    && /opt/python/bin/pip install --no-cache-dir \
       numpy==2.4.6 sympy==1.14.0 simpy==4.1.2 mpmath==1.3.0 \
    && /opt/python/bin/pip uninstall -y setuptools pip

# Copy runtimes only: no npm, npx, corepack, Yarn or Python package installers.
FROM base
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=python /opt/python /opt/python
ENV PATH="/opt/python/bin:${PATH}" HOME=/work
USER 65534:65534
WORKDIR /work
CMD ["sleep", "180"]
