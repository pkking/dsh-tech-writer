/**
 * Dogfooding runner: execute /write subcommands through the REAL plugin code
 * path (real Cordis runtime + real first-party services + real disk at the
 * workspace root). The only stand-in is the receiving Agent, whose queued
 * followups are printed to stdout so a real model can execute them next.
 *
 * Usage: node scripts/write.mjs <verb> <project> [rest...]
 */
import { Context, Service } from "@deepseek-ai/cordis";
import LocalFileSystem from "@deepseek-ai/dsh-fs-local";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import ToolsService from "@deepseek-ai/dsh-tools";
import CommandRuntime from "@deepseek-ai/dsh-commands";
import { apply as executorApply, name as executorName, inject as executorInject } from "@deepseek-ai/dsh-tool-executor-native";
import * as plugin from "../index.js";
import { mkdirSync } from "node:fs";
import path from "node:path";

const [verb, project, ...rest] = process.argv.slice(2);
if (verb === undefined || project === undefined) {
	console.error("Usage: node scripts/write.mjs <verb> <project> [description...]");
	process.exit(1);
}
const dir = process.cwd();
mkdirSync(path.join(dir, "writing"), { recursive: true });

const ctx = new Context();
ctx.plugin(LocalFileSystem, { cwd: dir, diffBasisMaxBytes: 1 << 20 });
ctx.plugin(SystemPrompt, {});
ctx.plugin(ToolsService, {});
ctx.plugin(CommandRuntime, {});
ctx.plugin({ name: executorName, inject: executorInject, apply: executorApply });
class WorkingDirectory extends Service {
	defaultDirectory = dir;
	constructor(context) {
		super(context, "workingDirectory");
	}
	get() {
		return this.defaultDirectory;
	}
	async ensure() {
		return this.defaultDirectory;
	}
	async set() {
		return this.defaultDirectory;
	}
}
ctx.plugin(WorkingDirectory);
ctx.plugin(plugin, { projectsDir: "writing", command: "write", enableTools: true, enablePrompt: true });

const followups = [];
const agent = {
	ctx,
	followup(message) {
		followups.push(message);
	},
	session: { append: () => 1 },
};
const signal = new AbortController().signal;
await new Promise((resolve) => setTimeout(resolve, 50));

const line = `/write ${verb} ${[project, ...rest].join(" ")}`.trim();
const execution = await ctx.commands.execute(agent, line, [], signal);
console.log(`=== command: ${line} ===`);
console.log(execution === undefined ? "(undefined — unknown command)" : `[${execution.result.kind}] ${execution.result.text}`);
for (const [index, message] of followups.entries()) {
	console.log(`\n=== followup ${index + 1} (queued for the next turn) ===`);
	console.log(message.content.map((block) => block.text).join("\n"));
}
await ctx.dispose?.();
