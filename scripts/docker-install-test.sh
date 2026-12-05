#!/usr/bin/env sh
# 在干净的 Docker 容器里验证插件能被别人安装并使用。
#
# 容器里只有全新的 DeepSeek Harness，没有本机的任何配置、缓存或源码。
# 它按 README 描述的方式从 GitHub 安装插件，然后：
#   1. 检查插件已进入 profile 的组合配置；
#   2. 用真实的 DSH 运行时执行 /write 命令（不需要模型，也不需要密钥）；
#   3. 运行插件自带的测试。
#
# 用法：sh scripts/docker-install-test.sh [GitHub 引用，默认 github:pkking/dsh-tech-writer]
#
# 注意：默认地址安装的是 GitHub 上已推送的版本。要测试本地尚未推送的改动，
# 请先用 git 推送，或者把第一个参数换成本地目录的路径。
set -eu

SPEC="${1:-github:pkking/dsh-tech-writer}"
DSH_VERSION="0.2.2-rc.5"
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
IMAGE="dsh-tech-writer-install-test"
trap 'rm -rf "$WORK"' EXIT

cp "$HERE/docker-smoke.mjs" "$WORK/docker-smoke.mjs"

cat > "$WORK/Dockerfile" <<EOF
FROM node:24-bookworm
ENV DSH_HOME=/root/.dsh
WORKDIR /work
# 插件安装命令依赖 pnpm；从 GitHub 安装依赖 git。
RUN npm install -g @deepseek-ai/dsh@$DSH_VERSION pnpm git
RUN dsh plugin --profile web add '$SPEC'
EOF

echo "==> 构建镜像并安装插件：$SPEC"
docker build --no-cache -t "$IMAGE" "$WORK" > "$WORK/build.log" 2>&1 || {
	tail -20 "$WORK/build.log"
	echo "构建失败，完整日志见上。"
	exit 1
}

echo "==> 1. 插件是否进入 profile 的组合配置"
docker run --rm "$IMAGE" sh -c 'dsh --profile web --dump-config 2>&1 | grep -c "name: dsh-tech-writer"' | sed 's/^/   配置中的 tech-writer 行数: /'

echo "==> 2. 用真实运行时执行 /write 命令"
docker run --rm -v "$WORK/docker-smoke.mjs:/work/docker-smoke.mjs:ro" "$IMAGE" node docker-smoke.mjs

echo "==> 3. 在容器内运行插件自带的测试"
docker run --rm -v "$WORK/docker-smoke.mjs:/work/docker-smoke.mjs:ro" "$IMAGE" sh -c '
cd /root/.dsh/profiles/web/node_modules/dsh-tech-writer
D=/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai
mkdir -p node_modules/@deepseek-ai
for p in cordis dsh-commands dsh-fs-local dsh-system-prompt dsh-tools dsh-tool-executor-native; do
	ln -s "$D/$p" "node_modules/@deepseek-ai/$p"
done
node --test "tests/*.test.mjs" 2>&1 | grep -E "^✖|tests [0-9]+$|pass [0-9]+$|fail [0-9]+$"
'

echo "==> 完成。镜像 $IMAGE 保留在本地，可用 docker rmi $IMAGE 删除。"
