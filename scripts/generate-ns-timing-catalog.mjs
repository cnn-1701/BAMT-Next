import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const sourcePath = resolve(root, "src/data/schaledb-students.json");
const outputPath = resolve(root, "docs/ns-timing-catalog.md");
const database = JSON.parse(await readFile(sourcePath, "utf8"));

const triggerNames = {
  fixedInterval: "固定周期",
  battleStart: "战斗开始一次",
  battleStartAndInterval: "战斗开始并固定周期",
  normalAttackCount: "普通攻击计数",
  onNormalAttack: "普通攻击时",
  hpThreshold: "自身生命值阈值",
  allyHpThreshold: "友方生命值阈值",
  ammoEmpty: "弹药耗尽",
  ammoThreshold: "弹药阈值",
  selfExUse: "自身使用 EX",
  selfExUseCount: "自身 EX 使用计数",
  allyExUseCount: "友方 EX 使用计数",
  onKill: "击杀时",
  killCount: "击杀计数",
  criticalHitCount: "暴击计数",
  stackThreshold: "层数阈值",
  fieldPresenceDuration: "在场时间",
  fieldEntry: "入场事件",
  stateEnded: "状态/装置结束",
  customEvent: "自定义事件"
};

const seconds = (value) => value == null ? "-" : Number(value).toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
const frameTime = (frame, value) => frame == null && value == null ? "-" : `${frame ?? "?"}f / ${seconds(value)}s`;
const interval = (skill) => skill.trigger.intervalSeconds == null ? "-" : `${seconds(skill.trigger.intervalSeconds)}s`;
const effectDuration = (skill) => skill.effectDurationSeconds == null ? "瞬时/无持续字段" : `${seconds(skill.effectDurationSeconds)}s`;
const effectPeriods = (skill) => [...new Set(skill.effects.map((effect) => effect.periodSeconds).filter((value) => value != null))];

const counts = {};
for (const student of database.students) counts[student.ns.trigger.type] = (counts[student.ns.trigger.type] || 0) + 1;

const lines = [
  "# NS 触发与时间目录",
  "",
  `> 数据：SchaleDB ${database.region} 快照，共 ${database.students.length} 名已实装学生。此文档由 \`scripts/generate-ns-timing-catalog.mjs\` 生成。`,
  "",
  "## 字段定义",
  "",
  "- **动作时间**：技能动作本身的帧数除以 30，不代表效果覆盖。",
  "- **首次生效**：第一个效果的 `ApplyFrame / 30`，不代表动作结束。",
  "- **效果持续**：`Effects[].Duration / 1000`；缺失表示瞬时效果或数据没有持续字段。",
  "- **效果周期**：`Effects[].Period / 1000`，表示持续效果内部的 tick 周期，不是 NS 再次触发周期。",
  "- **NS 触发周期**：只来自技能描述中的固定周期；条件触发 NS 保持事件模式。",
  "",
  "## 触发类型统计",
  "",
  "| 类型 | 数量 |",
  "| --- | ---: |",
  ...Object.entries(counts).sort((left, right) => right[1] - left[1]).map(([type, count]) => `| ${triggerNames[type] || type} | ${count} |`),
  "",
  "## 全角色普通 NS",
  "",
  "| 学生 | 触发类型 | 触发说明 | 再触发周期 | 动作帧 / 时间 | 生效帧 / 时间 | 效果持续 | 效果 tick |",
  "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ...database.students.map((student) => {
    const skill = student.ns;
    const periods = effectPeriods(skill);
    return `| ${student.name} | ${triggerNames[skill.trigger.type] || skill.trigger.type} | ${String(skill.trigger.label || "-").replace(/\|/g, "\\|")} | ${interval(skill)} | ${frameTime(skill.actionFrames, skill.actionSeconds)} | ${frameTime(skill.firstApplicationFrame, skill.firstApplicationSeconds)} | ${effectDuration(skill)} | ${periods.length ? periods.map((value) => `${seconds(value)}s`).join(" / ") : "-"} |`;
  }),
  "",
  "## 爱用品替换 NS",
  "",
  "| 学生 | 触发类型 | 触发说明 | 再触发周期 | 动作帧 / 时间 | 生效帧 / 时间 | 效果持续 | 效果 tick |",
  "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ...database.students.filter((student) => student.gearNs).map((student) => {
    const skill = student.gearNs;
    const periods = effectPeriods(skill);
    return `| ${student.name} | ${triggerNames[skill.trigger.type] || skill.trigger.type} | ${String(skill.trigger.label || "-").replace(/\|/g, "\\|")} | ${interval(skill)} | ${frameTime(skill.actionFrames, skill.actionSeconds)} | ${frameTime(skill.firstApplicationFrame, skill.firstApplicationSeconds)} | ${effectDuration(skill)} | ${periods.length ? periods.map((value) => `${seconds(value)}s`).join(" / ") : "-"} |`;
  }),
  ""
];

await writeFile(outputPath, lines.join("\n"), "utf8");
console.log(`Wrote ${outputPath}`);
