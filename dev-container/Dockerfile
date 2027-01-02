FROM node:26-bookworm-slim

# python3-pip を入れないのは、システムの pip が PEP 668 で使えないため(追加パッケージは下で作る ~/.venv に入れる)
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates curl \
        python3 python3-venv python-is-python3 \
    && rm -rf /var/lib/apt/lists/*

# node ユーザーは使わず、ホストと同じ UID/GID 1000 で dev-container ユーザーを
# 明示的に作成する(bind mount したソースをホストと同じ権限で読み書きするため)
RUN userdel -r node || true \
    && groupdel node || true \
    && groupadd -g 1000 dev-container \
    && useradd -m -u 1000 -g dev-container -s /bin/bash dev-container

# ソースはホストと同じ絶対パスに bind mount する。エラーやスタックトレースに出るパスが
# ホストと一致し、ホストの Claude Code やエディタがそのまま開けるようにするため
ARG WORKSPACE
RUN mkdir -p ${WORKSPACE} && chown dev-container:dev-container ${WORKSPACE}
WORKDIR ${WORKSPACE}

# named volume にするディレクトリ。volume の初回作成時にイメージ側の所有権がコピーされるよう、
# 先に dev-container 所有で作っておく
RUN mkdir -p /home/dev-container/.config \
        /home/dev-container/.cache/pip /home/dev-container/.cache/ms-playwright \
        /home/dev-container/.npm \
    && chown -R dev-container:dev-container /home/dev-container/.config \
        /home/dev-container/.cache /home/dev-container/.npm

# 版を固定しないのは、入れるのは OS のパッケージの一覧だけで、版による違いがほとんど無いため
RUN npx -y playwright-core install-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm

USER dev-container

# Python の venv はイメージで作り、コンテナごとの named volume(venv)で永続化する
# (全コンテナで共有すると依存が混ざり、Python のバージョン違いで壊れるため)。
# venv は Python のマイナーバージョンに依存するので、FROM の Debian リリース
# (bookworm = Python 3.11)を変えたら venv volume を作り直す
ENV VIRTUAL_ENV=/home/dev-container/.venv
RUN python3 -m venv $VIRTUAL_ENV
ENV PATH=$VIRTUAL_ENV/bin:$PATH
