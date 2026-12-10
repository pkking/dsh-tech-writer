/**
 * Real-project regression tests over a frozen fixture.
 *
 * tests/fixtures/paper/ is a byte-for-byte copy of the first project written
 * end-to-end with this plugin by real models (plan → brief → audit →
 * readtest → doctest → figtest). Every other suite uses short hand-written
 * fixtures; this one guards the plugin against a realistic, model-authored
 * project: several thousand words, nested bullets, a figure, and a dozen
 * assertions.
 *
 * Design rule for this file: the fixture is the ONLY hard-coded input.
 * Expected counts are DERIVED from the fixture text (count the bullets
 * yourself), never typed in by hand. So the tests state properties
 * ("every top-level [C#] is covered", "every assertion passes") and stay
 * valid when the fixture is replaced or word counting is refined. The few
 * literals that remain are PRECONDITIONS the scenario depends on, and each
 * one says what it guards.
 *
 * Run: node --test tests/fixture-paper.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	parseIntent,
	parseManuscript,
	checkAlignment,
	renderOverview,
	renderReport,
	classifyImageBytes,
	parseWriteCommand,
} from "../index.js";
import { apply } from "../index.js";
import { mount } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "fixtures", "paper");

/** Read the frozen fixture from disk (real files, no in-memory stand-in). */
function loadFixture() {
	const intentText = readFileSync(path.join(FIXTURE, "intent.md"), "utf8");
	const manuscriptText = readFileSync(path.join(FIXTURE, "manuscript.md"), "utf8");
	return { intentText, manuscriptText };
}

/** Mount the plugin over an in-memory fs seeded with the frozen fixture. */
function mountFixture() {
	const seed = new Map();
	const walk = (relative) => {
		for (const entry of readdirSync(path.join(FIXTURE, relative), { withFileTypes: true })) {
			const child = path.posix.join(relative, entry.name);
			if (entry.isDirectory()) walk(child);
			else seed.set(`/ws/writing/paper/${child}`, readFileSync(path.join(FIXTURE, child)));
		}
	};
	walk(".");
	return mount(apply, {}, seed);
}

/** Top-level bullets of one `## <key>` section, read straight from the text. */
function topBullets(intentText, key) {
	return parseIntent(intentText).sections.find((section) => section.title.toLowerCase().startsWith(key))?.bullets.filter((bullet) => bullet.indent === 0) ?? [];
}

/** Ids like "C1" of the top-level bullets in a section, in document order. */
function idsOf(intentText, key) {
	return topBullets(intentText, key).map((bullet) => bullet.id).filter((id) => id !== null);
}

/** One report for the pristine fixture, computed once per call site. */
function baseline() {
	const { intentText, manuscriptText } = loadFixture();
	return checkAlignment(parseIntent(intentText), parseManuscript(manuscriptText), manuscriptText);
}

// ────────────────────────────────────────────────────────────────────────────
// 夹具自身的形态（前提条件：每条都说明它守的是什么场景）
// ────────────────────────────────────────────────────────────────────────────

test("夹具前提：意图与正文都是真实规模的文档", () => {
	const { intentText, manuscriptText } = loadFixture();
	// 守的是「真实规模」：小样本测不出长文里的解析问题。阈值取宽松下界。
	assert.ok(intentText.length > 1000, "意图过短，不像真实项目");
	assert.ok(manuscriptText.length > 1000, "正文过短，不像真实项目");
});

test("夹具前提：声明了主张、章节、验收与图表，且带嵌套子条目", () => {
	const { intentText } = loadFixture();
	// 这些是后面场景依赖的夹具特征，数量不写死，只要求「存在」。
	assert.ok(idsOf(intentText, "claims").length >= 2, "至少两条主张，才能验证逐条覆盖");
	assert.ok(idsOf(intentText, "acceptance").length >= 2, "至少两条验收，才能验证机器/读者分流");
	assert.ok(idsOf(intentText, "figures").length >= 1, "至少一张图，才能验证图表检查");
	const structure = parseIntent(intentText).sections.find((section) => section.title.toLowerCase().startsWith("structure"));
	assert.ok(structure.bullets.some((bullet) => (bullet.indent ?? 0) > 0), "章节下应有嵌套的职责说明，才能验证安全网不误报");
});

