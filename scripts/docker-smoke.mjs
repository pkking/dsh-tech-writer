// 在容器内用真实 DSH 运行时执行 /write，验证插件可用（不需要模型）。
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

// DSH 本体是全局安装的，从其安装位置解析内部包。
const dshRequire = createRequire("/usr/local/lib/node_modules/@deepseek-ai/dsh/package.json");
const pkg = async (name) => await import(dshRequire.resolve(`@deepseek-ai/${name}`));

const { Context, Service } = await pkg("cordis");
const dir = "/work";
mkdirSync(`${dir}/writing`, { recursive: true });

const ctx = new Context();
ctx.plugin((await pkg("dsh-fs-local")).default, { cwd: dir, diffBasisMaxBytes: 1 << 20 });
ctx.plugin((await pkg("dsh-system-prompt")).default, {});
ctx.plugin((await pkg("dsh-tools")).default, {});
ctx.plugin((await pkg("dsh-commands")).default, {});
ctx.plugin(await pkg("dsh-tool-executor-native"));
class WorkingDirectory extends Service {
	defaultDirectory = dir;
	constructor(context) { super(context, "workingDirectory"); }
	get() { return this.defaultDirectory; }
}
ctx.plugin(WorkingDirectory);

// 被测对象：从 profile 安装的副本加载插件，而不是仓库源码。
const plugin = await import("/root/.dsh/profiles/web/node_modules/dsh-tech-writer/index.js");
ctx.plugin(plugin, { projectsDir: "writing", command: "write", enableTools: true, enablePrompt: true });

const followups = [];
const agent = { ctx, followup: (m) => followups.push(m), session: { append: () => 1 } };
await new Promise((r) => setTimeout(r, 200));

const run = (line) => ctx.commands.execute(agent, line, [], new AbortController().signal);
const checks = [
	["/write init smoke", "/write init smoke"],
	["/write overview smoke", "/write overview smoke"],
	["/write plan fresh …", "/write plan fresh 写一篇上手说明"],
	["/write brief smoke", "/write brief smoke"],
	["/write audit smoke", "/write audit smoke"],
];
for (const [label, line] of checks) {
	const r = await run(line);
	console.log(` ${r === undefined ? "未注册" : r.result.kind}  ${label}`);
}
const prompt = JSON.stringify(await ctx.systemPrompt.assemble({}));
console.log("系统提示含方法说明:", prompt.includes("Intent-driven writing"));
console.log("已注册的 writer 工具:", ctx.tools.schemas(agent).map((t) => t.name).filter((n) => n.startsWith("writer_")).sort().join(", "));
console.log("排队的后续消息:", followups.length);
await ctx.dispose?.();
