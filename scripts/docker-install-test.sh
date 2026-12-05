#!/usr/bin/env sh
# 在干净的 Docker 容器里验证插件能被别人安装并使用。
#
# 容器里只有全新的 DeepSeek Harness，没有本机的任何配置或缓存。
# 它安装插件后：
#   1. 检查插件已进入 profile 的组合配置；
#   2. 用真实的 DSH 运行时执行 /write 命令（不需要模型，也不需要密钥）；
#   3. 运行插件自带的测试。
#
# 用法：
#   sh scripts/docker-install-test.sh                       安装 GitHub 上已推送的版本
#   sh scripts/docker-install-test.sh <包的安装地址>         安装指定的地址
#   sh scripts/docker-install-test.sh --local [仓库目录]     安装本地仓库的当前内容
#
# --local 把仓库复制进容器再安装，适合在拉取请求合并之前验证尚未推送的改动。
# 被忽略的文件（例如 node_modules）不会被复制。
#
# 这个脚本需要本机装有 Docker，并且能访问 npm（以及使用 GitHub 地址时的 GitHub）。
set -eu

MODE="remote"
SPEC="github:pkking/dsh-tech-writer"
LOCAL_DIR=""
case "${1:-}" in
	--local)
		MODE="local"
		LOCAL_DIR="${2:-$(cd "$(dirname "$0")/.." && pwd)}"
		;;
	"") ;;
	*) SPEC="$1" ;;
esac

DSH_VERSION="0.2.2-rc.5"
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
IMAGE="dsh-tech-writer-install-test"
trap 'rm -rf "$WORK"' EXIT

cp "$HERE/docker-smoke.mjs" "$WORK/docker-smoke.mjs"

if [ "$MODE" = "local" ]; then
	# 只复制 git 已跟踪的文件，避免带入 node_modules 等被忽略的内容。
	# 使用 tar 而不是 git archive，这样尚未提交的改动也会被包含进来。
	(cd "$LOCAL_DIR" && git ls-files -z | tar --null -T - -cf -) | (cd "$WORK" && mkdir plugin && tar -xf - -C plugin)
	INSTALL="COPY plugin /tmp/plugin
RUN dsh plugin --profile web add /tmp/plugin"
	LABEL="本地目录 $LOCAL_DIR"
else
	INSTALL="RUN dsh plugin --profile web add '$SPEC'"
	LABEL="$SPEC"
fi

cat > "$WORK/Dockerfile" <<EOF
FROM node:24-bookworm
ENV DSH_HOME=/root/.dsh
WORKDIR /work
# 插件安装命令依赖 pnpm；从 GitHub 安装依赖 git。
RUN npm install -g @deepseek-ai/dsh@$DSH_VERSION pnpm git
$INSTALL
EOF

echo "==> 构建镜像并安装插件：$LABEL"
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