test("夹具前提：验收同时包含机器验与读者验两类", () => {
	const { intentText } = loadFixture();
	const acceptance = topBullets(intentText, "acceptance");
	const machine = acceptance.filter((criterion) => criterion.assertions !== null);
	const semantic = acceptance.filter((criterion) => criterion.assertions === null);
	// 守的是「分流」场景：两类都有，readtest 才有可分流的东西。
	assert.ok(machine.length >= 1 && semantic.length >= 1, "夹具需同时含带断言与不带断言的验收");
});

test("夹具前提：正文含代码块与图片引用", () => {
	const { manuscriptText } = loadFixture();
	const manuscript = parseManuscript(manuscriptText);
	assert.ok(manuscript.codeBlocks.length >= 1, "正文应有代码块，才能验证 doctest");
	assert.ok(manuscript.images.length >= 1, "正文应有图片引用，才能验证图表检查");
});

test("夹具前提：图表资产存在且是有效图片", () => {
	const files = readdirSync(path.join(FIXTURE, "assets"));
	const svg = files.find((name) => name.endsWith(".svg"));
	assert.ok(svg !== undefined, "assets/ 下应有 SVG");
	assert.equal(classifyImageBytes(readFileSync(path.join(FIXTURE, "assets", svg)), svg).status, "ok");
});

// ────────────────────────────────────────────────────────────────────────────
// 对齐：性质断言（期望值从夹具推导，不写死）
// ────────────────────────────────────────────────────────────────────────────

test("真实项目对齐：无问题；唯一的提醒是三条没有起到约束作用的断言", () => {
	const report = baseline();
	assert.equal(report.problems.length, 0, JSON.stringify(report.problems));
	assert.equal(report.ok, true);
	// 这份样例由真实模型写成，其中三条 contains 断言要求的词恰好也出现在标题里，
	// 所以删去全部正文后它们仍然通过。样例保持原样，用来验证空断言检查能找出它们。
	const vacuousOnly = report.warnings.filter((warning) => !warning.includes("没有起到约束作用"));
	assert.deepEqual(vacuousOnly, [], "除空断言外不应有其他提醒");
	assert.equal(report.vacuousAssertions.length, 3, JSON.stringify(report.vacuousAssertions));
});

test("真实项目对齐：每条声明的主张都被覆盖", () => {
	const { intentText } = loadFixture();
	const report = baseline();
	assert.deepEqual(report.claims.map((claim) => claim.id), idsOf(intentText, "claims"), "报告里的主张应与意图声明一一对应");
	for (const claim of report.claims) assert.equal(claim.status, "covered", `${claim.id} 应被覆盖，实际 ${claim.status}`);
});

test("真实项目对齐：每个声明的章节都匹配到标题", () => {
	const { intentText } = loadFixture();
	const report = baseline();
	assert.deepEqual(report.structure.map((entry) => entry.id), idsOf(intentText, "structure"));
	for (const entry of report.structure) assert.equal(entry.status, "matched", `${entry.id} 应匹配到标题，实际 ${entry.status}`);
});

test("真实项目对齐：每个声明的图表都被引用", () => {
	const { intentText } = loadFixture();
	const report = baseline();
	assert.deepEqual(report.figures.map((figure) => figure.id), idsOf(intentText, "figures"));
	for (const figure of report.figures) assert.equal(figure.status, "matched", `${figure.id} 应被正文引用，实际 ${figure.status}`);
});

test("真实项目对齐：全部确定性断言通过，且逐项列在报告里", () => {
	const { intentText } = loadFixture();
	const report = baseline();
	// 期望的断言数 = 意图里每个断言块的字段数之和，从文本数出来。
	const expected = parseIntent(intentText).sections.flatMap((section) => section.bullets).reduce((total, bullet) => total + Object.keys(bullet.assertions ?? {}).length, 0);
	assert.ok(expected > 0, "夹具应含断言");
	assert.equal(report.assertions.length, expected, "报告列出的断言数应等于意图里声明的字段数");
	assert.deepEqual(report.stats.assertions, { pass: expected, fail: 0, invalid: 0 }, JSON.stringify(report.assertions.filter((a) => a.status !== "pass")));
});

