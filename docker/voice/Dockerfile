# syntax=docker/dockerfile:1
# Japanese-only, compatibility-tested derivative; never run uv sync at startup.
FROM ghcr.io/aivis-project/aivisspeech-engine:cpu-1.3.1@sha256:3e0bf157392e2ae05f8133c9dd03cd75254007fa94adb116695580ceec44fc10

USER root
# Keep the upstream Python/ONNX ABI, but not its compiler/header toolchain.
# Explicit purges avoid autoremove accidentally removing inference libraries.
RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get purge -y build-essential cmake cmake-data dpkg-dev \
       gcc gcc-11 g++ g++-11 make libc6-dev libc-dev-bin libc-devtools \
       libcrypt-dev libnsl-dev libtirpc-dev linux-libc-dev \
       libgcc-11-dev libstdc++-11-dev manpages-dev \
    && rm -rf /var/lib/apt/lists/*

# Upstream Style-Bert-VITS2 pins nltk<=3.8.1 for its English frontend.
# Override only this dependency for our Japanese-only API path; do not claim
# general English frontend compatibility or rewrite upstream package metadata.
ADD --checksum=sha256:769ba5413f265b7d3e87cd163cc28efa01e29eeef8bb6080bc907949d9fcfb51 \
    https://files.pythonhosted.org/packages/a2/04/e7816813e409ca874ba2fcc35455db0e4130b79eb277e1f9edd270ca3c69/nltk-3.10.4-py3-none-any.whl /tmp/nltk-3.10.4-py3-none-any.whl
ADD --checksum=sha256:a352e7e428770286cc899e2542b6cdaedb2b4953ff269a210103ec58f6198a61 \
    https://files.pythonhosted.org/packages/07/6c/aa3f2f849e01cb6a001cd8554a88d4c77c5c1a31c95bdf1cf9301e6d9ef4/defusedxml-0.7.1-py2.py3-none-any.whl /tmp/defusedxml-0.7.1-py2.py3-none-any.whl
RUN /opt/python/bin/uv pip install --python .venv/bin/python --no-deps \
       /tmp/nltk-3.10.4-py3-none-any.whl /tmp/defusedxml-0.7.1-py2.py3-none-any.whl \
    && .venv/bin/python -c "import nltk, defusedxml, onnxruntime; assert nltk.__version__ == '3.10.4'" \
    && /opt/python/bin/uv pip uninstall --python /opt/python/bin/python3 pip uv \
    && rm -rf /home/user/.cache/uv /root/.cache/uv \
    && rm /tmp/nltk-3.10.4-py3-none-any.whl /tmp/defusedxml-0.7.1-py2.py3-none-any.whl

USER 1000:1000
CMD [".venv/bin/python", "./run.py", "--host", "0.0.0.0", "--cpu_num_threads", "2"]
