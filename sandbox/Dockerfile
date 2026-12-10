FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/python \
    && /opt/python/bin/pip install --no-cache-dir \
       numpy==2.4.6 sympy==1.14.0 simpy==4.1.2 mpmath==1.3.0 \
    && /opt/python/bin/pip uninstall -y setuptools pip
ENV PATH="/opt/python/bin:${PATH}" HOME=/work
USER 65534:65534
WORKDIR /work
CMD ["sleep", "180"]