test("真实项目对齐：统计数字与意图、正文自身一致", () => {
	const { intentText, manuscriptText } = loadFixture();
	const report = baseline();
	const manuscript = parseManuscript(manuscriptText);
	const intent = parseIntent(intentText);
	// 不锁具体值：只要求统计确实是「数出来的」。
	assert.equal(report.stats.claims, idsOf(intentText, "claims").length);
	assert.equal(report.stats.structureEntries, idsOf(intentText, "structure").length);
	assert.equal(report.stats.acceptanceCriteria, idsOf(intentText, "acceptance").length);
	assert.equal(report.stats.figures, idsOf(intentText, "figures").length);
	assert.equal(report.stats.manuscriptSections, manuscript.sections.length);
	assert.equal(report.stats.headings, manuscript.headings.length);
	assert.equal(report.stats.manuscriptWords, manuscript.words);
	assert.equal(report.stats.thinSections, 0, "真实成稿不应有薄节");
	assert.ok(report.stats.manuscriptWords > 0);
	// 意图里声明的每个编号都应在报告中出现
	for (const key of ["claims", "structure", "acceptance"]) {
		for (const id of idsOf(intentText, key)) {
			const bucket = key === "claims" ? report.claims : key === "structure" ? report.structure : report.acceptance;
			assert.ok(bucket.some((item) => item.id === id), `${id} 缺席于报告的 ${key}`);
		}
	}
	assert.equal(intent.title, "Intent — paper");
});

test("真实项目对齐：结构安全网不把嵌套子条目误报为无编号", () => {
	// 回归：v0.7.0 的安全网曾把 [S#] 下缩进的「职责：…」说明报成
	// 「无编号条目」，在这个项目上产生多条假警告。
	const report = baseline();
	assert.deepEqual(report.warnings.filter((warning) => warning.includes("无编号条目")), []);
});

// ────────────────────────────────────────────────────────────────────────────
// 对真实项目的改动必须被检出（夹具作为「已知 good」基线）
// ────────────────────────────────────────────────────────────────────────────

test("基线可检出漂移：换掉一个章节标题后，对应章节变为未匹配", () => {
	const { intentText, manuscriptText } = loadFixture();
	const manuscript = parseManuscript(manuscriptText);
	// 取最后一个 H2 标题来破坏——不假定它叫什么。
	const heading = [...manuscript.headings].reverse().find((item) => item.level === 2);
	assert.ok(heading !== undefined, "正文应有二级标题");
	const damaged = manuscriptText.replace(heading.text, "完全无关的标题");
	const report = checkAlignment(parseIntent(intentText), parseManuscript(damaged), damaged);
	assert.equal(report.ok, false);
	assert.ok(report.structure.some((entry) => entry.status === "unmatched"), "应有章节匹配不到标题");
});

test("基线可检出违规：正文加入禁用占位符后，对应断言失败", () => {
	const { intentText, manuscriptText } = loadFixture();
	// 从意图里找一条真实的 not-contains 断言，用它的禁用词来破坏正文。
	const banned = parseIntent(intentText).sections.flatMap((section) => section.bullets).flatMap((bullet) => bullet.assertions?.["not-contains"] ?? [])[0];
	assert.ok(banned !== undefined, "夹具应有 not-contains 断言，才能验证它能抓到违规");
	const damaged = `${manuscriptText}\n\n${banned}\n`;
	const report = checkAlignment(parseIntent(intentText), parseManuscript(damaged), damaged);
	assert.equal(report.ok, false);
	assert.ok(report.assertions.some((assertion) => assertion.key === "not-contains" && assertion.status === "fail"), "应有 not-contains 断言失败");
});

test("基线可检出结构损坏：删去首条主张的编号后，安全网报告且该主张退出验证", () => {
	const { intentText, manuscriptText } = loadFixture();
	const [firstId] = idsOf(intentText, "claims");
	assert.ok(firstId !== undefined);
	const marker = `[${firstId}] `;
	assert.ok(intentText.includes(`- ${marker}`), "夹具格式变了，请更新本测试");
	const before = baseline().claims.length;
	const damaged = intentText.replace(`- ${marker}`, "- ");
	const report = checkAlignment(parseIntent(damaged), parseManuscript(manuscriptText), manuscriptText);
	assert.ok(report.warnings.some((warning) => warning.includes("无编号条目") && warning.includes("CLAIMS")), JSON.stringify(report.warnings));
	assert.equal(report.claims.length, before - 1, "丢失编号的主张不再被验证");
});

test("空断言检查：真实样例中被找出的三条，要求的词都出现在标题里", () => {
	// 写作版的「植入错误」检查：删去全部正文、只留标题，仍然通过的断言约束的不是正文。
	const { intentText, manuscriptText } = loadFixture();
	const report = checkAlignment(parseIntent(intentText), parseManuscript(manuscriptText), manuscriptText);
	const headings = parseManuscript(manuscriptText).headings.map((heading) => heading.text).join("\n");
	for (const assertion of report.vacuousAssertions) {
		assert.equal(assertion.key, "contains", "本样例中只有 contains 断言可能为空");
		assert.ok(headings.includes(String(assertion.value)), `${assertion.id} 要求的词应出现在标题里`);
	}
	// A8 要求的词只出现在正文里，是有约束力的，不应被报告
	assert.ok(!report.vacuousAssertions.some((assertion) => assertion.id === "A8"), "A8 有约束力，不应被报告");
});

test("空断言检查：要求只出现在正文里的词，不会被报告", () => {
	const intent = `# I

## Why
- a

## Audience
- b

## Claims
- [C1] 调度器负责准入

## Structure
- [S1] 总览

## Acceptance
- [A1] 正文必须论证准入 { contains: "令牌只在密码正确时签发" }
`;
	const manuscript = `# 系统说明\n\n## 总览\n\n这里写正文。令牌只在密码正确时签发，其他情况一律拒绝。\n`;
	const report = checkAlignment(parseIntent(intent), parseManuscript(manuscript), manuscript);
	assert.deepEqual(report.vacuousAssertions, [], JSON.stringify(report.vacuousAssertions));
});

test("空断言检查：要求的词只在标题里，会被报告", () => {
	const intent = `# I

## Why
- a

## Audience
- b

## Claims
- [C1] 调度器负责准入

## Structure
- [S1] 总览

## Acceptance
- [A1] 必须提到总览 { contains: "总览" }
`;
	const manuscript = `# 系统说明\n\n## 总览\n\n调度器负责准入，把请求放进队列再逐个处理，其余内容与标题无关。\n`;
	const report = checkAlignment(parseIntent(intent), parseManuscript(manuscript), manuscript);
	assert.equal(report.vacuousAssertions.length, 1, JSON.stringify(report.vacuousAssertions));
	assert.equal(report.vacuousAssertions[0].id, "A1");
	// 是提醒而不是问题：文章本身没有错
	assert.equal(report.ok, true);
	assert.ok(report.problems.every((problem) => !problem.includes("没有起到约束作用")));
	assert.ok(report.warnings.some((warning) => warning.includes("没有起到约束作用") && warning.includes("A1")));
});

test("空断言检查：下限过低的字数要求会被报告", () => {
	const intent = `# I

## Why
- a

## Audience
- b

## Claims
- [C1] 调度器负责准入

## Structure
- [S1] 总览

## Acceptance
- [A1] 篇幅 { min-words: 2 }
`;
	const manuscript = `# 系统说明\n\n## 总览\n\n这里写正文。\n`;
	const report = checkAlignment(parseIntent(intent), parseManuscript(manuscript), manuscript);
	assert.ok(report.vacuousAssertions.some((assertion) => assertion.key === "min-words"), JSON.stringify(report.vacuousAssertions));
});

test("空断言检查：不检查本来就该在空文本上成立的断言", () => {
	// not-contains、max-words、facts-from 对任何文本都成立是正常的，不应被当作空断言。
	const intent = `# I

## Why
- a

## Audience
- b

## Claims
- [C1] 调度器负责准入

## Structure
- [S1] 总览

## Acceptance
- [A1] 不得留空 { not-contains: "TODO" }
- [A2] 篇幅 { max-words: 5000 }
`;
	const manuscript = `# 系统说明\n\n## 总览\n\n这里写正文。\n`;
	const report = checkAlignment(parseIntent(intent), parseManuscript(manuscript), manuscript);
	assert.deepEqual(report.vacuousAssertions, [], JSON.stringify(report.vacuousAssertions));
});

test("空断言检查：正文为空时不报告，避免与「正文为空」重复", () => {
	// 稿子还没写时，所有断言都会失败，这属于另一个问题，不在这里报告。
	const intent = `# I

## Why
- a

## Audience
- b

## Claims
- [C1] 调度器负责准入

## Structure
- [S1] 总览

## Acceptance
- [A1] 必须提到总览 { contains: "总览" }
`;
	const report = checkAlignment(parseIntent(intent), parseManuscript(""), "");
	assert.ok(report.problems.some((problem) => problem.includes("正文为空")));
});

test("基线可检出编造：该夹具未声明 facts-from，量化数字不在机器验证范围内", () => {
	const { intentText, manuscriptText } = loadFixture();
	const keys = parseIntent(intentText).sections.flatMap((section) => section.bullets).flatMap((bullet) => Object.keys(bullet.assertions ?? {}));
	assert.ok(!keys.includes("facts-from"), "夹具新增了 facts-from，请更新本测试");
	const report = baseline();
	assert.equal(report.ok, true);
});

// ────────────────────────────────────────────────────────────────────────────
// 人读视图与报告在真实项目上的表现
// ────────────────────────────────────────────────────────────────────────────

test("overview：真实项目渲染为人话，不泄漏编号与断言花括号", () => {
	const { intentText, manuscriptText } = loadFixture();
	const intent = parseIntent(intentText);
	const report = checkAlignment(intent, parseManuscript(manuscriptText), manuscriptText);
	const text = renderOverview("paper", intent, report);
	for (const label of ["意图一页纸", "为什么写：", "写给谁：", "要让读者接受的主张：", "章节安排：", "关键取舍：", "怎样算写对：", "配图：", "演进记录："]) {
		assert.ok(text.includes(label), `缺少「${label}」`);
	}
	assert.ok(text.includes("当前对齐：通过 ✓"));
	// 三条没有起到约束作用的断言，在人读视图里要明确标出，
	// 否则读的人会以为主概念词等要求已经被检查过了。
	const marked = text.split("\n").filter((line) => line.includes("〔目前没有起到约束作用〕"));
	assert.equal(marked.length, 3, `应标出 3 条，实际 ${marked.length} 条`);
	assert.ok(marked.some((line) => line.includes("意图驱动写作")));
	// 有约束力的 A8 不应被标注
	assert.ok(!text.split("\n").some((line) => line.includes("确定性断言") && line.includes("没有起到约束作用")), "A8 有约束力，不应被标注");
	// 每条断言的原始值都应在视图里有对应的中文说明，且不出现任何存储格式语法。
	const phrases = {
		contains: (v) => `全文须包含 ${quote(v)}`,
		"not-contains": (v) => `全文不得出现 ${quote(v)}`,
		"min-words": (v) => `至少 ${v} 词`,
		"max-words": (v) => `至多 ${v} 词`,
		"headings-include": (v) => `须有标题包含 ${quote(v)}`,
		"code-lang": (v) => `须含 ${quote(v)} 代码块`,
	};
	function quote(v) { return typeof v === "string" ? `「${v}」` : String(v); }
	for (const assertion of report.assertions) {
		const phrase = phrases[assertion.key];
		if (phrase === undefined) continue;
		assert.ok(text.includes(phrase(assertion.value)), `视图缺少断言 { ${assertion.key}: ${JSON.stringify(assertion.value)} } 的中文说明`);
	}
	assert.ok(!/\[[CSADF]\d{1,3}\]/.test(text), "编号泄漏进人读视图");
	assert.ok(!/\{ (contains|not-contains|headings-include|min-words|max-words|regex|code-lang|facts-from)/.test(text), "断言花括号泄漏进人读视图");
});

test("audit 报告：真实项目渲染出全部断言且标记通过", () => {
	const report = baseline();
 	const text = renderReport(report);
	assert.ok(text.startsWith("对齐检查：通过"));
	// 报告里的断言行数应与断言总数一致——从报告对象数出来，不写死。
	const renderedLines = text.split("\n").filter((line) => /^  ✓ [A-Z]\d{1,3} \{/.test(line));
	assert.equal(renderedLines.length, report.assertions.length);
});

// ────────────────────────────────────────────────────────────────────────────
// 命令链：通过 /write 命令读取真实项目
// ────────────────────────────────────────────────────────────────────────────

test("命令链：overview / audit / readtest / doctest / figtest 在真实项目上都可执行", async () => {
	const { intentText, manuscriptText } = loadFixture();
	const expected = {
		semantic: topBullets(intentText, "acceptance").filter((criterion) => criterion.assertions === null).length,
		machine: topBullets(intentText, "acceptance").filter((criterion) => criterion.assertions !== null).length,
	};
	const { invoke, followups } = mountFixture();
	const overview = await invoke("overview paper");
	assert.equal(overview.kind, "success");
	assert.ok(overview.text.includes("当前对齐：通过 ✓"), overview.text.slice(-200));

	const audit = await invoke("audit paper");
	assert.equal(audit.kind, "success");
	assert.ok(audit.text.startsWith("对齐检查：通过"), audit.text.slice(0, 100));

	const readtest = await invoke("readtest paper");
	assert.equal(readtest.kind, "success");
	assert.ok(readtest.text.includes(`${expected.semantic} 条语义验收标准`), readtest.text);
	assert.ok(readtest.text.includes(`${expected.machine} 条已由确定性断言机器验证`), readtest.text);

	const doctest = await invoke("doctest paper");
	assert.equal(doctest.kind, "success");
	assert.ok(doctest.text.includes(`${parseManuscript(manuscriptText).codeBlocks.length} 个代码块`), doctest.text);

	const figtest = await invoke("figtest paper");
	assert.equal(figtest.kind, "success");
	assert.ok(figtest.text.includes(`${idsOf(intentText, "figures").length} 张图`), figtest.text);
});

test("命令链：brief 把真实意图全文注入且不截断", async () => {
	const { invoke, followups } = mountFixture();
	await invoke("brief paper");
	const text = followups[0].content[0].text;
	const { intentText } = loadFixture();
	// 不锁具体编号：只要求意图的每个小节标题都原样出现在注入内容里。
	for (const section of parseIntent(intentText).sections) {
		assert.ok(text.includes(`## ${section.title}`), `brief 应注入「## ${section.title}」`);
	}
	assert.ok(!text.includes("截断"), "该规模的意图不应被截断");
});

test("命令链：revise 排队时携带真实意图全文", async () => {
	const { invoke, followups } = mountFixture();
	const revise = await invoke("revise paper 把篇幅下限调低一些");
	assert.equal(revise.kind, "success");
	const text = followups[0].content[0].text;
	assert.ok(text.includes("把篇幅下限调低一些"));
	assert.ok(text.includes("编号不重排不删除"));
	const { intentText } = loadFixture();
	for (const section of parseIntent(intentText).sections) {
		assert.ok(text.includes(`## ${section.title}`), `revise 应携带「## ${section.title}」`);
	}
});

test("parseWriteCommand：真实命令行的解析", () => {
	assert.deepEqual(parseWriteCommand("overview paper"), { kind: "overview", project: "paper" });
	assert.deepEqual(parseWriteCommand("revise paper 把 A12 调到 1500"), { kind: "revise", project: "paper", instruction: "把 A12 调到 1500" });
});
