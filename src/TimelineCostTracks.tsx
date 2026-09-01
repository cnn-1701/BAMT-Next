import { AlertTriangle, Calculator, CheckCircle2, Clock3, Coins, Copy, Flag, GripVertical, LockKeyhole, Magnet, Maximize2, Minus, MousePointer2, Plus, RotateCcw, Search, Settings2, Skull, Sparkles, Trash2, Users } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { studentDatabase, studentDatabaseMeta, studentDatabaseTimingCoverage, type SkillCostEffect, type SkillTargeting, type StudentDatabaseEntry } from "./studentDatabase";

export type CostTrackSettings = {
  durationSeconds: number;
  startCost: number;
  recoveryBonusPercent: number;
  flatRecoveryBonus: number;
  specialS4Count: number;
};

export const TIMELINE_STEP_SECONDS = 0.033;

const STUDENT_COLORS = [
  { solid: "#1597d4", soft: "#dff4ff", ink: "#0b5278" },
  { solid: "#e05f79", soft: "#ffe8ed", ink: "#843148" },
  { solid: "#6d9f3a", soft: "#edf7df", ink: "#456820" },
  { solid: "#d48a22", soft: "#fff0d4", ink: "#80510d" },
  { solid: "#7c69c7", soft: "#eeeaff", ink: "#4d3c91" },
  { solid: "#1e9b8d", soft: "#dff7f3", ink: "#17655d" }
];
const TRACK_LABEL_WIDTH = 120;

function studentColorStyle(index: number): CSSProperties {
  const color = STUDENT_COLORS[index % STUDENT_COLORS.length];
  return { "--student-color": color.solid, "--student-soft": color.soft, "--student-ink": color.ink } as CSSProperties;
}

function databaseSkillDescription(skill: { description: string; descriptions: string[] }, level: number) {
  return skill.descriptions[Math.max(0, Math.min(skill.descriptions.length - 1, level - 1))] || skill.description.replace(/<[^>]*>/g, "");
}

function databaseSkillTiming(skill: { actionFrames: number | null; actionSeconds: number | null; firstApplicationFrame: number | null; firstApplicationSeconds: number | null; effectDurationSeconds: number | null }) {
  const parts: string[] = [];
  if (skill.actionFrames != null) parts.push(`动作 ${skill.actionFrames} 帧 / ${formatFrameSecond(skill.actionSeconds || 0)}s`);
  if (skill.firstApplicationFrame != null) parts.push(`首次生效 ${skill.firstApplicationFrame} 帧 / ${formatFrameSecond(skill.firstApplicationSeconds || 0)}s`);
  if (skill.effectDurationSeconds != null) parts.push(`效果持续 ${formatFrameSecond(skill.effectDurationSeconds)}s`);
  return parts.join(" · ") || "常驻或事件效果，无独立动作帧";
}

const TARGET_SCOPE_LABELS: Record<SkillTargeting["scope"], string> = {
  self: "自身", selectedAlly: "选择的友方", selectedStrikers: "选择的前锋", allAllies: "我方全体",
  allAlliesExceptSelf: "除自身外我方全体", lowestHpAlly: "生命最低友方", selectedEnemy: "选择的敌人",
  enemyArea: "敌方区域", none: "无明确对象"
};

function databaseSkillTarget(skill: { targeting: SkillTargeting }) {
  const target = skill.targeting;
  const count = target.count && target.count > 1 ? `${target.count} 名` : "";
  return `${target.side === "enemy" ? "敌方" : target.side === "ally" ? "友方" : "事件"} · ${count}${TARGET_SCOPE_LABELS[target.scope]}`;
}

function databaseCostEffect(effect: SkillCostEffect, level: number) {
  const value = costEffectValue(effect, level);
  const names: Record<SkillCostEffect["type"], string> = {
    recoveryBase: "回费值", recoveryPercent: "回费倍率", costDiscountFlat: "下次 EX 减费",
    costDiscountPercent: "下次 EX 比例减费", directGrant: "直接获得 COST",
    extraCostLimit: "可额外消耗 COST", extraCostDiscount: "额外消耗减免", copiedExBaseCost: "复制牌基础费用",
    costOverload: "COST 超载额度"
  };
  const suffix = effect.type === "recoveryPercent" || effect.type === "costDiscountPercent" ? "%" : "";
  const timing = effect.applyFrame !== null ? `第 ${effect.applyFrame} 帧生效` : "条件触发";
  const formula = effect.formula === "perRosterMember" ? " × 当前编队人数"
    : effect.formula === "scaledByCondition" ? " × 条件层数"
      : effect.formula === "byRosterSchoolCount" && effect.conditionValueSets?.length
        ? ` · 按同校人数 ${effect.conditionValueSets.map((values, index) => `${index + 1}人=${values[Math.max(0, Math.min(values.length - 1, level - 1))] ?? 0}`).join(" / ")}`
        : effect.formula === "byRosterArmorStrikerCount" && effect.conditionValueSets?.length
          ? ` · 按重甲前锋数 ${effect.conditionValueSets.map((values, index) => `${index}人=${values[Math.max(0, Math.min(values.length - 1, level - 1))] ?? 0}`).join(" / ")}`
          : effect.formula === "manualCondition" && effect.conditionValueSets?.length
            ? ` · 条件未满足/满足 ${effect.conditionValueSets.map((values) => values[Math.max(0, Math.min(values.length - 1, level - 1))] ?? 0).join(" / ")}`
      : effect.formula === "byActivationCount" && effect.conditionalValues?.length
        ? ` · 按触发次数 ${effect.conditionalValues.slice(1).join(" / ")}`
        : effect.formula === "overloadDebt" ? " · 可临时透支"
          : "";
  return `${names[effect.type]} ${value}${suffix}${formula} · ${TARGET_SCOPE_LABELS[effect.target.scope]} · ${timing}`;
}

export type SkillTrackKind = "ns" | "ps" | "ss";
export type SkillTimingMode = "always" | "interval" | "manual" | "event";
export type RecoveryEffectType = "none" | "flatSelf" | "percentTeam";

export type NsDelayPoint = {
  id: string;
  atSecond: number;
  delaySeconds: number;
  reason: string;
  /** The periodic NS activation where this cumulative schedule shift starts. */
  targetSequence?: number;
};

export type StudentSkillTrack = {
  level: number;
  timingMode: SkillTimingMode;
  firstTriggerSeconds: number;
  intervalSeconds: number;
  durationSeconds: number;
  effectName: string;
  recoveryEffectType: RecoveryEffectType;
  recoveryValue: number;
  recoveryValues?: number[];
  costConditionCount?: number;
  triggerType?: string;
  triggerLabel?: string;
  actionSeconds?: number | null;
  firstApplicationSeconds?: number | null;
  nsDelayPoints?: NsDelayPoint[];
  costEffects?: SkillCostEffect[];
  targeting?: SkillTargeting;
};

export type TimelineStudentBuild = {
  studentId?: number;
  studentIconUrl?: string;
  sourceNote?: string;
  school?: string;
  armorType?: string;
  name: string;
  position: "striker" | "special";
  star: string;
  weaponStar: number;
  exLevel: number;
  exCost: number;
  exActionSeconds?: number | null;
  exFirstApplicationSeconds?: number | null;
  exDurationSeconds: number;
  exCostEffects?: SkillCostEffect[];
  exTargeting?: SkillTargeting;
  gearNsEnabled?: boolean;
  gearNsName?: string;
  gearNsCostEffects?: SkillCostEffect[];
  baseRecovery: number;
  skills: Record<SkillTrackKind, StudentSkillTrack>;
};

export type CostTrackEntry = {
  id: string;
  triggerType: "time" | "cost" | "chain";
  triggerValue: string;
  card: string;
  target: string;
  note: string;
  kind?: "play" | "transition" | "retreat" | "finish" | "death";
  cardIndex?: number;
  /** Student whose EX definition and timeline lane are shown. The physical card remains cardIndex. */
  skillSourceIndex?: number;
  timelineSecond?: number;
  costSpent?: number;
  effectDurationSeconds?: number;
  playMode?: "normal" | "lock" | "copy";
  copyTargetIndex?: number;
  effectTargetIndex?: number;
  effectTargetIndexes?: number[];
  costConditionCount?: number;
  extraCostSpent?: number;
  /** Selected action for students whose EX card has multiple forms. */
  exActionKey?: string;
};

export type CostTrackPhase = {
  title: string;
  students: string[];
  rosterSize?: number;
  entries: CostTrackEntry[];
  costTrackSettings?: CostTrackSettings;
  studentBuilds?: TimelineStudentBuild[];
  selectedCards?: number[];
  deckOrder?: number[];
  /** Freeze clip placement while the text-axis presentation is being arranged. */
  timelineLocked?: boolean;
};

export const defaultCostTrackSettings: CostTrackSettings = {
  durationSeconds: 240,
  startCost: 0,
  recoveryBonusPercent: 0,
  flatRecoveryBonus: 0,
  specialS4Count: 0
};

function defaultSkillTrack(kind: SkillTrackKind): StudentSkillTrack {
  return {
    level: 10,
    timingMode: kind === "ns" ? "interval" : "always",
    firstTriggerSeconds: kind === "ns" ? 30 : 0,
    intervalSeconds: kind === "ns" ? 30 : 0,
    durationSeconds: kind === "ns" ? 20 : 240,
    effectName: "",
    recoveryEffectType: "none",
    recoveryValue: 0
  };
}

export function createStudentBuild(name: string, index: number): TimelineStudentBuild {
  return {
    name,
    position: index < 4 ? "striker" : "special",
    star: "3x",
    weaponStar: 0,
    exLevel: 5,
    exCost: 3,
    exActionSeconds: null,
    exFirstApplicationSeconds: null,
    exDurationSeconds: 0,
    gearNsEnabled: false,
    baseRecovery: 700,
    skills: { ns: defaultSkillTrack("ns"), ps: defaultSkillTrack("ps"), ss: defaultSkillTrack("ss") }
  };
}

function normalizeSkillTrack(raw: Partial<StudentSkillTrack> | undefined, kind: SkillTrackKind): StudentSkillTrack {
  const fallback = defaultSkillTrack(kind);
  return {
    level: Math.round(clampNumber(raw?.level, 1, 10, fallback.level)),
    timingMode: raw?.timingMode === "always" || raw?.timingMode === "interval" || raw?.timingMode === "manual" || raw?.timingMode === "event" ? raw.timingMode : fallback.timingMode,
    firstTriggerSeconds: clampNumber(raw?.firstTriggerSeconds, 0, 900, fallback.firstTriggerSeconds),
    intervalSeconds: clampNumber(raw?.intervalSeconds, 0, 900, fallback.intervalSeconds),
    durationSeconds: clampNumber(raw?.durationSeconds, 0, 900, fallback.durationSeconds),
    effectName: String(raw?.effectName || ""),
    recoveryEffectType: raw?.recoveryEffectType === "flatSelf" || raw?.recoveryEffectType === "percentTeam" ? raw.recoveryEffectType : "none",
    recoveryValue: clampNumber(raw?.recoveryValue, -10000, 10000, 0),
    recoveryValues: Array.isArray(raw?.recoveryValues) ? raw.recoveryValues.map((value) => clampNumber(value, -10000, 10000, 0)) : undefined,
    costConditionCount: clampNumber(raw?.costConditionCount, 0, 20, 0),
    triggerType: raw?.triggerType ? String(raw.triggerType) : undefined,
    triggerLabel: raw?.triggerLabel ? String(raw.triggerLabel) : undefined,
    actionSeconds: Number.isFinite(raw?.actionSeconds) ? Number(raw?.actionSeconds) : null,
    firstApplicationSeconds: Number.isFinite(raw?.firstApplicationSeconds) ? Number(raw?.firstApplicationSeconds) : null,
    nsDelayPoints: kind === "ns" && Array.isArray(raw?.nsDelayPoints)
      ? raw.nsDelayPoints
        .filter((point): point is NsDelayPoint => Boolean(point && typeof point === "object"))
        .map((point, index) => ({
          id: String(point.id || `ns-delay-${index}`),
          atSecond: clampNumber(point.atSecond, 0, 900, 0),
          delaySeconds: clampNumber(point.delaySeconds, 0, 900, 0),
          reason: String(point.reason || "跑动 / 手动延后"),
          targetSequence: Number.isInteger(point.targetSequence) && Number(point.targetSequence) > 0
            ? Number(point.targetSequence)
            : undefined
        }))
        .sort((left, right) => left.atSecond - right.atSecond)
      : undefined,
    costEffects: Array.isArray(raw?.costEffects) ? raw.costEffects : undefined,
    targeting: raw?.targeting
  };
}

export function normalizeStudentBuilds(raw: TimelineStudentBuild[] | undefined, students: string[]): TimelineStudentBuild[] {
  return Array.from({ length: 6 }, (_, index) => {
    const source = raw?.[index];
    const fallback = createStudentBuild(students[index] || "", index);
    return {
      ...fallback,
      ...source,
      studentId: Number.isInteger(source?.studentId) ? source?.studentId : undefined,
      studentIconUrl: source?.studentIconUrl ? String(source.studentIconUrl) : undefined,
      sourceNote: source?.sourceNote ? String(source.sourceNote) : undefined,
      school: source?.school ? String(source.school) : undefined,
      armorType: source?.armorType ? String(source.armorType) : undefined,
      name: students[index] ?? source?.name ?? "",
      position: source?.position === "special" || source?.position === "striker" ? source.position : fallback.position,
      star: String(source?.star || fallback.star),
      weaponStar: Math.round(clampNumber(source?.weaponStar, 0, 4, 0)),
      exLevel: Math.round(clampNumber(source?.exLevel, 1, 5, 5)),
      exCost: clampNumber(source?.exCost, 0, 11, 3),
      exActionSeconds: Number.isFinite(source?.exActionSeconds) ? Number(source?.exActionSeconds) : null,
      exFirstApplicationSeconds: Number.isFinite(source?.exFirstApplicationSeconds) ? Number(source?.exFirstApplicationSeconds) : null,
      exDurationSeconds: clampNumber(source?.exDurationSeconds, 0, 900, 0),
      exCostEffects: Array.isArray(source?.exCostEffects) ? source.exCostEffects : undefined,
      exTargeting: source?.exTargeting,
      gearNsEnabled: Boolean(source?.gearNsEnabled),
      gearNsName: source?.gearNsName ? String(source.gearNsName) : undefined,
      gearNsCostEffects: Array.isArray(source?.gearNsCostEffects) ? source.gearNsCostEffects : undefined,
      baseRecovery: clampNumber(source?.baseRecovery, 0, 10000, 700),
      skills: {
        ns: normalizeSkillTrack(source?.skills?.ns, "ns"),
        ps: normalizeSkillTrack(source?.skills?.ps, "ps"),
        ss: normalizeSkillTrack(source?.skills?.ss, "ss")
      }
    };
  });
}

export function createStudentBuildFromDatabase(
  student: StudentDatabaseEntry,
  current: TimelineStudentBuild,
  durationSeconds: number
): TimelineStudentBuild {
  const exLevel = current.exLevel || 5;
  const exCost = student.ex.costs[Math.max(0, exLevel - 1)]
    ?? student.ex.costs[student.ex.costs.length - 1]
    ?? current.exCost
    ?? 3;
  const nsTrigger = student.ns.trigger;
  const nsTimingMode: SkillTimingMode = nsTrigger.type === "fixedInterval" || nsTrigger.type === "battleStartAndInterval"
    ? "interval"
    : nsTrigger.type === "battleStart" ? "manual" : "event";
  const recoveryTrack = (
    skill: StudentDatabaseEntry["ns"] | StudentDatabaseEntry["ps"] | StudentDatabaseEntry["ss"],
    previous: StudentSkillTrack,
    level: number,
    timingMode: SkillTimingMode
  ): StudentSkillTrack => {
    const recovery = skill.recoveryEffects[0];
    const recoveryValues = recovery?.values || [];
    return {
      ...previous,
      effectName: skill.name || skill.description,
      timingMode,
      durationSeconds: skill.effectDurationSeconds ?? (timingMode === "always" ? durationSeconds : 0),
      actionSeconds: skill.actionSeconds,
      firstApplicationSeconds: skill.firstApplicationSeconds,
      costEffects: skill.costEffects,
      targeting: skill.targeting,
      recoveryEffectType: recovery?.type || "none",
      recoveryValues,
      recoveryValue: recoveryValues[Math.max(0, Math.min(recoveryValues.length - 1, level - 1))] ?? 0
    };
  };
  return {
    ...current,
    studentId: student.id,
    studentIconUrl: student.iconUrl,
    sourceNote: `SchaleDB #${student.id}`,
    school: student.school,
    armorType: student.armorType,
    name: student.name,
    position: student.position,
    star: `${student.starGrade}x`,
    exCost,
    exActionSeconds: student.ex.actionSeconds,
    exFirstApplicationSeconds: student.ex.firstApplicationSeconds,
    exDurationSeconds: student.ex.effectDurationSeconds ?? 0,
    exCostEffects: student.ex.costEffects,
    exTargeting: student.ex.targeting,
    baseRecovery: student.baseRecovery,
    gearNsEnabled: false,
    gearNsName: student.gearNs?.name,
    gearNsCostEffects: student.gearNs?.costEffects || [],
    skills: {
      ns: {
        ...recoveryTrack(student.ns, current.skills.ns, current.skills.ns.level, nsTimingMode),
        firstTriggerSeconds: nsTrigger.firstTriggerSeconds ?? 0,
        intervalSeconds: nsTrigger.intervalSeconds ?? 0,
        durationSeconds: student.ns.effectDurationSeconds ?? 0,
        triggerType: nsTrigger.type,
        triggerLabel: nsTrigger.label,
        firstApplicationSeconds: student.ns.firstApplicationSeconds
      },
      ps: recoveryTrack(student.ps, current.skills.ps, current.skills.ps.level, student.ps.activation === "fieldEntry" ? "always" : "event"),
      ss: recoveryTrack(student.ss, current.skills.ss, current.skills.ss.level, student.ss.activation === "fieldEntry" ? "always" : "event")
    }
  };
}

export function normalizeCostTrackSettings(raw?: Partial<CostTrackSettings>): CostTrackSettings {
  return {
    durationSeconds: clampNumber(raw?.durationSeconds, 30, 900, 240),
    startCost: clampNumber(raw?.startCost, 0, 11, 0),
    recoveryBonusPercent: clampNumber(raw?.recoveryBonusPercent, -90, 500, 0),
    flatRecoveryBonus: clampNumber(raw?.flatRecoveryBonus, 0, 10000, 0),
    specialS4Count: Math.round(clampNumber(raw?.specialS4Count, 0, 2, 0))
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function timelineFrame(value: number) {
  return Math.max(0, Math.round(value * 30));
}

function frameSecond(frame: number) {
  return Math.floor(frame * 1000 / 30 + 1e-9) / 1000;
}

function snapTimelineSecond(value: number, duration: number) {
  if (value >= duration - 1 / 60) return duration;
  return clamp(frameSecond(timelineFrame(value)), 0, duration);
}

function formatFrameSecond(value: number) {
  return frameSecond(timelineFrame(value)).toFixed(3);
}

function parseClock(value: string) {
  const match = value.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const minutes = Number(match[1] || 0);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) return null;
  return minutes * 60 + seconds;
}

export function formatCountdown(seconds: number) {
  const safe = frameSecond(timelineFrame(Math.max(0, seconds)));
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, "0")}`;
}

export function resolveEntrySecond(entry: CostTrackEntry, durationSeconds: number) {
  if (Number.isFinite(entry.timelineSecond)) return clamp(Number(entry.timelineSecond), 0, durationSeconds);
  if (entry.triggerType !== "time") return null;
  const countdown = parseClock(entry.triggerValue);
  return countdown === null ? null : clamp(durationSeconds - countdown, 0, durationSeconds);
}

function entryLabel(entry: CostTrackEntry) {
  if (entry.kind === "transition") return "转场";
  if (entry.kind === "retreat") return "撤退";
  if (entry.kind === "finish") return "收刀";
  if (entry.kind === "death") return `送人：${entry.card || "未命名"}`;
  return entry.card || "未命名技能";
}

function eventClass(entry: CostTrackEntry) {
  if (entry.kind === "death") return "death";
  if (entry.kind === "finish") return "finish";
  if (entry.kind === "transition" || entry.kind === "retreat") return "marker";
  return "play";
}

type SimulatedState = {
  cost: number;
  activeCount: number;
  recoveryPerSecond: number;
};

type ActiveDiscount = {
  type: "costDiscountFlat" | "costDiscountPercent";
  value: number;
  remainingUses: number;
  source: string;
};

type ActiveExtraCostDiscount = {
  value: number;
  remainingUses: number;
  source: string;
};

type ActiveCostOverload = {
  debtLimit: number;
  endSecond: number;
  source: string;
};

type SpecialCardState = {
  formUntil: number;
  formUses: number;
  waterProgress: number;
  waterTokens: number;
  replacementUses: number;
  regularExUses: number;
  recoveryBuffStart: number;
  recoveryBuffUntil: number;
  recoveryBuffValue: number;
  ibukiInitialized: boolean;
  ibukiFriendIndexes: number[];
  ibukiShells: number;
  ibukiShellFlower: boolean;
  ibukiInitialSecond: number;
};

type ResolvedExAction = {
  key: string;
  label: string;
  baseCost: number;
  targeting?: SkillTargeting;
  forcedPlayMode?: "normal" | "lock";
  source?: string;
  exactTargetCount?: number;
  fixedTargetIndexes?: number[];
  effectDurationSeconds?: number;
};

const SPECIAL_STUDENT_IDS = {
  hanakoSwimsuit: 10074,
  noaPajama: 10109,
  neruUniform: 10111,
  mikaSwimsuit: 10122,
  kisakiSwimsuit: 10145,
  nagisaSwimsuit: 20048,
  ibukiSwimsuit: 20060
} as const;

function createSpecialCardStates(builds: TimelineStudentBuild[]) {
  return builds.map<SpecialCardState>(() => ({
    formUntil: -1,
    formUses: 0,
    waterProgress: 0,
    waterTokens: 0,
    replacementUses: 0,
    regularExUses: 0,
    recoveryBuffStart: -1,
    recoveryBuffUntil: -1,
    recoveryBuffValue: 0,
    ibukiInitialized: false,
    ibukiFriendIndexes: [],
    ibukiShells: 0,
    ibukiShellFlower: false,
    ibukiInitialSecond: -1
  }));
}

function specialExActions(build: TimelineStudentBuild | undefined, state: SpecialCardState | undefined, second: number): ResolvedExAction[] {
  const fallback: ResolvedExAction = { key: "base", label: build?.name || "EX", baseCost: build?.exCost ?? 0, targeting: build?.exTargeting };
  if (!build || !state) return [fallback];
  switch (build.studentId) {
    case SPECIAL_STUDENT_IDS.mikaSwimsuit: {
      const inForm = second < state.formUntil;
      if (!inForm) return [
        { key: "attack", label: "星之轨迹", baseCost: 4, targeting: { side: "enemy", scope: "selectedEnemy", count: 1, excludesSelf: false, selectable: true, rawTargets: ["Enemy"] }, forcedPlayMode: "normal" },
        { key: "enter", label: "静谧决意", baseCost: 2, targeting: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] }, forcedPlayMode: "lock" }
      ];
      const attackCost = state.formUses < 2 ? 4 : state.formUses < 4 ? 6 : 10;
      return [
        { key: "attack", label: `星之轨迹（连射 ${state.formUses + 1}）`, baseCost: attackCost, targeting: { side: "enemy", scope: "selectedEnemy", count: 1, excludesSelf: false, selectable: true, rawTargets: ["Enemy"] }, forcedPlayMode: "lock", source: `连射态势第 ${state.formUses + 1} 次` },
        { key: "exit", label: "游刃有余", baseCost: 0, targeting: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] }, forcedPlayMode: "normal", source: "解除连射态势" }
      ];
    }
    case SPECIAL_STUDENT_IDS.hanakoSwimsuit:
      return [{ ...fallback, forcedPlayMode: state.waterTokens > 0 ? "lock" : "normal", source: state.waterTokens > 0 ? `水量 ${state.waterTokens}：消耗 1 层并留牌` : "水量不足：普通沉底" }];
    case SPECIAL_STUDENT_IDS.kisakiSwimsuit:
      return state.replacementUses > 0
        ? [{ key: "exercise", label: `实行：万岁体操（剩余 ${state.replacementUses} 次）`, baseCost: 0, targeting: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] }, forcedPlayMode: state.replacementUses > 1 ? "lock" : "normal", source: state.replacementUses > 1 ? "今日休业后的 0C 替换牌" : "最后一次 0C 替换牌，使用后恢复原牌并沉底" }]
        : [{ ...fallback, baseCost: 2, forcedPlayMode: "lock", source: "使用后替换为 2 次 0C 万岁体操" }];
    case SPECIAL_STUDENT_IDS.noaPajama: {
      return state.regularExUses >= 2
        ? [{ key: "lightsOut", label: "嘘，熄灯了", baseCost: 3, targeting: build.exTargeting, forcedPlayMode: "normal", source: "自身常规 EX 累计使用 2 次后替换" }]
        : [{ ...fallback, baseCost: 5, source: `自身常规 EX 已使用 ${state.regularExUses}/2 次` }];
    }
    case SPECIAL_STUDENT_IDS.neruUniform:
      return second < state.formUntil
        ? [{ key: "attack", label: "这招可要疼了哦？", baseCost: 4, targeting: { side: "enemy", scope: "selectedEnemy", count: 1, excludesSelf: false, selectable: true, rawTargets: ["Enemy"] }, forcedPlayMode: "normal", source: "制服状态中的攻击牌" }]
        : [{ ...fallback, baseCost: 1, forcedPlayMode: "lock", source: "使用后 70 秒内替换为 4C 攻击牌" }];
    case SPECIAL_STUDENT_IDS.ibukiSwimsuit:
      return state.ibukiInitialized
        ? [{
            key: "friendBuff",
            label: "选哪个好呢？",
            baseCost: 3,
            targeting: { side: "ally", scope: "selectedStrikers", count: 2, excludesSelf: true, selectable: true, rawTargets: ["Striker"] },
            forcedPlayMode: "normal",
            exactTargetCount: 2,
            fixedTargetIndexes: [...state.ibukiFriendIndexes],
            effectDurationSeconds: 28,
            source: state.ibukiShellFlower
              ? "对两名已指定好友生效 28 秒；贝壳花强化效果"
              : `对两名已指定好友生效 28 秒；贝壳 ${state.ibukiShells}/12`
          }]
        : [{
            key: "chooseFriends",
            label: "伊吹的好朋友！",
            baseCost: 0,
            targeting: { side: "ally", scope: "selectedStrikers", count: 2, excludesSelf: true, selectable: true, rawTargets: ["Striker"] },
            forcedPlayMode: "lock",
            exactTargetCount: 2,
            effectDurationSeconds: 0,
            source: "选择恰好两名前锋好友；立即回牌并永久切换 EX"
          }];
    default:
      return [fallback];
  }
}

function resolveSpecialExAction(build: TimelineStudentBuild | undefined, state: SpecialCardState | undefined, second: number, requestedKey?: string) {
  const actions = specialExActions(build, state, second);
  return actions.find((action) => action.key === requestedKey) || actions[0];
}

function applySpecialCardOutcome(build: TimelineStudentBuild | undefined, state: SpecialCardState | undefined, action: ResolvedExAction, second: number, entry?: CostTrackEntry) {
  if (!build || !state) return action.forcedPlayMode;
  switch (build.studentId) {
    case SPECIAL_STUDENT_IDS.mikaSwimsuit:
      if (action.key === "enter") { state.formUntil = Number.POSITIVE_INFINITY; state.formUses = 0; }
      else if (action.key === "attack" && second < state.formUntil) state.formUses += 1;
      else if (action.key === "exit") { state.formUntil = -1; state.formUses = 0; }
      break;
    case SPECIAL_STUDENT_IDS.hanakoSwimsuit:
      if (state.waterTokens > 0) state.waterTokens -= 1;
      break;
    case SPECIAL_STUDENT_IDS.kisakiSwimsuit:
      if (action.key === "base") state.replacementUses = 2;
      else if (action.key === "exercise") state.replacementUses = Math.max(0, state.replacementUses - 1);
      break;
    case SPECIAL_STUDENT_IDS.noaPajama:
      if (action.key === "lightsOut") state.regularExUses = 0;
      else {
        state.regularExUses += 1;
        if (state.regularExUses >= 2) {
          const ns = build.skills.ns;
          const recovery = skillCostEffects(build, "ns").find((effect) => effect.type === "recoveryBase");
          if (recovery) {
            state.recoveryBuffStart = second + (recovery.applySeconds ?? ns.firstApplicationSeconds ?? 0);
            state.recoveryBuffUntil = state.recoveryBuffStart + (recovery.durationSeconds ?? ns.durationSeconds ?? 0);
            state.recoveryBuffValue = costEffectValue(recovery, ns.level);
          }
        }
      }
      break;
    case SPECIAL_STUDENT_IDS.neruUniform:
      if (action.key === "base") state.formUntil = second + 70;
      break;
    case SPECIAL_STUDENT_IDS.ibukiSwimsuit:
      if (action.key === "chooseFriends") {
        state.ibukiInitialized = true;
        state.ibukiFriendIndexes = [...new Set(entry?.effectTargetIndexes || [])].slice(0, 2);
        state.ibukiShells = 0;
        state.ibukiShellFlower = false;
        state.ibukiInitialSecond = second;
      }
      break;
  }
  return action.forcedPlayMode;
}

function specialCardStatus(build: TimelineStudentBuild | undefined, state: SpecialCardState | undefined, second: number, builds?: TimelineStudentBuild[]) {
  if (!build || !state) return "";
  switch (build.studentId) {
    case SPECIAL_STUDENT_IDS.mikaSwimsuit:
      return second < state.formUntil
        ? `连射态势：已射击 ${state.formUses} 次，下一击 ${state.formUses < 2 ? 4 : state.formUses < 4 ? 6 : 10}C；0C 可解除锁牌`
        : "常规 4C 攻击；2C 对自身使用后进入锁牌连射态势";
    case SPECIAL_STUDENT_IDS.hanakoSwimsuit:
      return `水量 ${state.waterTokens} 层 + ${state.waterProgress}%：${state.waterTokens > 0 ? "下一次 EX 消耗 1 层并留牌" : "水量不足，使用后普通沉底"}`;
    case SPECIAL_STUDENT_IDS.kisakiSwimsuit:
      return state.replacementUses > 0 ? `0C 替换牌剩余 ${state.replacementUses} 次` : "2C 使用后替换为两张 0C 留位牌";
    case SPECIAL_STUDENT_IDS.noaPajama: {
      const buff = second >= state.recoveryBuffStart && second < state.recoveryBuffUntil
        ? `；回费加算剩余 ${(state.recoveryBuffUntil - second).toFixed(1)} 秒`
        : "";
      return state.regularExUses >= 2 ? `特殊 EX 已就绪${buff}` : `常规 EX ${state.regularExUses}/2${buff}`;
    }
    case SPECIAL_STUDENT_IDS.neruUniform:
      return second < state.formUntil ? `制服形态剩余 ${(state.formUntil - second).toFixed(1)} 秒；4C 攻击后普通沉底` : "1C 进入制服形态并锁牌留位";
    case SPECIAL_STUDENT_IDS.nagisaSwimsuit:
      return "对选中友方赋予 COST 超载：额度内费用不足也可出牌";
    case SPECIAL_STUDENT_IDS.ibukiSwimsuit: {
      if (!state.ibukiInitialized) return "0C 选择两名前锋好友；立即回牌并切换为 3C EX";
      const friends = state.ibukiFriendIndexes
        .map((index) => builds?.[index]?.name || `角色${index + 1}`)
        .join(" / ");
      return state.ibukiShellFlower
        ? `好友 ${friends}；贝壳花已就绪，3C EX 与后续 NS 获得强化`
        : `好友 ${friends}；贝壳 ${state.ibukiShells}/12（好友每次消耗 COST +3）`;
    }
    default:
      return "";
  }
}

type CostPayment = {
  enough: boolean;
  loaned: boolean;
  shortfall: number;
};

function resolveCostPayment(cost: number, requiredCost: number, debtAllowance = 0): CostPayment {
  const shortfall = Math.max(0, requiredCost - cost);
  const enough = shortfall <= debtAllowance + 0.0005;
  return { enough, loaned: enough && shortfall > 0.0005, shortfall };
}

function notifySpecialStatesOfExPlay(builds: TimelineStudentBuild[], states: SpecialCardState[], sourceIndex: number) {
  builds.forEach((build, index) => {
    const state = states[index];
    if (build.studentId === SPECIAL_STUDENT_IDS.hanakoSwimsuit && index !== sourceIndex) {
      if (state.waterTokens >= 2) return;
      state.waterProgress += 40;
      while (state.waterProgress >= 100 && state.waterTokens < 2) {
        state.waterProgress -= 100;
        state.waterTokens += 1;
      }
    }
    if (build.studentId === SPECIAL_STUDENT_IDS.ibukiSwimsuit
      && state.ibukiInitialized
      && !state.ibukiShellFlower
      && state.ibukiFriendIndexes.includes(sourceIndex)) {
      state.ibukiShells += 3;
      if (state.ibukiShells >= 12) {
        state.ibukiShells = 12;
        state.ibukiShellFlower = true;
      }
    }
  });
}

type RuntimeCostEffectEvent = {
  second: number;
  sourceIndex: number;
  sourceEntryId?: string;
  effect: SkillCostEffect;
  level: number;
  effectTargetIndex?: number;
  effectTargetIndexes?: number[];
  conditionCount?: number;
};

type TimedRecoveryBuff = {
  start: number;
  end: number;
  sourceIndex: number;
  sourceEntryId: string;
  type: "recoveryBase" | "recoveryPercent";
  value: number;
  target: SkillTargeting;
  effectTargetIndex?: number;
  effectTargetIndexes?: number[];
};

function costEffectValue(effect: SkillCostEffect, level: number) {
  return effect.values[Math.max(0, Math.min(effect.values.length - 1, level - 1))] ?? 0;
}

function runtimeCostEffectValue(effect: SkillCostEffect, level: number, conditionCount?: number) {
  if (effect.formula === "byActivationCount" && effect.conditionalValues?.length) {
    const activation = Math.max(0, Math.min(effect.conditionalValues.length - 1, Math.round(conditionCount ?? 1)));
    return effect.conditionalValues[activation] ?? 0;
  }
  return costEffectValue(effect, level);
}

function conditionedCostEffectValue(effect: SkillCostEffect, level: number, sourceIndex: number, active: Set<number>, builds: TimelineStudentBuild[], manualConditionCount = 0) {
  if (!effect.conditionValueSets?.length) return runtimeCostEffectValue(effect, level, manualConditionCount);
  let conditionIndex = 0;
  if (effect.formula === "byRosterSchoolCount") {
    const school = builds[sourceIndex]?.school;
    const count = [...active].filter((index) => school && builds[index]?.school === school).length;
    conditionIndex = Math.max(0, count - 1);
  } else if (effect.formula === "byRosterArmorStrikerCount") {
    conditionIndex = [...active].filter((index) => index !== sourceIndex && builds[index]?.position === "striker" && builds[index]?.armorType === effect.conditionKey).length;
  } else if (effect.formula === "manualCondition") {
    conditionIndex = Math.round(manualConditionCount);
  }
  const values = effect.conditionValueSets[Math.max(0, Math.min(effect.conditionValueSets.length - 1, conditionIndex))] || effect.values;
  return values[Math.max(0, Math.min(values.length - 1, level - 1))] ?? 0;
}

function selectableAllyCostEffect(build: TimelineStudentBuild | undefined) {
  return (build?.exCostEffects || []).find((effect) => effect.target.side === "ally" && effect.target.selectable);
}

function selectableSkillTarget(build: TimelineStudentBuild | undefined, actionTargeting?: SkillTargeting) {
  if (actionTargeting) {
    return actionTargeting.side === "ally" && actionTargeting.selectable ? actionTargeting : undefined;
  }
  const targeting = build?.exTargeting;
  if (targeting?.side === "ally" && targeting.selectable) return targeting;
  return selectableAllyCostEffect(build)?.target;
}

function hasValidSelectableTarget(
  entry: CostTrackEntry,
  studentIndex: number,
  active: Set<number>,
  builds: TimelineStudentBuild[],
  actionTargeting?: SkillTargeting,
  exactTargetCount?: number,
  fixedTargetIndexes?: number[]
) {
  const target = selectableSkillTarget(builds[studentIndex], actionTargeting);
  if (!target || target.side !== "ally" || !target.selectable) return true;
  if (target.scope === "selectedAlly") {
    const index = entry.effectTargetIndex;
    return Number.isInteger(index) && active.has(index!) && (!target.excludesSelf || index !== studentIndex);
  }
  if (target.scope === "selectedStrikers") {
    const indexes = [...new Set(entry.effectTargetIndexes || [])]
      .filter((index) => active.has(index) && builds[index]?.position === "striker" && (!target.excludesSelf || index !== studentIndex));
    if (fixedTargetIndexes?.length) {
      const fixed = [...new Set(fixedTargetIndexes)]
        .filter((index) => active.has(index) && builds[index]?.position === "striker" && (!target.excludesSelf || index !== studentIndex));
      return indexes.length === fixed.length && indexes.every((index) => fixed.includes(index));
    }
    return exactTargetCount !== undefined
      ? indexes.length === exactTargetCount
      : indexes.length > 0 && indexes.length <= (target.count ?? 3);
  }
  return true;
}

function recommendedPlayMode(build: TimelineStudentBuild | undefined): CostTrackEntry["playMode"] {
  return build?.exCostEffects?.some((effect) => effect.type === "copiedExBaseCost") ? "copy" : "normal";
}

function costEffectUses(effect: SkillCostEffect, level: number) {
  return Math.max(1, Math.round(effect.usesByLevel[Math.max(0, Math.min(effect.usesByLevel.length - 1, level - 1))] ?? effect.uses ?? 1));
}

function directGrantAmount(effect: SkillCostEffect, level: number, activeCount: number, conditionCount?: number) {
  const value = costEffectValue(effect, level);
  if (effect.formula === "perRosterMember") return value * activeCount;
  if (effect.formula === "scaledByCondition") return value * Math.max(0, conditionCount ?? 0);
  return value;
}

function costEffectTargets(effect: SkillCostEffect, sourceIndex: number, effectTargetIndex: number | undefined, active: Set<number>, builds: TimelineStudentBuild[], effectTargetIndexes: number[] = []) {
  const all = [...active];
  switch (effect.target.scope) {
    case "self": return active.has(sourceIndex) ? [sourceIndex] : [];
    case "allAllies": return all;
    case "allAlliesExceptSelf": return all.filter((index) => index !== sourceIndex);
    case "selectedStrikers":
      return [...new Set(effectTargetIndexes)]
        .filter((index) => active.has(index) && (!effect.target.excludesSelf || index !== sourceIndex) && builds[index]?.position === "striker")
        .slice(0, effect.target.count ?? 3);
    case "selectedAlly":
      return Number.isInteger(effectTargetIndex) && active.has(effectTargetIndex!) && (!effect.target.excludesSelf || effectTargetIndex !== sourceIndex) ? [effectTargetIndex!] : [];
    default: return [];
  }
}

function discountedExCost(baseCost: number, studentIndex: number, discounts: Map<number, ActiveDiscount[]>) {
  return (discounts.get(studentIndex) || []).reduce((cost, discount) => discount.type === "costDiscountPercent"
    ? Math.ceil(Math.max(0, cost * (1 + discount.value / 100)) - 0.000001)
    : Math.max(0, cost + discount.value), baseCost);
}

function runtimeBaseExCost(studentIndex: number, builds: TimelineStudentBuild[], copiedCards: Map<number, number>, specialStates?: SpecialCardState[], second = 0, actionKey?: string) {
  const copiedTarget = copiedCards.get(studentIndex);
  if (copiedTarget !== undefined) return Math.max(0, (builds[copiedTarget]?.exCost ?? 0) - 1);
  if (specialStates) return resolveSpecialExAction(builds[studentIndex], specialStates[studentIndex], second, actionKey).baseCost;
  return builds[studentIndex]?.exCost ?? 0;
}

function resolveRuntimeExAction(studentIndex: number, builds: TimelineStudentBuild[], copiedCards: Map<number, number>, specialStates: SpecialCardState[], second: number, requestedKey?: string): ResolvedExAction {
  const copiedTarget = copiedCards.get(studentIndex);
  if (copiedTarget !== undefined) {
    const copiedBuild = builds[copiedTarget];
    return {
      key: "copied",
      label: `${copiedBuild?.name || "复制技能"}（复制）`,
      baseCost: Math.max(0, (copiedBuild?.exCost ?? 0) - 1),
      targeting: copiedBuild?.exTargeting,
      source: `复制 ${copiedBuild?.name || "目标学生"} 的 EX`
    };
  }
  return resolveSpecialExAction(builds[studentIndex], specialStates[studentIndex], second, requestedKey);
}

function optionalExtraCost(entry: CostTrackEntry, build: TimelineStudentBuild | undefined, studentIndex: number, discounts: Map<number, ActiveExtraCostDiscount[]>) {
  const effect = build?.exCostEffects?.find((candidate) => candidate.type === "extraCostLimit");
  if (!effect) return 0;
  const requested = clamp(Number(entry.extraCostSpent) || 0, 0, costEffectValue(effect, build?.exLevel ?? 1));
  const reduction = (discounts.get(studentIndex) || []).reduce((total, discount) => total + discount.value, 0);
  return Math.max(0, requested - reduction);
}

function consumeDiscounts(studentIndex: number, discounts: Map<number, ActiveDiscount[]>) {
  const remaining = (discounts.get(studentIndex) || [])
    .map((discount) => ({ ...discount, remainingUses: discount.remainingUses - 1 }))
    .filter((discount) => discount.remainingUses > 0);
  if (remaining.length) discounts.set(studentIndex, remaining);
  else discounts.delete(studentIndex);
}

function consumeExtraCostDiscounts(studentIndex: number, discounts: Map<number, ActiveExtraCostDiscount[]>) {
  const remaining = (discounts.get(studentIndex) || [])
    .map((discount) => ({ ...discount, remainingUses: discount.remainingUses - 1 }))
    .filter((discount) => discount.remainingUses > 0);
  if (remaining.length) discounts.set(studentIndex, remaining);
  else discounts.delete(studentIndex);
}

function rotatePlayedCard(deck: number[], cardIndex: number) {
  const position = deck.indexOf(cardIndex);
  if (position < 0) return;
  deck.splice(position, 1);
  deck.push(cardIndex);
}

function overloadAllowance(studentIndex: number, second: number, overloads: Map<number, ActiveCostOverload[]>) {
  return (overloads.get(studentIndex) || [])
    .filter((effect) => second < effect.endSecond)
    .reduce((maximum, effect) => Math.max(maximum, effect.debtLimit), 0);
}

type ExAnimationWindow = {
  studentIndex: number;
  start: number;
  end: number;
  entryId: string;
  label: string;
};

type NsScheduleWindow = {
  studentIndex: number;
  sequence: number;
  plannedTrigger: number;
  actionStart: number;
  actionEnd: number;
  applicationStart: number;
  effectEnd: number;
  cancelled: boolean;
  interruptSecond?: number;
  cancelReason?: string;
  deferredBy: number;
  delayReasons: string[];
  actionTimingKnown: boolean;
  applicationTimingKnown: boolean;
};

type NsTimelineDrag = {
  studentIndex: number;
  sequence: number;
  pointerId: number;
  startClientX: number;
  startActionSecond: number;
  baseOwnDelay: number;
  previewOwnDelay: number;
  previewActionSecond: number;
  moved: boolean;
};

function buildExAnimationWindows(phase: CostTrackPhase, builds: TimelineStudentBuild[], duration: number): ExAnimationWindow[] {
  return phase.entries.flatMap((entry) => {
    if (entry.kind && entry.kind !== "play") return [];
    const studentIndex = findEntryStudentIndex(phase, entry);
    const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
    const start = resolveEntrySecond(entry, duration);
    if (studentIndex < 0 || skillSourceIndex < 0 || start === null) return [];
    const source = builds[skillSourceIndex];
    const actor = builds[studentIndex];
    const actionSeconds = source?.exActionSeconds ?? actor?.exActionSeconds;
    if (actionSeconds == null || actionSeconds <= 0) return [];
    return [{
      studentIndex,
      start: snapTimelineSecond(start, duration),
      end: snapTimelineSecond(Math.min(duration, start + actionSeconds), duration),
      entryId: entry.id,
      label: source?.name || actor?.name || `角色${studentIndex + 1}`
    }];
  }).filter((window) => window.end > window.start).sort((left, right) => left.start - right.start);
}

function isPlaceholderStudentBuild(build: TimelineStudentBuild) {
  return !build.studentId && /^角色[1-6]$/.test(build.name.trim());
}

function buildNsSchedule(phase: CostTrackPhase, builds: TimelineStudentBuild[], duration: number, exWindows = buildExAnimationWindows(phase, builds, duration)): NsScheduleWindow[] {
  const result: NsScheduleWindow[] = [];
  builds.forEach((build, studentIndex) => {
    const skill = build.skills.ns;
    if (!build.name.trim() || isPlaceholderStudentBuild(build) || skill.timingMode === "always" || build.studentId === SPECIAL_STUDENT_IDS.ibukiSwimsuit) return;
    const planned: number[] = [];
    if (skill.timingMode === "manual") planned.push(skill.firstTriggerSeconds);
    else if (skill.timingMode === "event") {
      // Battle-start events are deterministic. Attack-count and other event
      // triggers must be placed by the user instead of being fabricated.
      if (skill.triggerType === "battleStart") planned.push(0);
      else if (skill.firstTriggerSeconds > 0) planned.push(skill.firstTriggerSeconds);
    }
    else if (skill.intervalSeconds > 0) {
      for (let second = skill.firstTriggerSeconds; second < duration && planned.length < 200; second += skill.intervalSeconds) planned.push(second);
    }
    const ownExWindows = exWindows.filter((window) => window.studentIndex === studentIndex);
    const delayPoints = [...(skill.nsDelayPoints || [])].sort((left, right) => left.atSecond - right.atSecond);
    const legacyDelayTargets = new Map<string, number>();
    delayPoints.filter((point) => !point.targetSequence).forEach((point) => {
      if (!planned.length) return;
      const closestIndex = planned.reduce((bestIndex, trigger, index) => (
        Math.abs(trigger - point.atSecond) < Math.abs(planned[bestIndex] - point.atSecond) ? index : bestIndex
      ), 0);
      legacyDelayTargets.set(point.id, closestIndex + 1);
    });
    let cumulativeScheduleDelay = 0;
    planned.forEach((rawTrigger, activationIndex) => {
      const sequence = activationIndex + 1;
      const plannedTrigger = snapTimelineSecond(rawTrigger, duration);
      const actionTimingKnown = skill.actionSeconds != null;
      const applicationTimingKnown = skill.firstApplicationSeconds != null;
      const actionDuration = Math.max(0, skill.actionSeconds ?? 0);
      const applicationDelay = Math.max(0, skill.firstApplicationSeconds ?? skill.actionSeconds ?? 0);
      const delayReasons: string[] = [];
      let actionStart = plannedTrigger + cumulativeScheduleDelay;
      if (cumulativeScheduleDelay > 0.0005) {
        delayReasons.push(`继承前序 NS 延后 +${formatFrameSecond(cumulativeScheduleDelay)}s`);
      }

      const updateCumulativeScheduleDelay = () => {
        cumulativeScheduleDelay = Math.max(
          cumulativeScheduleDelay,
          Math.max(0, actionStart - plannedTrigger),
        );
      };

      // An NS whose trigger falls inside this student's EX action animation waits
      // for that animation. EX effect coverage is deliberately not used here.
      const queueAfterEx = () => {
        let moved = true;
        while (moved) {
          moved = false;
          const occupying = ownExWindows.find((window) => actionStart >= window.start - 0.0005 && actionStart < window.end - 0.0005);
          if (occupying) {
            delayReasons.push(`等待 ${occupying.label} EX 动画结束`);
            actionStart = occupying.end;
            moved = true;
          }
        }
      };
      queueAfterEx();
      updateCumulativeScheduleDelay();

      let applicationStart = actionStart + applicationDelay;
      // Apply each adjustment once at its target activation. Its resulting
      // offset is inherited by every later NS instead of being reapplied.
      const activationDelayPoints = delayPoints.filter((point) => (
        point.targetSequence === sequence || (!point.targetSequence && legacyDelayTargets.get(point.id) === sequence)
      ));
      for (const point of activationDelayPoints) {
        const delay = Math.max(0, point.delaySeconds);
        if (delay <= 0) continue;
        actionStart += delay;
        applicationStart += delay;
        delayReasons.push(`第 ${sequence} 次起：${point.reason || "手动延后"} +${formatFrameSecond(delay)}s`);
      }
      queueAfterEx();
      updateCumulativeScheduleDelay();
      applicationStart = actionStart + applicationDelay;

      // Once the NS action has started, an EX beginning before the first NS
      // application cancels this activation. Later cycles retain any accumulated delay.
      const interrupting = ownExWindows.find((window) => window.start > actionStart + 0.0005 && window.start < applicationStart - 0.0005);
      const cancelled = Boolean(interrupting);
      const effectEnd = snapTimelineSecond(Math.min(duration, applicationStart + Math.max(0, skill.durationSeconds)), duration);
      result.push({
        studentIndex,
        sequence,
        plannedTrigger,
        actionStart: snapTimelineSecond(actionStart, duration),
        actionEnd: snapTimelineSecond(Math.min(duration, actionStart + actionDuration), duration),
        applicationStart: snapTimelineSecond(applicationStart, duration),
        effectEnd,
        cancelled,
        interruptSecond: interrupting?.start,
        cancelReason: interrupting ? `${interrupting.label} EX 在 NS 首次生效前开始，本轮 NS 被打断` : undefined,
        deferredBy: Math.max(0, actionStart - plannedTrigger),
        delayReasons,
        actionTimingKnown,
        applicationTimingKnown
      });
    });
  });
  return result.sort((left, right) => left.plannedTrigger - right.plannedTrigger || left.studentIndex - right.studentIndex);
}

function buildRuntimeCostEffects(phase: CostTrackPhase, builds: TimelineStudentBuild[], duration: number) {
  const events: RuntimeCostEffectEvent[] = [];
  const recoveryBuffs: TimedRecoveryBuff[] = [];
  const exAnimationWindows = buildExAnimationWindows(phase, builds, duration);
  const nsSchedule = buildNsSchedule(phase, builds, duration, exAnimationWindows);
  builds.forEach((build, sourceIndex) => {
    (["ns", "ps", "ss"] as SkillTrackKind[]).forEach((kind) => {
      const skill = build.skills[kind];
      const effects = skillCostEffects(build, kind);
      if (kind === "ns") {
        for (const window of nsSchedule.filter((item) => item.studentIndex === sourceIndex && !item.cancelled)) {
          for (const effect of effects) {
            if (effect.type === "recoveryBase" || effect.type === "recoveryPercent") continue;
            const effectSecond = effect.applySeconds == null
              ? window.applicationStart
              : window.actionStart + effect.applySeconds;
            events.push({
              second: snapTimelineSecond(Math.min(duration, effectSecond), duration),
              sourceIndex,
              effect,
              level: skill.level,
              conditionCount: window.sequence
            });
          }
        }
        return;
      }
      const starts: number[] = [];
      // Battle-start effects are automatic game events. Keep them active even
      // if an older saved phase stored a manual/event editor mode.
      if (skill.triggerType === "battleStart") starts.push(skill.firstTriggerSeconds || 0);
      else if (skill.timingMode === "always") starts.push(0);
      else if (skill.timingMode === "manual") starts.push(skill.firstTriggerSeconds);
      else if (skill.timingMode === "interval" && skill.intervalSeconds > 0) {
        for (let second = skill.firstTriggerSeconds; second <= duration; second += skill.intervalSeconds) {
          starts.push(second);
          if (starts.length > 200) break;
        }
      }
      for (const [activationIndex, start] of [...new Set(starts)].entries()) for (const effect of effects) {
        if (effect.type === "recoveryBase" || effect.type === "recoveryPercent") continue;
        const applyDelay = effect.applySeconds ?? skill.firstApplicationSeconds ?? 0;
        events.push({ second: start + applyDelay, sourceIndex, effect, level: skill.level, conditionCount: activationIndex + 1 });
      }
    });
  });
  phase.entries.forEach((entry) => {
    if (entry.kind && entry.kind !== "play") return;
    const sourceIndex = findEntryStudentIndex(phase, entry);
    const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
    const start = resolveEntrySecond(entry, duration);
    if (sourceIndex < 0 || skillSourceIndex < 0 || start === null) return;
    for (const effect of builds[skillSourceIndex]?.exCostEffects || []) {
      const second = start + (effect.applySeconds ?? 0);
      if (effect.type === "recoveryBase" || effect.type === "recoveryPercent") {
        recoveryBuffs.push({ start: second, end: second + (effect.durationSeconds ?? 0), sourceIndex, sourceEntryId: entry.id, type: effect.type, value: costEffectValue(effect, builds[skillSourceIndex].exLevel), target: effect.target, effectTargetIndex: entry.effectTargetIndex, effectTargetIndexes: entry.effectTargetIndexes });
      } else {
        events.push({ second, sourceIndex, sourceEntryId: entry.id, effect, level: builds[skillSourceIndex].exLevel, effectTargetIndex: entry.effectTargetIndex, effectTargetIndexes: entry.effectTargetIndexes, conditionCount: entry.costConditionCount });
      }
    }
  });
  return { events, recoveryBuffs, nsSchedule, exAnimationWindows };
}

function skillIsActive(skill: StudentSkillTrack, elapsed: number, kind?: SkillTrackKind, studentIndex?: number, nsSchedule?: NsScheduleWindow[]) {
  if (kind === "ns" && studentIndex !== undefined && nsSchedule) {
    return nsSchedule.some((window) => window.studentIndex === studentIndex && !window.cancelled && elapsed >= window.applicationStart && elapsed < window.effectEnd);
  }
  if (skill.timingMode === "always") return true;
  if (skill.timingMode === "event") return false;
  if (skill.timingMode === "manual") return elapsed >= skill.firstTriggerSeconds && elapsed < skill.firstTriggerSeconds + skill.durationSeconds;
  if (elapsed < skill.firstTriggerSeconds || skill.intervalSeconds <= 0) return false;
  return (elapsed - skill.firstTriggerSeconds) % skill.intervalSeconds < skill.durationSeconds;
}

function skillCostEffects(build: TimelineStudentBuild, kind: SkillTrackKind) {
  const base = build.skills[kind].costEffects || [];
  return kind === "ns" && build.gearNsEnabled ? [...base, ...(build.gearNsCostEffects || [])] : base;
}

function recoveryPerSecond(active: Set<number>, builds: TimelineStudentBuild[], settings: CostTrackSettings, elapsed: number, recoveryBuffs: TimedRecoveryBuff[] = [], legalPlayIds: Set<string> = new Set(), specialStates?: SpecialCardState[], nsSchedule?: NsScheduleWindow[]) {
  const flatByTarget = new Map<number, number>();
  const percentByTarget = new Map<number, number>();
  for (const index of active) {
    const build = builds[index];
    if (!build) continue;
    for (const kind of ["ns", "ps", "ss"] as SkillTrackKind[]) {
      const skill = build.skills[kind];
      if (!skillIsActive(skill, elapsed, kind, index, nsSchedule)) continue;
      const effects = skillCostEffects(build, kind).filter((effect) => effect.type === "recoveryBase" || effect.type === "recoveryPercent");
      if (effects.length) {
        for (const effect of effects) {
          const value = conditionedCostEffectValue(effect, skill.level, index, active, builds, skill.costConditionCount);
          for (const target of costEffectTargets(effect, index, undefined, active, builds)) {
            const values = effect.type === "recoveryBase" ? flatByTarget : percentByTarget;
            values.set(target, (values.get(target) || 0) + value);
          }
        }
      } else {
        if (skill.recoveryEffectType === "flatSelf") flatByTarget.set(index, (flatByTarget.get(index) || 0) + skill.recoveryValue);
        if (skill.recoveryEffectType === "percentTeam") for (const target of active) percentByTarget.set(target, (percentByTarget.get(target) || 0) + skill.recoveryValue);
      }
    }
  }
  for (const buff of recoveryBuffs) {
    if (!legalPlayIds.has(buff.sourceEntryId) || elapsed < buff.start || elapsed >= buff.end) continue;
    const effect = { target: buff.target } as SkillCostEffect;
    for (const target of costEffectTargets(effect, buff.sourceIndex, buff.effectTargetIndex, active, builds, buff.effectTargetIndexes)) {
      const values = buff.type === "recoveryBase" ? flatByTarget : percentByTarget;
      values.set(target, (values.get(target) || 0) + buff.value);
    }
  }
  if (specialStates) for (const index of active) {
    const state = specialStates[index];
    if (builds[index]?.studentId !== SPECIAL_STUDENT_IDS.noaPajama || !state) continue;
    if (elapsed >= state.recoveryBuffStart && elapsed < state.recoveryBuffUntil) {
      flatByTarget.set(index, (flatByTarget.get(index) || 0) + state.recoveryBuffValue);
    }
  }
  let total = settings.flatRecoveryBonus * (1 + settings.recoveryBonusPercent / 100);
  for (const index of active) {
    const personal = (builds[index]?.baseRecovery || 0) + (flatByTarget.get(index) || 0);
    total += personal * (1 + (settings.recoveryBonusPercent + (percentByTarget.get(index) || 0)) / 100);
  }
  return total / 10000;
}

type CostSimulation = {
  states: SimulatedState[];
  curve: Array<{ second: number; cost: number }>;
};

type TrackRuntimeState = SimulatedState & {
  active: Set<number>;
  deck: number[];
  hand: number[];
  copiedCards: Map<number, number>;
  specialStates: SpecialCardState[];
  availableActions: ResolvedExAction[][];
  actionCosts: Array<Array<{ key: string; cost: number }>>;
  nextCosts: number[];
  baseNextCosts: number[];
  nextCostSources: string[][];
  extraCostReductions: number[];
  debtAllowances: number[];
  appliedCostEffects: Array<{ second: number; sourceIndex: number; type: SkillCostEffect["type"]; targets: number[] }>;
};

function advanceCost(cost: number, from: number, to: number, active: Set<number>, builds: TimelineStudentBuild[], settings: CostTrackSettings, maxCost: number, recoveryBuffs: TimedRecoveryBuff[] = [], legalPlayIds: Set<string> = new Set(), specialStates?: SpecialCardState[], nsSchedule?: NsScheduleWindow[]) {
  if (to <= from) return cost;
  let next = cost;
  for (let frame = timelineFrame(from); frame < timelineFrame(to); frame += 1) {
    const start = Math.max(from, frameSecond(frame));
    const end = Math.min(to, frameSecond(frame + 1));
    if (end > start) next = Math.min(maxCost, next + (end - start) * recoveryPerSecond(active, builds, settings, start, recoveryBuffs, legalPlayIds, specialStates, nsSchedule));
  }
  return next;
}

function trackStateAt(phase: CostTrackPhase, settings: CostTrackSettings, targetSecond: number, excludedEntryId?: string): TrackRuntimeState {
  const targetFrameSecond = frameSecond(timelineFrame(targetSecond));
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const active = new Set(phase.students.map((name, index) => name.trim() ? index : -1).filter((index) => index >= 0));
  const deck = initialDeckOrder(phase);
  const copiedCards = new Map<number, number>();
  const specialStates = createSpecialCardStates(builds);
  const rosterS4Count = builds.filter((build, index) => active.has(index) && build.position === "special" && build.weaponStar >= 4).length;
  const maxCost = Math.min(11, 10 + Math.max(settings.specialS4Count, rosterS4Count) * 0.5);
  const costRuntime = buildRuntimeCostEffects(phase, builds, settings.durationSeconds);
  const timedEntries = phase.entries
    .filter((entry) => entry.id !== excludedEntryId)
    .map((entry, order) => {
      const resolved = resolveEntrySecond(entry, settings.durationSeconds);
      return { kind: "entry" as const, entry, order, second: resolved === null ? null : frameSecond(timelineFrame(resolved)) };
    })
    .filter((item): item is { kind: "entry"; entry: CostTrackEntry; order: number; second: number } => item.second !== null && item.second <= targetFrameSecond);
  const timedEffects = costRuntime.events
    .filter(
      (effect) =>
        timelineFrame(effect.second) <= timelineFrame(targetFrameSecond) &&
        (excludedEntryId === undefined || effect.sourceEntryId !== excludedEntryId)
    )
    .map((effect, order) => ({ kind: "effect" as const, effect, order: 10000 + order, second: frameSecond(timelineFrame(effect.second)) }));
  const timed = [...timedEntries, ...timedEffects].sort((left, right) => left.second - right.second || left.order - right.order);
  const discounts = new Map<number, ActiveDiscount[]>();
  const extraCostDiscounts = new Map<number, ActiveExtraCostDiscount[]>();
  const overloads = new Map<number, ActiveCostOverload[]>();
  const legalPlayIds = new Set<string>();
  const appliedCostEffects: TrackRuntimeState["appliedCostEffects"] = [];
  let cursor = 0;
  let cost = clamp(settings.startCost, 0, maxCost);
  for (const item of timed) {
    cost = advanceCost(cost, cursor, item.second, active, builds, settings, maxCost, costRuntime.recoveryBuffs, legalPlayIds, specialStates, costRuntime.nsSchedule);
    cursor = item.second;
    if (item.kind === "effect") {
      const runtimeEffect = item.effect;
      if (runtimeEffect.sourceEntryId && !legalPlayIds.has(runtimeEffect.sourceEntryId)) continue;
      const value = runtimeEffect.effect.type === "directGrant"
        ? directGrantAmount(runtimeEffect.effect, runtimeEffect.level, active.size, runtimeEffect.conditionCount)
        : runtimeCostEffectValue(runtimeEffect.effect, runtimeEffect.level, runtimeEffect.conditionCount);
      if (runtimeEffect.effect.type === "directGrant") {
        cost = Math.min(maxCost, cost + value);
      } else if (runtimeEffect.effect.type === "costDiscountFlat" || runtimeEffect.effect.type === "costDiscountPercent") {
        const targets = costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes);
        appliedCostEffects.push({ second: item.second, sourceIndex: runtimeEffect.sourceIndex, type: runtimeEffect.effect.type, targets });
        for (const target of targets) {
          const current = discounts.get(target) || [];
          current.push({ type: runtimeEffect.effect.type, value, remainingUses: costEffectUses(runtimeEffect.effect, runtimeEffect.level), source: builds[runtimeEffect.sourceIndex]?.name || "费用效果" });
          discounts.set(target, current);
        }
      } else if (runtimeEffect.effect.type === "extraCostDiscount") {
        for (const target of costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes)) {
          const current = extraCostDiscounts.get(target) || [];
          current.push({ value, remainingUses: costEffectUses(runtimeEffect.effect, runtimeEffect.level), source: builds[runtimeEffect.sourceIndex]?.name || "额外费用减免" });
          extraCostDiscounts.set(target, current);
        }
      } else if (runtimeEffect.effect.type === "costOverload") {
        for (const target of costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes)) {
          const current = overloads.get(target) || [];
          current.push({ debtLimit: value, endSecond: item.second + (runtimeEffect.effect.durationSeconds ?? 0), source: builds[runtimeEffect.sourceIndex]?.name || "COST 超载" });
          overloads.set(target, current);
        }
      }
      continue;
    }
    const entry = item.entry;
    if (entry.kind === "death") {
      const deadIndex = findEntryStudentIndex(phase, entry);
      if (active.delete(deadIndex)) {
        const position = deck.indexOf(deadIndex);
        if (position >= 0) deck.splice(position, 1);
        copiedCards.delete(deadIndex);
      }
      continue;
    }
    if (entry.kind && entry.kind !== "play") continue;
    const cardIndex = findEntryStudentIndex(phase, entry);
    const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
    const action = resolveRuntimeExAction(cardIndex, builds, copiedCards, specialStates, item.second, entry.exActionKey);
    const spent = discountedExCost(runtimeBaseExCost(cardIndex, builds, copiedCards, specialStates, item.second, action.key), cardIndex, discounts)
      + optionalExtraCost(entry, builds[skillSourceIndex], cardIndex, extraCostDiscounts);
    const debtLimit = overloadAllowance(cardIndex, item.second, overloads);
    const payment = resolveCostPayment(cost, spent, debtLimit);
    const legal = cardIndex >= 0
      && active.has(cardIndex)
      && deck.slice(0, 3).includes(cardIndex)
      && (skillSourceIndex === cardIndex || copiedCards.get(cardIndex) === skillSourceIndex)
      && hasValidSelectableTarget(entry, cardIndex, active, builds, action.targeting, action.exactTargetCount, action.fixedTargetIndexes)
      && payment.enough;
    if (!legal) continue;
    cost -= spent;
    legalPlayIds.add(entry.id);
    consumeDiscounts(cardIndex, discounts);
    consumeExtraCostDiscounts(cardIndex, extraCostDiscounts);
    notifySpecialStatesOfExPlay(builds, specialStates, cardIndex);
    const specialMode = applySpecialCardOutcome(builds[cardIndex], specialStates[cardIndex], action, item.second, entry);
    const effectiveMode = copiedCards.has(cardIndex) ? "normal" : specialMode || entry.playMode || "normal";
    if (effectiveMode === "copy" && Number.isInteger(entry.copyTargetIndex)) {
      copiedCards.set(cardIndex, entry.copyTargetIndex!);
    } else if (effectiveMode !== "lock") {
      rotatePlayedCard(deck, cardIndex);
      copiedCards.delete(cardIndex);
    }
  }
  cost = advanceCost(cost, cursor, targetFrameSecond, active, builds, settings, maxCost, costRuntime.recoveryBuffs, legalPlayIds, specialStates, costRuntime.nsSchedule);
  const availableActions = builds.map((build, index) => copiedCards.has(index)
    ? [resolveRuntimeExAction(index, builds, copiedCards, specialStates, targetFrameSecond)]
    : specialExActions(build, specialStates[index], targetFrameSecond));
  const baseNextCosts = availableActions.map((actions) => actions[0]?.baseCost ?? 0);
  const actionCosts = availableActions.map((actions, index) => actions.map((action) => ({
    key: action.key,
    cost: discountedExCost(action.baseCost, index, discounts)
  })));
  return {
    cost,
    activeCount: active.size,
    recoveryPerSecond: recoveryPerSecond(active, builds, settings, targetFrameSecond, costRuntime.recoveryBuffs, legalPlayIds, specialStates, costRuntime.nsSchedule),
    active,
    deck,
    hand: deck.slice(0, 3),
    copiedCards,
    specialStates,
    availableActions,
    actionCosts,
    nextCosts: actionCosts.map((actions) => actions[0]?.cost ?? 0),
    baseNextCosts,
    nextCostSources: builds.map((_, index) => [
      ...(availableActions[index]?.[0]?.source ? [availableActions[index][0].source!] : []),
      ...(specialCardStatus(builds[index], specialStates[index], targetFrameSecond, builds) ? [specialCardStatus(builds[index], specialStates[index], targetFrameSecond, builds)] : []),
      ...(discounts.get(index) || []).map((discount) => `${discount.source}：${discount.type === "costDiscountPercent" ? `${Math.abs(discount.value)}%` : `${Math.abs(discount.value)} COST`}（剩余 ${discount.remainingUses} 次）`)
    ]),
    extraCostReductions: builds.map((_, index) => (extraCostDiscounts.get(index) || []).reduce((total, discount) => total + discount.value, 0)),
    debtAllowances: builds.map((_, index) => overloadAllowance(index, targetFrameSecond, overloads)),
    appliedCostEffects
  };
}

type EntryRuntimePresentation = {
  state: TrackRuntimeState;
  studentIndex: number;
  action?: ResolvedExAction;
  baseCost: number;
  actualCost: number;
  debtAllowance: number;
  effectiveMode: "normal" | "lock" | "copy";
  reduced: boolean;
  loaned: boolean;
  legal: boolean;
  sources: string[];
  problem: string;
};

function entryRuntimePresentation(phase: CostTrackPhase, settings: CostTrackSettings, entry: CostTrackEntry): EntryRuntimePresentation | null {
  if (entry.kind && entry.kind !== "play") return null;
  const second = resolveEntrySecond(entry, settings.durationSeconds);
  if (second === null) return null;
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const studentIndex = findEntryStudentIndex(phase, entry);
  const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
  const state = trackStateAt(phase, settings, second, entry.id);
  if (studentIndex < 0 || skillSourceIndex < 0 || !builds[studentIndex] || !builds[skillSourceIndex]) return null;
  const action = state.availableActions[studentIndex]?.find((candidate) => candidate.key === entry.exActionKey)
    || state.availableActions[studentIndex]?.[0]
    || resolveSpecialExAction(builds[studentIndex], state.specialStates[studentIndex], second, entry.exActionKey);
  const actionCost = state.actionCosts[studentIndex]?.find((candidate) => candidate.key === action.key)?.cost
    ?? state.nextCosts[studentIndex]
    ?? action.baseCost;
  const extraLimit = builds[skillSourceIndex].exCostEffects?.find((effect) => effect.type === "extraCostLimit");
  const requestedExtra = extraLimit
    ? clamp(Number(entry.extraCostSpent) || 0, 0, costEffectValue(extraLimit, builds[skillSourceIndex].exLevel))
    : 0;
  const actualExtra = Math.max(0, requestedExtra - (state.extraCostReductions[studentIndex] || 0));
  const baseCost = action.baseCost + requestedExtra;
  const actualCost = actionCost + actualExtra;
  const debtAllowance = state.debtAllowances[studentIndex] || 0;
  const active = state.active.has(studentIndex);
  const inHand = state.hand.includes(studentIndex);
  const copiedSkillReady = skillSourceIndex === studentIndex || state.copiedCards.get(studentIndex) === skillSourceIndex;
  const validTarget = hasValidSelectableTarget(entry, studentIndex, state.active, builds, action.targeting, action.exactTargetCount, action.fixedTargetIndexes);
  const payment = resolveCostPayment(state.cost, actualCost, debtAllowance);
  const enoughCost = payment.enough;
  const loaned = payment.loaned;
  const problem = !active
    ? "角色不在场"
    : !inHand
      ? "不在当前 1/2/3 出牌区"
      : !copiedSkillReady
        ? "复制技能尚未准备好，请放在复制留位事件之后"
      : !validTarget
        ? "尚未选择有效的技能对象"
        : !enoughCost
          ? `COST 不足：当前 ${state.cost.toFixed(3)}，需要 ${actualCost.toFixed(1)}${debtAllowance > 0 ? `，可前借 ${debtAllowance.toFixed(1)}` : ""}`
          : "";
  const sources = [
    action.source,
    ...(state.nextCostSources[studentIndex] || []),
    ...(state.extraCostReductions[studentIndex] > 0 ? [`额外 COST 减免 ${state.extraCostReductions[studentIndex]}`] : []),
    ...(debtAllowance > 0 ? [`COST 超载：可前借 ${debtAllowance}`] : [])
  ].filter((source): source is string => Boolean(source));
  return {
    state,
    studentIndex,
    action,
    baseCost,
    actualCost,
    debtAllowance,
    effectiveMode: state.copiedCards.has(studentIndex) ? "normal" : action.forcedPlayMode || entry.playMode || "normal",
    reduced: actualCost + 0.0005 < baseCost,
    loaned,
    legal: !problem,
    sources: [...new Set(sources)],
    problem
  };
}

export function inspectCostTrackRuntime(phase: CostTrackPhase, targetSecond: number) {
  const settings = normalizeCostTrackSettings(phase.costTrackSettings);
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const state = trackStateAt(phase, settings, targetSecond);
  return {
    cost: state.cost,
    recoveryPerSecond: state.recoveryPerSecond,
    active: [...state.active],
    deck: [...state.deck],
    hand: [...state.hand],
    nextCosts: [...state.nextCosts],
    baseNextCosts: [...state.baseNextCosts],
    nextCostSources: state.nextCostSources.map((sources) => [...sources]),
    debtAllowances: [...state.debtAllowances],
    availableActions: state.availableActions.map((actions) => actions.map((action) => ({ ...action }))),
    specialStates: state.specialStates.map((specialState) => ({ ...specialState })),
    appliedCostEffects: state.appliedCostEffects,
    automaticCostEffects: buildRuntimeCostEffects(phase, builds, settings.durationSeconds).events
      .filter((event) => !event.sourceEntryId)
      .map((event) => ({
        second: event.second,
        sourceIndex: event.sourceIndex,
        type: event.effect.type,
        target: event.effect.target.scope,
        value: runtimeCostEffectValue(event.effect, event.level, event.conditionCount),
        targetIndexes: costEffectTargets(event.effect, event.sourceIndex, event.effectTargetIndex, state.active, builds, event.effectTargetIndexes),
        eligibleAtTarget: timelineFrame(event.second) <= timelineFrame(frameSecond(timelineFrame(targetSecond)))
      }))
  };
}

export function inspectCostTrackEntryAvailableCost(phase: CostTrackPhase, entryId: string) {
  const entry = phase.entries.find((candidate) => candidate.id === entryId);
  if (!entry) return null;
  const settings = normalizeCostTrackSettings(phase.costTrackSettings);
  const second = resolveEntrySecond(entry, settings.durationSeconds);
  if (second === null) return null;
  return trackStateAt(phase, settings, second, entry.id).cost;
}

export function inspectCostTrackEntryRuntime(phase: CostTrackPhase, entryId: string) {
  const entry = phase.entries.find((candidate) => candidate.id === entryId);
  if (!entry) return null;
  const runtime = entryRuntimePresentation(phase, normalizeCostTrackSettings(phase.costTrackSettings), entry);
  if (!runtime) return null;
  return {
    studentIndex: runtime.studentIndex,
    actionKey: runtime.action?.key,
    actionLabel: runtime.action?.label,
    baseCost: runtime.baseCost,
    actualCost: runtime.actualCost,
    debtAllowance: runtime.debtAllowance,
    effectiveMode: runtime.effectiveMode,
    reduced: runtime.reduced,
    loaned: runtime.loaned,
    legal: runtime.legal,
    sources: runtime.sources,
    problem: runtime.problem
  };
}

function buildCostSimulation(phase: CostTrackPhase, settings: CostTrackSettings): CostSimulation {
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const active = new Set(phase.students.map((name, index) => name.trim() ? index : -1).filter((index) => index >= 0));
  const deck = initialDeckOrder(phase);
  const rosterS4Count = builds.filter((build, index) => active.has(index) && build.position === "special" && build.weaponStar >= 4).length;
  const maxCost = Math.min(11, 10 + Math.max(settings.specialS4Count, rosterS4Count) * 0.5);
  const costRuntime = buildRuntimeCostEffects(phase, builds, settings.durationSeconds);
  const timedEntries = phase.entries
    .map((entry, order) => ({ kind: "entry" as const, entry, order, second: resolveEntrySecond(entry, settings.durationSeconds) }))
    .filter((item): item is { kind: "entry"; entry: CostTrackEntry; order: number; second: number } => item.second !== null);
  const timedEffects = costRuntime.events.map((effect, order) => ({ kind: "effect" as const, effect, order: 10000 + order, second: effect.second }));
  const timed = [...timedEntries, ...timedEffects].sort((a, b) => a.second - b.second || a.order - b.order);
  const totalFrames = timelineFrame(settings.durationSeconds);
  const states: SimulatedState[] = new Array(totalFrames + 1);
  const costJumps = new Map<number, { before: number; after: number }>();
  let cost = clamp(settings.startCost, 0, maxCost);
  let eventIndex = 0;
  const discounts = new Map<number, ActiveDiscount[]>();
  const extraCostDiscounts = new Map<number, ActiveExtraCostDiscount[]>();
  const overloads = new Map<number, ActiveCostOverload[]>();
  const legalPlayIds = new Set<string>();
  const copiedCards = new Map<number, number>();
  const specialStates = createSpecialCardStates(builds);
  for (let frame = 0; frame <= totalFrames; frame += 1) {
    const second = frameSecond(frame);
    if (frame > 0) {
      const previousSecond = frameSecond(frame - 1);
      cost = Math.min(maxCost, cost + (second - previousSecond) * recoveryPerSecond(active, builds, settings, previousSecond, costRuntime.recoveryBuffs, legalPlayIds, specialStates, costRuntime.nsSchedule));
    }
    const costBeforeEvents = cost;
    while (eventIndex < timed.length && timelineFrame(timed[eventIndex].second) <= frame) {
      const item = timed[eventIndex];
      if (item.kind === "effect") {
        const runtimeEffect = item.effect;
        if (!runtimeEffect.sourceEntryId || legalPlayIds.has(runtimeEffect.sourceEntryId)) {
          const value = runtimeEffect.effect.type === "directGrant"
            ? directGrantAmount(runtimeEffect.effect, runtimeEffect.level, active.size, runtimeEffect.conditionCount)
            : runtimeCostEffectValue(runtimeEffect.effect, runtimeEffect.level, runtimeEffect.conditionCount);
          if (runtimeEffect.effect.type === "directGrant") cost = Math.min(maxCost, cost + value);
          else if (runtimeEffect.effect.type === "costDiscountFlat" || runtimeEffect.effect.type === "costDiscountPercent") {
            for (const target of costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes)) {
              const current = discounts.get(target) || [];
              current.push({ type: runtimeEffect.effect.type, value, remainingUses: costEffectUses(runtimeEffect.effect, runtimeEffect.level), source: builds[runtimeEffect.sourceIndex]?.name || "费用效果" });
              discounts.set(target, current);
            }
          } else if (runtimeEffect.effect.type === "extraCostDiscount") {
            for (const target of costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes)) {
              const current = extraCostDiscounts.get(target) || [];
              current.push({ value, remainingUses: costEffectUses(runtimeEffect.effect, runtimeEffect.level), source: builds[runtimeEffect.sourceIndex]?.name || "额外费用减免" });
              extraCostDiscounts.set(target, current);
            }
          } else if (runtimeEffect.effect.type === "costOverload") {
            for (const target of costEffectTargets(runtimeEffect.effect, runtimeEffect.sourceIndex, runtimeEffect.effectTargetIndex, active, builds, runtimeEffect.effectTargetIndexes)) {
              const current = overloads.get(target) || [];
              current.push({ debtLimit: value, endSecond: item.second + (runtimeEffect.effect.durationSeconds ?? 0), source: builds[runtimeEffect.sourceIndex]?.name || "COST 超载" });
              overloads.set(target, current);
            }
          }
        }
        eventIndex += 1;
        continue;
      }
      const entry = item.entry;
      if (!entry.kind || entry.kind === "play") {
        const cardIndex = findEntryStudentIndex(phase, entry);
        const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
        const action = resolveRuntimeExAction(cardIndex, builds, copiedCards, specialStates, item.second, entry.exActionKey);
        const spent = discountedExCost(runtimeBaseExCost(cardIndex, builds, copiedCards, specialStates, item.second, action.key), cardIndex, discounts)
          + optionalExtraCost(entry, builds[skillSourceIndex], cardIndex, extraCostDiscounts);
        const debtLimit = overloadAllowance(cardIndex, item.second, overloads);
        const payment = resolveCostPayment(cost, spent, debtLimit);
        const legal = cardIndex >= 0
          && active.has(cardIndex)
          && deck.slice(0, 3).includes(cardIndex)
          && (skillSourceIndex === cardIndex || copiedCards.get(cardIndex) === skillSourceIndex)
          && hasValidSelectableTarget(entry, cardIndex, active, builds, action.targeting, action.exactTargetCount, action.fixedTargetIndexes)
          && payment.enough;
        if (legal) {
          cost -= spent;
          legalPlayIds.add(entry.id);
          consumeDiscounts(cardIndex, discounts);
          consumeExtraCostDiscounts(cardIndex, extraCostDiscounts);
          notifySpecialStatesOfExPlay(builds, specialStates, cardIndex);
          const specialMode = applySpecialCardOutcome(builds[cardIndex], specialStates[cardIndex], action, item.second, entry);
          const effectiveMode = copiedCards.has(cardIndex) ? "normal" : specialMode || entry.playMode || "normal";
          if (effectiveMode === "copy" && Number.isInteger(entry.copyTargetIndex)) copiedCards.set(cardIndex, entry.copyTargetIndex!);
          if (effectiveMode !== "lock" && effectiveMode !== "copy") {
            rotatePlayedCard(deck, cardIndex);
            copiedCards.delete(cardIndex);
          }
        }
      }
      if (entry.kind === "death") {
        const deadIndex = findEntryStudentIndex(phase, entry);
        if (active.delete(deadIndex)) {
          const position = deck.indexOf(deadIndex);
          if (position >= 0) deck.splice(position, 1);
        }
      }
      eventIndex += 1;
    }
    if (Math.abs(cost - costBeforeEvents) > 0.000001) costJumps.set(frame, { before: costBeforeEvents, after: cost });
    states[frame] = { cost, activeCount: active.size, recoveryPerSecond: recoveryPerSecond(active, builds, settings, second, costRuntime.recoveryBuffs, legalPlayIds, specialStates, costRuntime.nsSchedule) };
  }

  const curveStep = Math.max(1, Math.floor(totalFrames / 480));
  const curve: Array<{ second: number; cost: number }> = [];
  const curveFrames = new Set<number>();
  for (let frame = 0; frame <= totalFrames; frame += curveStep) curveFrames.add(frame);
  curveFrames.add(totalFrames);
  for (const frame of costJumps.keys()) curveFrames.add(frame);
  for (const frame of [...curveFrames].sort((left, right) => left - right)) {
    const jump = costJumps.get(frame);
    if (jump) curve.push({ second: frameSecond(frame), cost: jump.before });
    curve.push({ second: frameSecond(frame), cost: jump?.after ?? states[frame].cost });
  }
  return { states, curve };
}

type TrackIssue = {
  severity: "error" | "warning";
  message: string;
  entryId?: string;
};

type TrackValidation = {
  valid: boolean;
  issues: TrackIssue[];
  entryIssues: Map<string, TrackIssue[]>;
};

function initialDeckOrder(phase: CostTrackPhase) {
  const roster = phase.students.map((name, index) => name.trim() ? index : -1).filter((index) => index >= 0);
  const configured = (phase.deckOrder?.length ? phase.deckOrder : phase.selectedCards) || [];
  const selected = configured.filter((index) => roster.includes(index));
  const used = new Set(selected);
  return [...selected, ...roster.filter((index) => !used.has(index))];
}

function findEntryStudentIndex(phase: CostTrackPhase, entry: CostTrackEntry) {
  if (Number.isInteger(entry.cardIndex) && entry.cardIndex! >= 0 && entry.cardIndex! < phase.students.length) return entry.cardIndex!;
  const cleanName = entry.card.replace(/（复制）$/, "").trim();
  return phase.students.findIndex((name) => name.trim() === cleanName);
}

function findEntrySkillSourceIndex(phase: CostTrackPhase, entry: CostTrackEntry) {
  if (Number.isInteger(entry.skillSourceIndex) && entry.skillSourceIndex! >= 0 && entry.skillSourceIndex! < phase.students.length) return entry.skillSourceIndex!;
  if (entry.playMode !== "copy" && entry.card.endsWith("（复制）")) {
    const copiedName = entry.card.replace(/（复制）$/, "").trim();
    const copiedIndex = phase.students.findIndex((name) => name.trim() === copiedName);
    if (copiedIndex >= 0) return copiedIndex;
  }
  return findEntryStudentIndex(phase, entry);
}

function addTrackIssue(issues: TrackIssue[], entryIssues: Map<string, TrackIssue[]>, issue: TrackIssue) {
  issues.push(issue);
  if (!issue.entryId) return;
  const current = entryIssues.get(issue.entryId) || [];
  current.push(issue);
  entryIssues.set(issue.entryId, current);
}

export function validateCostTrackPhase(phase: CostTrackPhase): TrackValidation {
  const settings = normalizeCostTrackSettings(phase.costTrackSettings);
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const costRuntime = buildRuntimeCostEffects(phase, builds, settings.durationSeconds);
  const active = new Set(phase.students.map((name, index) => name.trim() ? index : -1).filter((index) => index >= 0));
  const deck = initialDeckOrder(phase);
  const entryIssues = new Map<string, TrackIssue[]>();
  const issues: TrackIssue[] = [];
  const rosterS4Count = builds.filter((build, index) => active.has(index) && build.position === "special" && build.weaponStar >= 4).length;
  const maxCost = Math.min(11, 10 + Math.max(settings.specialS4Count, rosterS4Count) * 0.5);

  if (active.size === 0) addTrackIssue(issues, entryIssues, { severity: "error", message: "当前 P 没有出场角色" });
  if (!phase.deckOrder?.length && !phase.selectedCards?.length) addTrackIssue(issues, entryIssues, { severity: "error", message: "尚未锁定初始牌序" });
  if (!phase.entries.some((entry) => !entry.kind || entry.kind === "play")) addTrackIssue(issues, entryIssues, { severity: "error", message: "时间轴还没有任何出牌事件" });

  const timed = phase.entries
    .map((entry, order) => ({ entry, order, second: resolveEntrySecond(entry, settings.durationSeconds) }))
    .filter((item): item is { entry: CostTrackEntry; order: number; second: number } => item.second !== null)
    .sort((left, right) => left.second - right.second || left.order - right.order);
  for (const entry of phase.entries) {
    if (resolveEntrySecond(entry, settings.durationSeconds) === null) {
      addTrackIssue(issues, entryIssues, { severity: "error", entryId: entry.id, message: `${entryLabel(entry)} 尚未放入时间轴` });
    }
  }

  let cursor = 0;
  let cost = clamp(settings.startCost, 0, maxCost);
  let previousFrame = -1;
  for (const item of timed) {
    for (let frame = timelineFrame(cursor); frame < timelineFrame(item.second); frame += 1) {
      const start = frameSecond(frame);
      const end = Math.min(item.second, frameSecond(frame + 1));
      cost = Math.min(maxCost, cost + Math.max(0, end - start) * recoveryPerSecond(active, builds, settings, start, costRuntime.recoveryBuffs, new Set(), undefined, costRuntime.nsSchedule));
    }
    cursor = item.second;
    const currentFrame = timelineFrame(item.second);
    if (currentFrame === previousFrame) {
      addTrackIssue(issues, entryIssues, { severity: "warning", entryId: item.entry.id, message: "与上一事件处于同一 0.033s 输入帧" });
    }
    previousFrame = currentFrame;
    const runtimeBefore = trackStateAt(phase, settings, item.second, item.entry.id);

    if (item.entry.kind === "death") {
      const deadIndex = findEntryStudentIndex(phase, item.entry);
      if (deadIndex < 0 || !runtimeBefore.active.has(deadIndex)) addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: "送人目标当前不在场" });
      else {
        active.delete(deadIndex);
        const deckPosition = deck.indexOf(deadIndex);
        if (deckPosition >= 0) deck.splice(deckPosition, 1);
      }
      continue;
    }
    if (item.entry.kind && item.entry.kind !== "play") continue;

    const cardIndex = findEntryStudentIndex(phase, item.entry);
    const activeCard = cardIndex >= 0 && runtimeBefore.active.has(cardIndex);
    const inHand = activeCard && runtimeBefore.hand.includes(cardIndex);
    const skillSourceIndex = findEntrySkillSourceIndex(phase, item.entry);
    const copiedSkillReady = skillSourceIndex === cardIndex || runtimeBefore.copiedCards.get(cardIndex) === skillSourceIndex;
    if (!activeCard) {
      addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: "出牌角色不在当前队伍或已经退场" });
    } else if (!inHand) {
      addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: `${phase.students[cardIndex]} 不在当前出牌区 1/2/3` });
    } else if (!copiedSkillReady) {
      addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: "复制技能尚未准备好，请放在复制留位事件之后" });
    }

    const action = runtimeBefore.availableActions[cardIndex]?.find((candidate) => candidate.key === item.entry.exActionKey)
      || runtimeBefore.availableActions[cardIndex]?.[0]
      || resolveSpecialExAction(builds[cardIndex], runtimeBefore.specialStates[cardIndex], item.second, item.entry.exActionKey);
    const skillBuild = builds[skillSourceIndex];
    const extraLimit = skillBuild?.exCostEffects?.find((effect) => effect.type === "extraCostLimit");
    const requestedExtra = extraLimit ? clamp(Number(item.entry.extraCostSpent) || 0, 0, costEffectValue(extraLimit, skillBuild?.exLevel ?? 1)) : 0;
    const spent = (runtimeBefore.actionCosts[cardIndex]?.find((candidate) => candidate.key === action.key)?.cost ?? runtimeBefore.nextCosts[cardIndex] ?? builds[cardIndex]?.exCost ?? 0)
      + Math.max(0, requestedExtra - (runtimeBefore.extraCostReductions[cardIndex] ?? 0));
    const debtAllowance = runtimeBefore.debtAllowances[cardIndex] ?? 0;
    const payment = resolveCostPayment(runtimeBefore.cost, spent, debtAllowance);
    const enoughCost = payment.enough;
    if (!enoughCost) {
      addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: `费用不足：需要 ${spent.toFixed(1)}，当前 ${runtimeBefore.cost.toFixed(3)}${debtAllowance > 0 ? `，可前借 ${debtAllowance.toFixed(1)}` : ""}` });
    }

    let validCostTarget = true;
    const skillTarget = selectableSkillTarget(skillBuild, action.targeting);
    if (skillTarget?.scope === "selectedAlly") {
      const targetIndex = item.entry.effectTargetIndex;
      validCostTarget = Number.isInteger(targetIndex)
        && runtimeBefore.active.has(targetIndex!)
        && (!skillTarget.excludesSelf || targetIndex !== cardIndex);
      if (!validCostTarget) addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: "EX 技能尚未选择有效的友方施加对象" });
    } else if (skillTarget?.scope === "selectedStrikers") {
      const limit = skillTarget.count ?? 3;
      const targets = [...new Set(item.entry.effectTargetIndexes || [])]
        .filter((index) => runtimeBefore.active.has(index) && (!skillTarget.excludesSelf || index !== cardIndex) && builds[index]?.position === "striker");
      const fixedTargets = action.fixedTargetIndexes || [];
      validCostTarget = fixedTargets.length > 0
        ? targets.length === fixedTargets.length && targets.every((index) => fixedTargets.includes(index))
        : action.exactTargetCount !== undefined
          ? targets.length === action.exactTargetCount
          : targets.length > 0 && targets.length <= limit;
      if (!validCostTarget) addTrackIssue(issues, entryIssues, {
        severity: "error",
        entryId: item.entry.id,
        message: fixedTargets.length > 0
          ? `EX 技能对象必须是首次指定的好友：${fixedTargets.map((index) => builds[index]?.name || `角色${index + 1}`).join("、")}`
          : action.exactTargetCount !== undefined
          ? `EX 技能需要恰好选择 ${action.exactTargetCount} 名有效前锋`
          : `EX 技能需要选择 1 至 ${limit} 名有效前锋`
      });
    }

    const legalPlay = activeCard && inHand && copiedSkillReady && enoughCost && validCostTarget;
    if (legalPlay) {
      cost = runtimeBefore.cost - spent;
      const effectiveMode = runtimeBefore.copiedCards.has(cardIndex) ? "normal" : action.forcedPlayMode || item.entry.playMode || "normal";
      if (effectiveMode === "copy") {
        if (!Number.isInteger(item.entry.copyTargetIndex) || item.entry.copyTargetIndex === cardIndex || !active.has(item.entry.copyTargetIndex!)) {
          addTrackIssue(issues, entryIssues, { severity: "error", entryId: item.entry.id, message: "复制留位缺少有效的其他角色目标" });
        }
      } else if (effectiveMode !== "lock") {
        rotatePlayedCard(deck, cardIndex);
      }
    }
  }

  return { valid: issues.every((issue) => issue.severity !== "error"), issues, entryIssues };
}

export function TimelineCostTracks({
  phase,
  textPreview,
  onSettingsChange,
  onEntryChange,
  onEntryCreate,
  onSortEntries,
  onStudentBuildsChange,
  onRosterSizeChange,
  onDeckOrderChange,
  onMarkerCreate,
  onEntryDelete,
  onTimelineLockChange
}: {
  phase: CostTrackPhase;
  textPreview: string;
  onSettingsChange: (settings: CostTrackSettings) => void;
  onEntryChange: (id: string, patch: Partial<CostTrackEntry>) => void;
  onEntryCreate: (cardIndex: number, timelineSecond: number, costSpent: number, effectDurationSeconds: number, playMode: CostTrackEntry["playMode"], copyTargetIndex?: number, cardLabel?: string, effectTargetIndex?: number, effectTargetIndexes?: number[], exActionKey?: string, skillSourceIndex?: number) => void;
  onSortEntries: () => void;
  onStudentBuildsChange: (builds: TimelineStudentBuild[]) => void;
  onRosterSizeChange: (size: number) => void;
  onDeckOrderChange: (selectedCards: number[], deckOrder: number[]) => void;
  onMarkerCreate: (kind: "transition" | "retreat" | "finish" | "death", timelineSecond: number, cardIndex?: number) => void;
  onEntryDelete: (id: string) => void;
  onTimelineLockChange: (locked: boolean) => void;
}) {
  const settings = normalizeCostTrackSettings(phase.costTrackSettings);
  const builds = normalizeStudentBuilds(phase.studentBuilds, phase.students);
  const [playhead, setPlayhead] = useState(0);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [selectedStudentIndex, setSelectedStudentIndex] = useState(0);
  const [studentSearch, setStudentSearch] = useState("");
  const [draftPlayMode, setDraftPlayMode] = useState<"normal" | "lock" | "copy">("normal");
  const [draftCopyTargetIndex, setDraftCopyTargetIndex] = useState(0);
  const [draftEffectTargetIndex, setDraftEffectTargetIndex] = useState(0);
  const [draftEffectTargetIndexes, setDraftEffectTargetIndexes] = useState<number[]>([]);
  const [draftActionKeys, setDraftActionKeys] = useState<Record<number, string>>({});
  const [deathTargetIndex, setDeathTargetIndex] = useState(0);
  const [commitMessage, setCommitMessage] = useState("选择学生素材，再在合法时间点放入对应轨道");
  const [hoverPoint, setHoverPoint] = useState<{ second: number; clientX: number; clientY: number } | null>(null);
  const [pixelsPerSecond, setPixelsPerSecond] = useState(7);
  const [setupExpanded, setSetupExpanded] = useState(true);
  const [showNsTracks, setShowNsTracks] = useState(true);
  const [showTextPreview, setShowTextPreview] = useState(true);
  const [inspectorView, setInspectorView] = useState<"event" | "calculator">("event");
  const [eventManagerExpanded, setEventManagerExpanded] = useState(false);
  const timelineLocked = Boolean(phase.timelineLocked);
  const [nsDelayTargetSequence, setNsDelayTargetSequence] = useState<number | "auto">("auto");
  const [nsTimelineDrag, setNsTimelineDrag] = useState<NsTimelineDrag | null>(null);
  const nsTimelineDragRef = useRef<NsTimelineDrag | null>(null);
  const dragFrame = useRef<number | null>(null);
  const scrollShellRef = useRef<HTMLDivElement | null>(null);
  const duration = settings.durationSeconds;
  const safePlayhead = snapTimelineSecond(playhead, duration);
  const timelineRuntime = useMemo(() => buildRuntimeCostEffects(phase, builds, duration), [phase, builds, duration]);
  const rosterS4Count = builds.filter((build) => build.name.trim() && build.position === "special" && build.weaponStar >= 4).length;
  const maxCost = Math.min(11, 10 + Math.max(settings.specialS4Count, rosterS4Count) * 0.5);
  const initialMembers = phase.students.filter((name) => name.trim()).length;
  const rosterSize = Math.max(1, Math.min(6, Math.round(phase.rosterSize ?? initialMembers)));
  const initialActive = new Set(builds.map((build, index) => build.name.trim() ? index : -1).filter((index) => index >= 0));
  const initialRecovery = recoveryPerSecond(initialActive, builds, settings, 0, timelineRuntime.recoveryBuffs, new Set(), undefined, timelineRuntime.nsSchedule);
  const selectedBuild = builds[selectedStudentIndex];
  const selectedDatabaseStudent = selectedBuild?.studentId ? studentDatabase.find((student) => student.id === selectedBuild.studentId) || null : null;
  const selectedEntry = phase.entries.find((entry) => entry.id === selectedEntryId) || null;
  const selectedEntryStudentIndex = selectedEntry ? findEntryStudentIndex(phase, selectedEntry) : -1;
  const selectedEntrySkillSourceIndex = selectedEntry ? findEntrySkillSourceIndex(phase, selectedEntry) : -1;
  const selectedEntryBuild = selectedEntrySkillSourceIndex >= 0 ? builds[selectedEntrySkillSourceIndex] : undefined;
  const selectedEntryConditionalGrant = selectedEntryBuild?.exCostEffects?.find((effect) => effect.type === "directGrant" && effect.formula === "scaledByCondition");
  const selectedEntryExtraCost = selectedEntryBuild?.exCostEffects?.find((effect) => effect.type === "extraCostLimit");
  const selectedEntryPresentation = useMemo(
    () => selectedEntry ? entryRuntimePresentation(phase, normalizeCostTrackSettings(phase.costTrackSettings), selectedEntry) : null,
    [phase, selectedEntry]
  );
  const selectedEntryRuntime = selectedEntryPresentation?.state || null;
  const selectedEntryAction = selectedEntryPresentation?.action;
  const selectedEntrySkillTarget = selectableSkillTarget(selectedEntryBuild, selectedEntryAction?.targeting);
  const deferredPhase = useDeferredValue(phase);
  const deferredSettings = useMemo(() => normalizeCostTrackSettings(deferredPhase.costTrackSettings), [deferredPhase.costTrackSettings]);
  const validation = useMemo(() => validateCostTrackPhase(deferredPhase), [deferredPhase]);
  const timedEntries = phase.entries
    .map((entry, order) => ({ entry, order, second: resolveEntrySecond(entry, duration) }))
    .filter((item): item is { entry: CostTrackEntry; order: number; second: number } => item.second !== null)
    .sort((a, b) => a.second - b.second || a.order - b.order);
  const entryRuntimeMap = useMemo(() => {
    const runtimeMap = new Map<string, EntryRuntimePresentation>();
    const runtimeSettings = normalizeCostTrackSettings(phase.costTrackSettings);
    phase.entries.forEach((entry) => {
      const presentation = entryRuntimePresentation(phase, runtimeSettings, entry);
      if (presentation) runtimeMap.set(entry.id, presentation);
    });
    return runtimeMap;
  }, [phase]);
  const untimedEntries = phase.entries.filter((entry) => resolveEntrySecond(entry, duration) === null);
  const simulation = useMemo(() => buildCostSimulation(deferredPhase, deferredSettings), [deferredPhase, deferredSettings]);
  const playheadRuntime = useMemo(() => trackStateAt(phase, settings, safePlayhead), [phase, safePlayhead, settings]);
  const hoverRuntime = useMemo(() => hoverPoint ? trackStateAt(phase, settings, hoverPoint.second) : null, [hoverPoint, phase, settings]);
  const automaticCostEffectNotices = useMemo(() => timelineRuntime.events
    .filter((event) => !event.sourceEntryId
      && event.second > safePlayhead
      && event.second <= Math.min(duration, safePlayhead + 5)
      && (event.effect.type === "costDiscountFlat" || event.effect.type === "costDiscountPercent"))
    .slice(0, 4)
    .map((event) => {
      const value = runtimeCostEffectValue(event.effect, event.level, event.conditionCount);
      const amount = event.effect.type === "costDiscountPercent" ? `${Math.abs(value)}%` : `${Math.abs(value)} COST`;
      return `${builds[event.sourceIndex]?.name || "学生"}将在 ${formatFrameSecond(event.second)}s 生效：${TARGET_SCOPE_LABELS[event.effect.target.scope] || "指定对象"}下一次 EX -${amount}`;
    }), [timelineRuntime, builds, duration, safePlayhead]);
  const chartPoints = simulation.curve.map((point) => `${point.second / duration * 1000},${250 - point.cost / maxCost * 220}`).join(" ");
  const selectedEntryIssues = selectedEntry ? validation.entryIssues.get(selectedEntry.id) || [] : [];
  const canvasWidth = Math.max(920, Math.round(duration * pixelsPerSecond + TRACK_LABEL_WIDTH));
  const playheadFrame = timelineFrame(safePlayhead);
  const activeIndexes = builds.map((build, index) => build.name.trim() ? index : -1).filter((index) => index >= 0);
  const requiredOrderCount = Math.min(5, activeIndexes.length);
  const selectedOrder = (phase.selectedCards || []).filter((index) => activeIndexes.includes(index));
  const filteredStudents = useMemo(() => {
    const query = studentSearch.trim().toLocaleLowerCase("zh-CN");
    if (!query) return studentDatabase.slice(0, 18);
    return studentDatabase.filter((student) => [student.name, student.pathName, student.school].some((value) => value.toLocaleLowerCase("zh-CN").includes(query))).slice(0, 30);
  }, [studentSearch]);

  useEffect(() => {
    if (selectedStudentIndex >= rosterSize) setSelectedStudentIndex(rosterSize - 1);
  }, [rosterSize, selectedStudentIndex]);

  function chooseStudent(student: StudentDatabaseEntry) {
    const index = selectedStudentIndex;
    onStudentBuildsChange(builds.map((build, buildIndex) => buildIndex === index
      ? createStudentBuildFromDatabase(student, build, duration)
      : build));
    setStudentSearch("");
  }

  function toggleDeckStudent(index: number) {
    const current = selectedOrder;
    const next = current.includes(index)
      ? current.filter((item) => item !== index)
      : current.length < requiredOrderCount ? [...current, index] : current;
    const used = new Set(next);
    onDeckOrderChange(next, next.length === requiredOrderCount ? [...next, ...activeIndexes.filter((item) => !used.has(item))] : []);
  }

  function resetDeckOrder() {
    onDeckOrderChange([], []);
  }

  function runtimeCardName(studentIndex: number, runtime = playheadRuntime) {
    const copiedIndex = runtime.copiedCards.get(studentIndex);
    return copiedIndex === undefined ? builds[studentIndex]?.name || `角色${studentIndex + 1}` : `${builds[copiedIndex]?.name || `角色${copiedIndex + 1}`}（复制）`;
  }

  function selectedAction(runtime: TrackRuntimeState, studentIndex: number) {
    const actions = runtime.availableActions[studentIndex] || [];
    return actions.find((action) => action.key === draftActionKeys[studentIndex]) || actions[0];
  }

  function selectedActionCost(runtime: TrackRuntimeState, studentIndex: number, action: ResolvedExAction | undefined) {
    return runtime.actionCosts[studentIndex]?.find((item) => item.key === action?.key)?.cost
      ?? runtime.nextCosts[studentIndex]
      ?? builds[studentIndex]?.exCost
      ?? 0;
  }

  function patchSettings(patch: Partial<CostTrackSettings>) {
    onSettingsChange(normalizeCostTrackSettings({ ...settings, ...patch }));
  }

  function patchBuild(index: number, patch: Partial<TimelineStudentBuild>) {
    onStudentBuildsChange(builds.map((build, buildIndex) => buildIndex === index ? { ...build, ...patch } : build));
  }

  function patchSkill(index: number, kind: SkillTrackKind, patch: Partial<StudentSkillTrack>) {
    const build = builds[index];
    patchBuild(index, { skills: { ...build.skills, [kind]: normalizeSkillTrack({ ...build.skills[kind], ...patch }, kind) } });
  }

  function setNsTimelineDelay(index: number, sequence: number, delaySeconds: number) {
    const skill = builds[index].skills.ns;
    const targetWindow = timelineRuntime.nsSchedule.find((window) => window.studentIndex === index && window.sequence === sequence);
    if (!targetWindow) return;
    const nextDelay = frameSecond(timelineFrame(Math.max(0, delaySeconds)));
    const preserved = (skill.nsDelayPoints || []).filter((point) => point.targetSequence !== sequence);
    patchSkill(index, "ns", {
      nsDelayPoints: nextDelay > 0
        ? [...preserved, {
            id: `ns-drag-${index}-${sequence}`,
            atSecond: targetWindow.plannedTrigger,
            delaySeconds: nextDelay,
            reason: "时间轴拖动",
            targetSequence: sequence
          }]
        : preserved
    });
    setCommitMessage(nextDelay > 0
      ? `已将 ${builds[index].name || `角色${index + 1}`} 第 ${sequence} 次及后续 NS 顺延 ${formatFrameSecond(nextDelay)}s`
      : `已清除 ${builds[index].name || `角色${index + 1}`} 第 ${sequence} 次的手动顺延`);
  }

  function beginNsTimelineDrag(event: React.PointerEvent<HTMLButtonElement>, window: NsScheduleWindow) {
    event.stopPropagation();
    const baseOwnDelay = (builds[window.studentIndex].skills.ns.nsDelayPoints || [])
      .filter((point) => point.targetSequence === window.sequence)
      .reduce((sum, point) => sum + point.delaySeconds, 0);
    const next: NsTimelineDrag = {
      studentIndex: window.studentIndex,
      sequence: window.sequence,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startActionSecond: window.actionStart,
      baseOwnDelay,
      previewOwnDelay: baseOwnDelay,
      previewActionSecond: window.actionStart,
      moved: false
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    nsTimelineDragRef.current = next;
    setNsTimelineDrag(next);
    setSelectedStudentIndex(window.studentIndex);
    setNsDelayTargetSequence(window.sequence);
    setPlayhead(window.actionStart);
  }

  function moveNsTimelineDrag(event: React.PointerEvent<HTMLButtonElement>) {
    const current = nsTimelineDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const surface = event.currentTarget.closest(".cost-ns-lane-surface") as HTMLElement | null;
    if (!surface) return;
    const width = surface.getBoundingClientRect().width;
    if (width <= 0) return;
    const rawDelta = (event.clientX - current.startClientX) / width * duration;
    const snappedDelta = Math.round(rawDelta * 30) / 30;
    const previewOwnDelay = frameSecond(timelineFrame(Math.max(0, current.baseOwnDelay + snappedDelta)));
    const appliedDelta = previewOwnDelay - current.baseOwnDelay;
    const next: NsTimelineDrag = {
      ...current,
      previewOwnDelay,
      previewActionSecond: snapTimelineSecond(clamp(current.startActionSecond + appliedDelta, 0, duration), duration),
      moved: current.moved || Math.abs(event.clientX - current.startClientX) >= 2
    };
    nsTimelineDragRef.current = next;
    setNsTimelineDrag(next);
    setPlayhead(next.previewActionSecond);
  }

  function finishNsTimelineDrag(event: React.PointerEvent<HTMLButtonElement>) {
    const current = nsTimelineDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (current.moved) setNsTimelineDelay(current.studentIndex, current.sequence, current.previewOwnDelay);
    else setCommitMessage(`已选中 ${builds[current.studentIndex].name || `角色${current.studentIndex + 1}`} 第 ${current.sequence} 次 NS；按住深色动作段水平拖动即可顺延`);
    nsTimelineDragRef.current = null;
    setNsTimelineDrag(null);
  }

  function changeSkillLevel(index: number, kind: SkillTrackKind, level: number) {
    const skill = builds[index].skills[kind];
    const values = skill.recoveryValues || [];
    patchSkill(index, kind, { level, recoveryValue: values[Math.max(0, Math.min(values.length - 1, level - 1))] ?? skill.recoveryValue });
  }

  function setEntrySecond(entry: CostTrackEntry, second: number) {
    if (timelineLocked) {
      setCommitMessage("剪辑轴已锁定；先解锁轨道，才能修改事件位置");
      return;
    }
    const next = snapTimelineSecond(second, duration);
    let spent: number | undefined;
    if (!entry.kind || entry.kind === "play") {
      const cardIndex = findEntryStudentIndex(phase, entry);
      const state = trackStateAt(phase, settings, next, entry.id);
      const action = state.availableActions[cardIndex]?.find((candidate) => candidate.key === entry.exActionKey)
        || state.availableActions[cardIndex]?.[0]
        || resolveSpecialExAction(builds[cardIndex], state.specialStates[cardIndex], next, entry.exActionKey);
      spent = selectedActionCost(state, cardIndex, action);
      if (!state.active.has(cardIndex)) {
        setCommitMessage("不能移动：该学生在目标时间点未上阵或已经退场");
        return;
      }
      if (!state.hand.includes(cardIndex)) {
        setCommitMessage(`不能移动：${builds[cardIndex]?.name || "该学生"} 不在目标时间点的 1/2/3 出牌区`);
        return;
      }
      if (!resolveCostPayment(state.cost, spent, state.debtAllowances[cardIndex] || 0).enough) {
        setCommitMessage(`不能移动：当前 ${state.cost.toFixed(3)} COST，需要 ${spent.toFixed(1)}`);
        return;
      }
    }
    onEntryChange(entry.id, {
      timelineSecond: next,
      triggerValue: entry.triggerType === "time" ? formatCountdown(duration - next) : entry.triggerValue,
      ...((!entry.kind || entry.kind === "play") ? { costSpent: spent } : {})
    });
  }

  function seekFromPointer(event: React.PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setPlayhead(snapTimelineSecond((event.clientX - rect.left) / rect.width * duration, duration));
  }

  function zoomTimeline(nextPixelsPerSecond: number, anchorClientX?: number) {
    const shell = scrollShellRef.current;
    const next = clamp(Number(nextPixelsPerSecond.toFixed(2)), 4, 120);
    if (!shell || next === pixelsPerSecond) {
      setPixelsPerSecond(next);
      return;
    }
    const rect = shell.getBoundingClientRect();
    const localX = clamp((anchorClientX ?? rect.left + rect.width / 2) - rect.left, 0, rect.width);
    const anchorSecond = clamp((shell.scrollLeft + localX - TRACK_LABEL_WIDTH) / pixelsPerSecond, 0, duration);
    setPixelsPerSecond(next);
    requestAnimationFrame(() => {
      shell.scrollLeft = Math.max(0, TRACK_LABEL_WIDTH + anchorSecond * next - localX);
    });
  }

  function handleTimelineWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0025);
    zoomTimeline(pixelsPerSecond * factor, event.clientX);
  }

  function handleTimelineHover(event: React.PointerEvent<HTMLDivElement>) {
    const shell = scrollShellRef.current;
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    const second = snapTimelineSecond((event.clientX - rect.left + shell.scrollLeft - TRACK_LABEL_WIDTH) / pixelsPerSecond, duration);
    setHoverPoint({ second, clientX: event.clientX, clientY: event.clientY });
  }

  function focusEntry(entry: CostTrackEntry, second: number) {
    setSelectedEntryId(entry.id);
    setPlayhead(second);
    setInspectorView("event");
  }

  function beginDrag(event: React.PointerEvent<HTMLButtonElement>, entry: CostTrackEntry) {
    if (timelineLocked) {
      event.preventDefault();
      event.stopPropagation();
      const second = resolveEntrySecond(entry, duration);
      if (second !== null) focusEntry(entry, second);
      setCommitMessage("剪辑轴已锁定；事件栏仍可调整文字轴表达");
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const second = resolveEntrySecond(entry, duration);
    if (second !== null) focusEntry(entry, second);
    const surface = event.currentTarget.parentElement;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    const move = (pointer: PointerEvent) => {
      if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
      dragFrame.current = requestAnimationFrame(() => {
        setEntrySecond(entry, (pointer.clientX - rect.left) / rect.width * duration);
        dragFrame.current = null;
      });
    };
    const stop = () => {
      if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
      dragFrame.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
  }

  function placementProblem(cardIndex: number, second: number, actionKey?: string) {
    const state = trackStateAt(phase, settings, second);
    const build = builds[cardIndex];
    if (!build?.name.trim() || !state.active.has(cardIndex)) return "该学生未上阵或已经退场";
    if (state.deck.length === 0) return "尚未导入或锁定牌序";
    if (!state.hand.includes(cardIndex)) return `${build.name} 不在当前 1/2/3 出牌区`;
    const action = state.availableActions[cardIndex]?.find((candidate) => candidate.key === actionKey) || state.availableActions[cardIndex]?.[0];
    const requiredCost = selectedActionCost(state, cardIndex, action);
    const debt = state.debtAllowances[cardIndex] || 0;
    if (!resolveCostPayment(state.cost, requiredCost, debt).enough) return `COST 不足：当前 ${state.cost.toFixed(3)}，需要 ${requiredCost.toFixed(1)}`;
    return "";
  }

  function createMaterial(cardIndex: number, second: number) {
    const state = trackStateAt(phase, settings, second);
    const action = selectedAction(state, cardIndex);
    const problem = placementProblem(cardIndex, second, action?.key);
    const build = builds[cardIndex];
    if (!build?.name.trim()) return;
    const copiedIndex = state.copiedCards.get(cardIndex);
    const skillSourceIndex = copiedIndex ?? cardIndex;
    const skillBuild = builds[skillSourceIndex];
    const playMode = copiedIndex !== undefined ? "normal" : action?.forcedPlayMode || (recommendedPlayMode(build) === "copy" ? "copy" : draftPlayMode);
    const planningWarnings: string[] = problem ? [problem] : [];
    if (playMode === "copy" && (draftCopyTargetIndex === cardIndex || !state.active.has(draftCopyTargetIndex))) planningWarnings.push("复制留位缺少有效的其他角色目标");
    const skillTarget = selectableSkillTarget(skillBuild, action?.targeting);
    if (skillTarget?.scope === "selectedAlly" && (!state.active.has(draftEffectTargetIndex) || (skillTarget.excludesSelf && draftEffectTargetIndex === cardIndex))) planningWarnings.push(`${build.name} 的 EX 技能尚未选择有效友方目标`);
    let effectTargetIndexes = draftEffectTargetIndexes;
    if (build.studentId === SPECIAL_STUDENT_IDS.ibukiSwimsuit && action?.key === "friendBuff") {
      effectTargetIndexes = state.specialStates[cardIndex]?.ibukiFriendIndexes || [];
    }
    if (skillTarget?.scope === "selectedStrikers") {
      const limit = skillTarget.count ?? 3;
      effectTargetIndexes = [...new Set(effectTargetIndexes)]
        .filter((index) => state.active.has(index) && builds[index]?.position === "striker" && (!skillTarget.excludesSelf || index !== cardIndex))
        .slice(0, limit);
      const required = action?.exactTargetCount;
      if ((required !== undefined && effectTargetIndexes.length !== required) || (required === undefined && effectTargetIndexes.length === 0)) {
        planningWarnings.push(required !== undefined
          ? `${build.name} 的 ${action?.label || "EX"} 必须选择恰好 ${required} 名前锋`
          : `${build.name} 的 EX 技能需要至少选择一名前锋目标`);
      }
    }
    const cardLabel = playMode === "copy"
      ? `${build.name}复制给${builds[draftCopyTargetIndex]?.name || `角色${draftCopyTargetIndex + 1}`}`
      : copiedIndex === undefined ? build.name : `${builds[copiedIndex]?.name || `角色${copiedIndex + 1}`}（复制）`;
    const actualCost = selectedActionCost(state, cardIndex, action);
    onEntryCreate(cardIndex, second, actualCost, action?.effectDurationSeconds ?? skillBuild.exDurationSeconds, playMode, playMode === "copy" ? draftCopyTargetIndex : undefined, cardLabel, skillTarget?.scope === "selectedAlly" ? draftEffectTargetIndex : undefined, skillTarget?.scope === "selectedStrikers" ? effectTargetIndexes : undefined, action?.key, skillSourceIndex);
    setCommitMessage(planningWarnings.length > 0
      ? `${cardLabel} 已自由放置：${planningWarnings.join("；")}`
      : `${cardLabel} · ${action?.label || "EX"} 已放入 ${formatCountdown(duration - second)}，消耗 ${actualCost} COST`);
  }

  function dropMaterial(event: React.DragEvent<HTMLDivElement>, laneStudentIndex: number) {
    event.preventDefault();
    if (timelineLocked) {
      setCommitMessage("剪辑轴已锁定；解锁后才能继续添加技能素材");
      return;
    }
    const cardIndex = Number(event.dataTransfer.getData("application/x-bamt-card"));
    const rect = event.currentTarget.getBoundingClientRect();
    const second = snapTimelineSecond((event.clientX - rect.left) / rect.width * duration, duration);
    const runtime = trackStateAt(phase, settings, second);
    const skillSourceIndex = Number.isInteger(cardIndex) ? runtime.copiedCards.get(cardIndex) ?? cardIndex : -1;
    if (!Number.isInteger(cardIndex) || skillSourceIndex !== laneStudentIndex) {
      setCommitMessage("请把素材放到实际释放该技能的学生轨道");
      return;
    }
    createMaterial(cardIndex, second);
  }

  function addMaterialAtPlayhead(cardIndex: number) {
    if (timelineLocked) {
      setCommitMessage("剪辑轴已锁定；解锁后才能继续添加技能素材");
      return;
    }
    createMaterial(cardIndex, safePlayhead);
  }

  function commitTimeline() {
    if (!validation.valid) {
      setCommitMessage(`不能成轴：还有 ${validation.issues.filter((issue) => issue.severity === "error").length} 个逻辑错误`);
      return;
    }
    onSortEntries();
    onTimelineLockChange(true);
    setEventManagerExpanded(true);
    setCommitMessage("严格校验通过，剪辑轴已锁定；请在全部事件中编排文字轴表达");
  }

  const rulerMarks = Array.from({ length: 9 }, (_, index) => duration * index / 8);
  const costMarks = Array.from({ length: Math.floor(maxCost) + 1 }, (_, index) => index);
  const ibukiNsWindows: NsScheduleWindow[] = builds.flatMap((build, studentIndex) => {
    if (!build.name.trim() || build.studentId !== SPECIAL_STUDENT_IDS.ibukiSwimsuit) return [];
    const initialEntry = timedEntries.find(({ entry }) => findEntryStudentIndex(phase, entry) === studentIndex
      && entry.exActionKey === "chooseFriends"
      && entryRuntimeMap.get(entry.id)?.legal);
    if (!initialEntry) return [];
    const windows: NsScheduleWindow[] = [];
    for (let start = initialEntry.second + 30, sequence = 1; start < duration; start += 30, sequence += 1) {
      const runtime = trackStateAt(phase, settings, start);
      const ibukiState = runtime.specialStates[studentIndex];
      if (!ibukiState?.ibukiInitialized) continue;
      const effectDuration = ibukiState.ibukiShellFlower ? 25 : 20;
      const snappedStart = snapTimelineSecond(start, duration);
      const effectEnd = snapTimelineSecond(Math.min(duration, start + effectDuration), duration);
      if (effectEnd <= snappedStart) continue;
      windows.push({
        studentIndex,
        sequence,
        plannedTrigger: snappedStart,
        actionStart: snappedStart,
        actionEnd: snappedStart,
        applicationStart: snappedStart,
        effectEnd,
        cancelled: false,
        deferredBy: 0,
        delayReasons: ["伊吹（泳装）特殊状态周期"],
        actionTimingKnown: false,
        applicationTimingKnown: false
      });
    }
    return windows;
  });
  const nsWindows = [...timelineRuntime.nsSchedule, ...ibukiNsWindows]
    .sort((left, right) => left.plannedTrigger - right.plannedTrigger || left.studentIndex - right.studentIndex);

  return (
    <div className="cost-track-workspace">
      <section className="cost-workbench-bar">
        <div className="cost-workbench-title">
          <span>剪辑工作台</span>
          <strong>{phase.title}</strong>
          <small>{initialMembers} 人 · {formatCountdown(duration)} · COST 上限 {maxCost.toFixed(1).replace(".0", "")}</small>
        </div>
        <div className="cost-workbench-actions" aria-label="时间轴工作区显示选项">
          <button className={setupExpanded ? "active" : ""} onClick={() => setSetupExpanded((current) => !current)}><Settings2 size={16} />{setupExpanded ? "收起编成" : "编成与规则"}</button>
          <button className={showNsTracks ? "active" : ""} onClick={() => setShowNsTracks((current) => !current)}><Clock3 size={16} />NS 参考轨</button>
          <button className={showTextPreview ? "active" : ""} onClick={() => setShowTextPreview((current) => !current)}><Copy size={16} />文字轴</button>
          <button className={eventManagerExpanded ? "active" : ""} onClick={() => setEventManagerExpanded((current) => !current)}><GripVertical size={16} />全部事件</button>
          <button className={timelineLocked ? "active" : ""} onClick={() => { onTimelineLockChange(!timelineLocked); setCommitMessage(timelineLocked ? "剪辑轴已解锁，可以继续调整磁贴" : "剪辑轴已锁定；事件栏可继续编排文字轴"); }}><LockKeyhole size={16} />{timelineLocked ? "解锁轨道" : "锁定轨道"}</button>
        </div>
      </section>

      {setupExpanded && <div className="cost-track-setup-drawer">
      <section className="cost-track-settings">
        <div className="cost-track-heading">
          <div>
            <p className="eyebrow">Time / Cost Sequencer</p>
            <h3>{phase.title} 时间费用轨道</h3>
          </div>
          <div className="cost-track-summary">
            <span><Clock3 size={16} />{formatCountdown(duration)}</span>
            <span><Users size={16} />{initialMembers} 人</span>
            <span><Coins size={16} />上限 {maxCost.toFixed(1).replace(".0", "")}</span>
          </div>
        </div>

        <div className="cost-track-setting-grid">
          <label>单 P 时长（秒）<input type="number" min="30" max="900" step="1" value={settings.durationSeconds} onChange={(event) => patchSettings({ durationSeconds: Number(event.target.value) })} /></label>
          <label>开场 COST<input type="number" min="0" max={maxCost} step="0.1" value={settings.startCost} onChange={(event) => patchSettings({ startCost: Number(event.target.value) })} /></label>
          <label>额外回费加成（%）<div className="cost-track-inline-input"><input type="number" min="-90" max="500" step="0.1" value={settings.recoveryBonusPercent} onChange={(event) => patchSettings({ recoveryBonusPercent: Number(event.target.value) })} /><small>仅填写数据库技能之外的额外修正</small></div></label>
          <label>固定恢复力加算<input type="number" min="0" max="10000" step="1" value={settings.flatRecoveryBonus} onChange={(event) => patchSettings({ flatRecoveryBonus: Number(event.target.value) })} /></label>
          <div className="cost-track-s4-setting"><span>后排 S4</span><strong>{rosterS4Count} 人</strong><small>由下方编成自动计算</small></div>
        </div>

        <div className="cost-track-metrics">
          <span><strong>{(builds.reduce((sum, build) => sum + (build.name.trim() ? build.baseRecovery : 0), 0) + settings.flatRecoveryBonus).toFixed(0)}</strong>基础恢复力</span>
          <span><strong>×{(1 + settings.recoveryBonusPercent / 100).toFixed(3)}</strong>最终倍率</span>
          <span><strong>{initialRecovery.toFixed(3)} c/s</strong>初始回费速度</span>
          <span><strong>{initialRecovery > 0 ? (1 / initialRecovery).toFixed(2) : "∞"} 秒</strong>初始每 1 COST</span>
        </div>
        <p className="hint cost-track-formula">恢复速度 =（存活角色恢复力 + 固定加算 + 生效中的个人技能加算）×（1 + 队伍回费加成 + 生效中的队伍技能）÷ 10000。送人后仅移除该角色及其技能贡献。</p>
      </section>

      <section className="cost-roster-panel">
        <div className="cost-track-heading">
          <div><p className="eyebrow">Initial Formation</p><h3>初始角色编成</h3></div>
          <div className="formation-heading-tools">
            <label className="formation-size-control">编成人数
              <select value={rosterSize} onChange={(event) => onRosterSizeChange(Number(event.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((size) => <option key={size} value={size}>{size} 人</option>)}
              </select>
            </label>
            <span className="cost-track-step-badge"><Clock3 size={15} />30 帧吸附：0.033 / 0.066 / 0.100s</span>
          </div>
        </div>
        <div className="student-database-picker">
          <div className="student-database-search">
            <Search size={17} />
            <input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder={`为 ${selectedBuild?.name || `角色${selectedStudentIndex + 1}`} 搜索学生名、PathName 或学校`} />
            <span>{studentDatabase.length} 名已实装学生</span>
          </div>
          <div className="student-database-results">
            {filteredStudents.map((student) => <button key={student.id} className={selectedDatabaseStudent?.id === student.id ? "selected" : ""} onClick={() => chooseStudent(student)} title={`${student.ex.name} / ${student.ns.name}`}>
              <img src={student.iconUrl} alt={student.name} loading="lazy" referrerPolicy="no-referrer" />
              <span><strong>{student.name}</strong><small>{student.school} · {student.position === "striker" ? "前排" : "后排"}</small></span>
              <em>{student.ex.costs[student.ex.costs.length - 1] ?? "-"}C</em>
            </button>)}
          </div>
          <p>数据快照：{new Date(studentDatabaseMeta.generatedAt).toLocaleDateString("zh-CN")} · 动作帧、生效帧、效果持续时间与周期已分别保存；事件触发 NS 需要手动放置。<a href={studentDatabaseMeta.source} target="_blank" rel="noreferrer">数据来源</a></p>
          <div className="student-timing-coverage" title="未知的首次生效帧不会用技能覆盖时间代替，需在角色编成中手动校准">
            <span>动作动画：EX {studentDatabaseTimingCoverage.exAction}/{studentDatabaseTimingCoverage.total} · NS {studentDatabaseTimingCoverage.nsAction}/{studentDatabaseTimingCoverage.total}</span>
            <span>首次实际生效：EX {studentDatabaseTimingCoverage.exFirstApplication}/{studentDatabaseTimingCoverage.total} · NS {studentDatabaseTimingCoverage.nsFirstApplication}/{studentDatabaseTimingCoverage.total}</span>
            <em>缺失项保持“未知”，不会拿效果持续时间冒充动作帧。</em>
          </div>
        </div>
        {selectedDatabaseStudent && selectedBuild && <div className="student-skill-preview">
          <header className="student-skill-preview-identity">
            <img src={selectedDatabaseStudent.iconUrl} alt={selectedDatabaseStudent.name} referrerPolicy="no-referrer" />
            <div><span>当前角色</span><strong>{selectedDatabaseStudent.name}</strong><small>{selectedDatabaseStudent.school} · {selectedDatabaseStudent.position === "striker" ? "STRIKER" : "SPECIAL"} · 基础恢复力 {selectedDatabaseStudent.baseRecovery}</small></div>
          </header>
          <div className="student-skill-preview-grid">
            {([
              ["EX", selectedDatabaseStudent.ex, selectedBuild.exLevel, `COST ${selectedBuild.exCost}`],
              ["NS", selectedDatabaseStudent.ns, selectedBuild.skills.ns.level, selectedDatabaseStudent.ns.trigger.label || "事件触发"],
              ["PS", selectedDatabaseStudent.ps, selectedBuild.skills.ps.level, selectedDatabaseStudent.ps.activation === "fieldEntry" ? "入场生效，持续至退场" : "事件触发"],
              ["SS", selectedDatabaseStudent.ss, selectedBuild.skills.ss.level, selectedBuild.skills.ss.recoveryEffectType === "percentTeam" ? `全队 COST 回复力 +${selectedBuild.skills.ss.recoveryValue}%` : selectedDatabaseStudent.ss.activation === "fieldEntry" ? "入场生效，持续至退场" : "事件触发"]
            ] as const).map(([kind, skill, level, badge]) => <article className={`student-skill-preview-card ${kind.toLowerCase()}`} key={kind}>
              <div className="student-skill-preview-title"><b>{kind} Lv.{level}</b><strong>{skill.name || "无技能数据"}</strong><em>{badge}</em></div>
              <div className="student-skill-target"><MousePointer2 size={14} /><span>{databaseSkillTarget(skill)}</span></div>
              <p>{databaseSkillDescription(skill, level)}</p>
              {skill.costEffects.length > 0 && <div className="student-cost-effects">
                {skill.costEffects.map((effect, effectIndex) => <span key={`${effect.type}-${effectIndex}`}><Coins size={13} />{databaseCostEffect(effect, level)}</span>)}
              </div>}
              <small>{databaseSkillTiming(skill)}</small>
            </article>)}
            {selectedDatabaseStudent.gearNs && <article className="student-skill-preview-card ns gear-ns">
              <div className="student-skill-preview-title"><b>爱用品 NS</b><strong>{selectedDatabaseStudent.gearNs.name || "爱用品强化"}</strong><em>需手动启用</em></div>
              <div className="student-skill-target"><MousePointer2 size={14} /><span>{databaseSkillTarget(selectedDatabaseStudent.gearNs)}</span></div>
              <p>{databaseSkillDescription(selectedDatabaseStudent.gearNs, selectedBuild.skills.ns.level)}</p>
              {selectedDatabaseStudent.gearNs.costEffects.length > 0 && <div className="student-cost-effects">
                {selectedDatabaseStudent.gearNs.costEffects.map((effect, effectIndex) => <span key={`${effect.type}-${effectIndex}`}><Coins size={13} />{databaseCostEffect(effect, selectedBuild.skills.ns.level)}</span>)}
              </div>}
              <small>{databaseSkillTiming(selectedDatabaseStudent.gearNs)}</small>
            </article>}
          </div>
        </div>}
        <div className="cost-roster-grid" aria-label="角色编成与技能等级">
          {builds.slice(0, rosterSize).map((build, index) => (
            <div className={`cost-roster-card ${selectedStudentIndex === index ? "selected" : ""} ${build.name.trim() ? "" : "inactive"}`} style={studentColorStyle(index)} key={index}>
              <button className="cost-roster-card-head" onClick={() => setSelectedStudentIndex(index)}>
                {build.studentIconUrl ? <img src={build.studentIconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{index + 1}</span>}<strong>{build.name.trim() || "未上阵"}</strong><small>{build.name.trim() ? (build.position === "striker" ? "STRIKER" : "SPECIAL") : "EMPTY"}</small><Settings2 size={16} />
              </button>
              <div className="cost-roster-primary-fields">
                <label>角色<input value={build.name} placeholder={`角色${index + 1}`} onChange={(event) => patchBuild(index, { name: event.target.value })} /></label>
                <label>位置<select value={build.position} aria-label={`${index + 1}号角色位置`} onChange={(event) => patchBuild(index, { position: event.target.value as TimelineStudentBuild["position"] })}><option value="striker">前排</option><option value="special">后排</option></select></label>
                <label>星级<input value={build.star} onChange={(event) => patchBuild(index, { star: event.target.value })} /></label>
                <label>专武<select value={build.weaponStar} onChange={(event) => patchBuild(index, { weaponStar: Number(event.target.value) })}><option value={0}>无</option>{[1, 2, 3, 4].map((star) => <option key={star} value={star}>S{star}</option>)}</select></label>
              </div>
              <div className="cost-roster-skill-levels">
                <label>EX<select value={build.exLevel} onChange={(event) => patchBuild(index, { exLevel: Number(event.target.value) })}>{[1, 2, 3, 4, 5].map((level) => <option key={level}>{level}</option>)}</select></label>
                <label>EX 费用<input type="number" min="0" max="11" step="0.1" value={build.exCost} onChange={(event) => patchBuild(index, { exCost: clampNumber(event.target.value, 0, 11, 3) })} /></label>
                <label title="从按下 EX 到动作动画结束；不是增益、伤害或召唤物的覆盖时间">EX 动画总时长<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={build.exActionSeconds ?? ""} placeholder="未知" onChange={(event) => patchBuild(index, { exActionSeconds: event.target.value === "" ? null : snapTimelineSecond(Number(event.target.value), duration) })} /></label>
                <label title="从按下 EX 到技能第一次实际生效；用于判断 NS 是否已来得及生效">EX 首次生效<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={build.exFirstApplicationSeconds ?? ""} placeholder="未知" onChange={(event) => patchBuild(index, { exFirstApplicationSeconds: event.target.value === "" ? null : snapTimelineSecond(Number(event.target.value), duration) })} /></label>
                <label title="技能效果在首次生效后持续多久；不参与动作互斥判断">EX 效果持续<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={build.exDurationSeconds} onChange={(event) => patchBuild(index, { exDurationSeconds: snapTimelineSecond(Number(event.target.value), duration) })} /></label>
                {(["ns", "ps", "ss"] as SkillTrackKind[]).map((kind) => <label key={kind}>{kind.toUpperCase()}<select value={build.skills[kind].level} onChange={(event) => changeSkillLevel(index, kind, Number(event.target.value))}>{Array.from({ length: 10 }, (_, level) => <option key={level + 1}>{level + 1}</option>)}</select></label>)}
                <label className="recovery-field">恢复力<input type="number" min="0" max="10000" step="1" value={build.baseRecovery} onChange={(event) => patchBuild(index, { baseRecovery: Number(event.target.value) })} /></label>
              </div>
            </div>
          ))}
        </div>
        <p className="hint cost-roster-rule">角色名留空即视为未上阵。队伍允许 1 至 6 人，恢复力、牌池和送人后的补位均只计算实际出场角色。</p>

        <div className="clip-deck-order-panel">
          <div><strong>初始牌序</strong><span>依次点选 {requiredOrderCount} 张；前 3 张为初始牌，后续为固定补位顺序。人数不足时按实际人数锁定。</span></div>
          <div className="clip-deck-order-list">
            {activeIndexes.map((index) => {
              const order = selectedOrder.indexOf(index);
              return <button key={index} className={order >= 0 ? "selected" : ""} style={studentColorStyle(index)} onClick={() => toggleDeckStudent(index)}>
                {builds[index].studentIconUrl && <img src={builds[index].studentIconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                <span>{builds[index].name}</span><small>{order >= 0 ? `${order + 1}.${order < 3 ? "初始" : "顺序"}` : "点选"}</small>
              </button>;
            })}
          </div>
          <div className="clip-deck-order-summary"><span>牌序：{initialDeckOrder(phase).map((index) => builds[index]?.name).filter(Boolean).join(" → ") || "尚未锁定"}</span><button onClick={resetDeckOrder}><RotateCcw size={15} />重置</button></div>
        </div>

        {selectedBuild && (
          <div className="cost-skill-editor">
            <div className="cost-skill-editor-title"><strong>{selectedBuild.name.trim() || `角色${selectedStudentIndex + 1}`}的小技能覆盖</strong><span>NS 的动作时长、生效帧、效果持续时间与触发周期互不等价；事件触发技能不会伪造周期。</span></div>
            <div className="cost-skill-grid">
              {(["ns", "ps", "ss"] as SkillTrackKind[]).map((kind) => {
                const skill = selectedBuild.skills[kind];
                const structuredRecoveryEffects = (skill.costEffects || []).filter((effect) => effect.type === "recoveryBase" || effect.type === "recoveryPercent");
                const conditionalRecoveryEffect = structuredRecoveryEffects.find((effect) => effect.formula === "byRosterSchoolCount" || effect.formula === "byRosterArmorStrikerCount" || effect.formula === "manualCondition");
                return (
                  <div className={`cost-skill-card ${kind}`} key={kind}>
                    <header><strong>{kind.toUpperCase()} Lv.{skill.level}</strong><input value={skill.effectName} placeholder="技能效果备注" onChange={(event) => patchSkill(selectedStudentIndex, kind, { effectName: event.target.value })} /></header>
                    {kind === "ns" && Boolean(selectedBuild.gearNsCostEffects?.length) && <label className="cost-gear-toggle">
                      <input type="checkbox" checked={Boolean(selectedBuild.gearNsEnabled)} onChange={(event) => patchBuild(selectedStudentIndex, { gearNsEnabled: event.target.checked })} />
                      <span><strong>启用爱用品强化</strong><small>{selectedBuild.gearNsName || "NS+"}</small></span>
                    </label>}
                    {kind === "ns" && selectedBuild.gearNsEnabled && Boolean(selectedBuild.gearNsCostEffects?.length) && <div className="cost-skill-database-effects gear-ns-effects">
                      <strong>爱用品追加费用效果</strong>
                      {selectedBuild.gearNsCostEffects!.map((effect, effectIndex) => <span key={`${effect.type}-${effectIndex}`}><Coins size={13} />{databaseCostEffect(effect, skill.level)}</span>)}
                    </div>}
                    {skill.triggerLabel && <p className="cost-skill-trigger-note">数据库触发：{skill.triggerLabel}</p>}
                    <p className={`cost-skill-timing-note ${skill.actionSeconds == null || skill.firstApplicationSeconds == null ? "unknown" : ""}`}>{skill.actionSeconds != null ? `动画总时长 ${formatFrameSecond(skill.actionSeconds)}s` : "动画总时长未知"} · {skill.firstApplicationSeconds != null ? `首次生效 ${formatFrameSecond(skill.firstApplicationSeconds)}s` : "首次生效帧未知"} · 效果覆盖 {formatFrameSecond(skill.durationSeconds)}s</p>
                    {kind === "ns" && <div className="cost-skill-timing-grid">
                      <label title="NS 从开始动作到动作动画结束；不是效果覆盖时间">NS 动画总时长<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={skill.actionSeconds ?? ""} placeholder="未知" onChange={(event) => patchSkill(selectedStudentIndex, kind, { actionSeconds: event.target.value === "" ? null : snapTimelineSecond(Number(event.target.value), duration) })} /></label>
                      <label title="NS 从开始动作到第一次实际生效；EX 在此之前开始会打断本轮 NS">NS 首次生效<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={skill.firstApplicationSeconds ?? ""} placeholder="未知" onChange={(event) => patchSkill(selectedStudentIndex, kind, { firstApplicationSeconds: event.target.value === "" ? null : snapTimelineSecond(Number(event.target.value), duration) })} /></label>
                    </div>}
                    <label>覆盖方式<select value={skill.timingMode} onChange={(event) => patchSkill(selectedStudentIndex, kind, { timingMode: event.target.value as SkillTimingMode })}><option value="always">全程常驻</option><option value="interval">固定周期</option><option value="manual">单次覆盖</option><option value="event">事件触发 / 手动放置</option></select></label>
                    {skill.timingMode !== "always" && skill.timingMode !== "event" && <label>首次触发（经过秒）<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={skill.firstTriggerSeconds} onChange={(event) => patchSkill(selectedStudentIndex, kind, { firstTriggerSeconds: snapTimelineSecond(Number(event.target.value), duration) })} /></label>}
                    {skill.timingMode === "interval" && <label>触发周期（秒）<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={skill.intervalSeconds} onChange={(event) => patchSkill(selectedStudentIndex, kind, { intervalSeconds: snapTimelineSecond(Number(event.target.value), duration) })} /></label>}
                    {skill.timingMode !== "always" && <label>效果持续时间（秒）<input type="number" min="0" max={duration} step={TIMELINE_STEP_SECONDS} value={skill.durationSeconds} onChange={(event) => patchSkill(selectedStudentIndex, kind, { durationSeconds: snapTimelineSecond(Number(event.target.value), duration) })} /></label>}
                    {structuredRecoveryEffects.length > 0 ? <div className="cost-skill-database-effects">
                      <strong>数据库费用效果</strong>
                      {structuredRecoveryEffects.map((effect, effectIndex) => <span key={`${effect.type}-${effectIndex}`}><Coins size={13} />{databaseCostEffect(effect, skill.level)}</span>)}
                      {conditionalRecoveryEffect?.formula === "manualCondition" && <label>{conditionalRecoveryEffect.conditionLabel || "费用效果条件"}<select value={skill.costConditionCount ?? 0} onChange={(event) => patchSkill(selectedStudentIndex, kind, { costConditionCount: Number(event.target.value) })}><option value={0}>未满足</option><option value={1}>已满足</option></select></label>}
                      {conditionalRecoveryEffect && conditionalRecoveryEffect.formula !== "manualCondition" && <small>{conditionalRecoveryEffect.conditionLabel}由当前实际出场编队自动计算。</small>}
                    </div> : <>
                      <label>手动回费影响<select value={skill.recoveryEffectType} onChange={(event) => patchSkill(selectedStudentIndex, kind, { recoveryEffectType: event.target.value as RecoveryEffectType })}><option value="none">不参与回费</option><option value="flatSelf">自身恢复力加算</option><option value="percentTeam">队伍恢复力百分比</option></select></label>
                      {skill.recoveryEffectType !== "none" && <label>{skill.recoveryEffectType === "percentTeam" ? "队伍增益（%）" : "恢复力加算值"}<input type="number" step="0.1" value={skill.recoveryValue} onChange={(event) => patchSkill(selectedStudentIndex, kind, { recoveryValue: Number(event.target.value) })} /></label>}
                    </>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      </div>}

      <div className="cost-track-editing-layout">
      <section className="cost-track-editor">
        <div className="cost-track-editor-toolbar">
          <div className={`cost-track-live-status ${validation.valid ? "valid" : "invalid"}`}>
            {validation.valid ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{validation.valid ? "当前轨道可成轴" : `${validation.issues.filter((issue) => issue.severity === "error").length} 个错误，仍可自由摆放`}</span>
            {!validation.valid && <small>{validation.issues[0]?.message}</small>}
          </div>
          <div className="cost-track-zoom" aria-label="时间轴缩放">
            <button title="缩小时间轴" onClick={() => zoomTimeline(pixelsPerSecond - 2)}><Minus size={16} /></button>
            <input type="range" min="4" max="120" step="1" value={pixelsPerSecond} onChange={(event) => zoomTimeline(Number(event.target.value))} />
            <button title="放大时间轴" onClick={() => zoomTimeline(pixelsPerSecond + 2)}><Plus size={16} /></button>
            <button title="适应宽度" onClick={() => zoomTimeline(4)}><Maximize2 size={16} /></button>
            <span>{pixelsPerSecond}px/s</span>
          </div>
        </div>
        <div className="clip-event-toolbar">
          <div className="clip-play-mode-control">
            <span>出牌后</span>
            <button className={draftPlayMode === "normal" ? "active" : ""} onClick={() => setDraftPlayMode("normal")}><RotateCcw size={15} />普通沉底</button>
            <button className={draftPlayMode === "lock" ? "active" : ""} onClick={() => setDraftPlayMode("lock")}><LockKeyhole size={15} />锁牌留位</button>
            <button className={draftPlayMode === "copy" ? "active" : ""} onClick={() => setDraftPlayMode("copy")}><Copy size={15} />复制留位</button>
            {draftPlayMode === "copy" && <select value={draftCopyTargetIndex} onChange={(event) => setDraftCopyTargetIndex(Number(event.target.value))} aria-label="复制目标">
              {activeIndexes.map((index) => <option key={index} value={index}>{builds[index].name}</option>)}
            </select>}
          </div>
          <div className="clip-axis-event-control">
            <span>在播放头添加</span>
            <button disabled={timelineLocked} onClick={() => onMarkerCreate("transition", safePlayhead)}>转场</button>
            <button disabled={timelineLocked} onClick={() => onMarkerCreate("retreat", safePlayhead)}>撤退</button>
            <button className="finish" disabled={timelineLocked} onClick={() => onMarkerCreate("finish", safePlayhead)}><Flag size={15} />收刀</button>
            <select value={deathTargetIndex} onChange={(event) => setDeathTargetIndex(Number(event.target.value))} aria-label="送人目标">
              {Array.from(playheadRuntime.active).map((index) => <option key={index} value={index}>{runtimeCardName(index)}</option>)}
            </select>
            <button className="danger" disabled={timelineLocked || !playheadRuntime.active.has(deathTargetIndex)} onClick={() => onMarkerCreate("death", safePlayhead, deathTargetIndex)}><Skull size={15} />送人</button>
          </div>
          <div className="clip-axis-event-control">
            <span>技能施加对象</span>
            <select value={draftEffectTargetIndex} onChange={(event) => setDraftEffectTargetIndex(Number(event.target.value))} aria-label="EX 技能施加对象">
              {Array.from(playheadRuntime.active).map((index) => <option key={index} value={index}>{builds[index].name || `角色${index + 1}`}</option>)}
            </select>
            <div className="cost-effect-target-picker compact" aria-label="多目标前锋选择">
              {Array.from(playheadRuntime.active).filter((index) => builds[index]?.position === "striker").map((index) => {
                const selected = draftEffectTargetIndexes.includes(index);
                return <button type="button" key={index} className={selected ? "selected" : ""} onClick={() => setDraftEffectTargetIndexes((current) => selected
                  ? current.filter((target) => target !== index)
                  : current.length < 3 ? [...current, index] : current)}>{builds[index].name || `角色${index + 1}`}</button>;
              })}
            </div>
            <small>单目标使用下拉框；泳装伊吹首次 EX 等多目标技能在此点选前锋。伊吹必须恰好选择两人。</small>
          </div>
        </div>
        <div className="cost-track-playhead-readout" aria-live="polite">
          <span><b>倒计时</b>{formatCountdown(duration - safePlayhead)}</span>
          <span><b>经过</b>{formatFrameSecond(safePlayhead)}s</span>
          <span><b>逻辑帧</b>{playheadFrame}</span>
          <span><b>COST</b>{playheadRuntime.cost.toFixed(4)}</span>
          <span><b>出牌区</b>{playheadRuntime.hand.map((index) => builds[index]?.name).filter(Boolean).join(" / ") || "未锁定"}</span>
          <small>点击轨道定位 · Ctrl + 滚轮缩放</small>
        </div>
        <div className="cost-rule-strip" aria-label="当前 BA 出牌规则提示">
          <strong>当前可编辑牌</strong>
          {playheadRuntime.hand.map((studentIndex, slot) => {
            const build = builds[studentIndex];
            const action = selectedAction(playheadRuntime, studentIndex);
            const actualCost = selectedActionCost(playheadRuntime, studentIndex, action);
            const baseCost = action?.baseCost ?? playheadRuntime.baseNextCosts[studentIndex] ?? build.exCost;
            const debt = playheadRuntime.debtAllowances[studentIndex] || 0;
            const payment = resolveCostPayment(playheadRuntime.cost, actualCost, debt);
            const ready = payment.enough;
            const loaned = ready && playheadRuntime.cost + 0.0005 < actualCost;
            const discounted = actualCost < baseCost;
            return <span key={studentIndex} className={`${ready ? "ready" : "blocked"} ${discounted ? "discounted" : ""} ${loaned ? "loaned" : ""}`} style={studentColorStyle(studentIndex)} title={[action?.source, ...(playheadRuntime.nextCostSources[studentIndex] || [])].filter(Boolean).join("\n")}><i>{slot + 1}</i>{build.name}<small>{loaned ? `${actualCost}C 可前借（额度 ${debt}C）` : ready ? `${actualCost}C 可释放` : `还差 ${(actualCost - playheadRuntime.cost - debt).toFixed(2)}C`}{discounted ? `（原 ${baseCost}C，↓${Number((baseCost - actualCost).toFixed(2))}C）` : ""}</small></span>;
          })}
          <em>后续补位：{playheadRuntime.deck.slice(3).map((index) => builds[index]?.name).filter(Boolean).join(" → ") || "无"}</em>
        </div>
        {automaticCostEffectNotices.length > 0 && <div className="cost-effect-pending-notice">{automaticCostEffectNotices.map((notice) => <span key={notice}>{notice}</span>)}</div>}
        <div className="cost-track-scroll-shell" ref={scrollShellRef} onWheel={handleTimelineWheel} onPointerMove={handleTimelineHover} onPointerLeave={() => setHoverPoint(null)}>
        <div className="cost-track-canvas" style={{ width: `${canvasWidth}px` }}>
        <div className="cost-track-ruler">
          <span className="cost-axis-label">COST</span>
          <div className="cost-track-ruler-line" onPointerDown={seekFromPointer}>
            {rulerMarks.map((second) => <span key={second} style={{ left: `${second / duration * 100}%` }}>{formatCountdown(duration - second).replace(".000", "")}</span>)}
          </div>
        </div>

        <div className="cost-track-chart-row">
          <div className="cost-track-y-axis">
            {costMarks.reverse().map((cost) => <span key={cost}>{cost}</span>)}
          </div>
          <div className="cost-track-chart" onPointerDown={seekFromPointer}>
            <svg viewBox="0 0 1000 280" preserveAspectRatio="none" aria-label="COST 曲线">
              {Array.from({ length: 9 }, (_, index) => <line key={`v-${index}`} x1={index * 125} y1="20" x2={index * 125} y2="250" className="cost-track-grid-line" />)}
              {costMarks.map((cost) => <line key={`h-${cost}`} x1="0" y1={250 - cost / maxCost * 220} x2="1000" y2={250 - cost / maxCost * 220} className="cost-track-grid-line" />)}
              <polyline points={chartPoints} className="cost-track-curve" />
            </svg>
            <div className="cost-track-playhead" style={{ left: `${safePlayhead / duration * 100}%` }} />
            {timedEntries.map(({ entry, second }) => (
              <span key={entry.id} className={`cost-track-event-pin ${eventClass(entry)}`} style={{ left: `${second / duration * 100}%` }} title={`${formatCountdown(duration - second)} ${entryLabel(entry)}`} />
            ))}
          </div>
        </div>

        {showNsTracks && <div className="cost-ns-lanes">
          <div className="cost-ns-lanes-title">
            <div className="cost-ns-heading-copy">
              <span>NS 技能轴</span>
              <small>深色为生效动画，浅色为效果覆盖。按住蓝色 NS 标记水平拖动；松手后本次及后续周期一起顺延。</small>
            </div>
          </div>
          {builds.map((build, studentIndex) => build.name.trim() && !isPlaceholderStudentBuild(build) && (
            <div className="cost-ns-lane-row" key={studentIndex}>
              <div className="cost-track-lane-label"><strong>{build.name}</strong><small title={build.skills.ns.triggerLabel}>{build.skills.ns.timingMode === "event" ? "事件触发" : `NS Lv.${build.skills.ns.level}`}</small></div>
              <div className="cost-ns-lane-surface">
                <div className="cost-track-playhead" style={{ left: `${safePlayhead / duration * 100}%` }} />
                {build.skills.ns.timingMode === "event" && !nsWindows.some((window) => window.studentIndex === studentIndex) && (
                  <span className="cost-ns-event-hint" title={build.skills.ns.triggerLabel || "请在时间轴上手动添加 NS 触发点"}>
                    事件触发 · 请手动定位
                  </span>
                )}
                {nsWindows.filter((window) => window.studentIndex === studentIndex).map((window) => {
                  const activeDrag = nsTimelineDrag?.studentIndex === studentIndex && nsTimelineDrag.sequence === window.sequence ? nsTimelineDrag : null;
                  const dragAffectsWindow = nsTimelineDrag?.studentIndex === studentIndex && window.sequence >= nsTimelineDrag.sequence;
                  const dragDelta = dragAffectsWindow && nsTimelineDrag ? nsTimelineDrag.previewOwnDelay - nsTimelineDrag.baseOwnDelay : 0;
                  const actionStart = snapTimelineSecond(clamp(window.actionStart + dragDelta, 0, duration), duration);
                  const actionEnd = snapTimelineSecond(clamp(window.actionEnd + dragDelta, actionStart, duration), duration);
                  const applicationStart = snapTimelineSecond(clamp(window.applicationStart + dragDelta, 0, duration), duration);
                  const effectEnd = snapTimelineSecond(clamp(window.effectEnd + dragDelta, applicationStart, duration), duration);
                  const detail = [
                    `${build.name} NS ${window.sequence}`,
                    `计划触发 ${formatCountdown(duration - window.plannedTrigger)}`,
                    `动作 ${formatCountdown(duration - actionStart)} → ${formatCountdown(duration - actionEnd)}`,
                    window.cancelled ? window.cancelReason : `首次生效 ${formatCountdown(duration - applicationStart)}；效果覆盖 ${formatFrameSecond(Math.max(0, effectEnd - applicationStart))}s`,
                    ...window.delayReasons
                  ].filter(Boolean).join("\n");
                  return <span className="cost-ns-activation" key={`${studentIndex}-${window.sequence}-${window.plannedTrigger}`}>
                    <i className="cost-ns-trigger" style={{ left: `${window.plannedTrigger / duration * 100}%` }} title={detail} />
                    <button type="button"
                      className={`cost-ns-action ${selectedStudentIndex === studentIndex && nsDelayTargetSequence === window.sequence ? "selected" : ""} ${activeDrag ? "dragging" : ""}`}
                      style={{ left: `${actionStart / duration * 100}%`, width: `${Math.max(0.15, (actionEnd - actionStart) / duration * 100)}%` }}
                      title={`选中并水平拖动第 ${window.sequence} 次 NS；本次及后续周期会一起顺延\n${detail}`}
                      onPointerDown={(event) => beginNsTimelineDrag(event, window)}
                      onPointerMove={moveNsTimelineDrag}
                      onPointerUp={finishNsTimelineDrag}
                      onPointerCancel={finishNsTimelineDrag}
                    ><span>{window.sequence}</span></button>
                    {activeDrag && <span className="cost-ns-drag-readout" style={{ left: `${actionStart / duration * 100}%` }}>
                      {formatCountdown(duration - actionStart)} · +{formatFrameSecond(activeDrag.previewOwnDelay)}s
                    </span>}
                    {!window.cancelled && <i className="cost-ns-application" style={{ left: `${applicationStart / duration * 100}%` }} title={`首次生效：${detail}`} />}
                    {!window.cancelled && effectEnd > applicationStart && <span className="cost-ns-window" style={{ left: `${applicationStart / duration * 100}%`, width: `${Math.max(0.15, (effectEnd - applicationStart) / duration * 100)}%` }} title={detail}><b>{window.sequence}</b></span>}
                    {window.cancelled && <i className="cost-ns-cancelled" style={{ left: `${clamp((window.interruptSecond ?? window.applicationStart) + dragDelta, 0, duration) / duration * 100}%` }} title={detail}>×</i>}
                  </span>;
                })}
                {(build.skills.ns.nsDelayPoints || []).map((point) => <i className="cost-ns-delay-point" key={point.id} style={{ left: `${point.atSecond / duration * 100}%` }} title={`${formatCountdown(duration - point.atSecond)} 手动延后 ${formatFrameSecond(point.delaySeconds)}s：${point.reason}`} />)}
              </div>
            </div>
          ))}
        </div>}

        <div className={`cost-material-dock timeline-dock ${timelineLocked ? "locked" : ""}`}>
          <div className="cost-material-dock-title"><Sparkles size={17} /><strong>学生技能素材</strong><span>{commitMessage}</span></div>
          <div className="cost-material-list compact">
            {builds.map((build, index) => {
              if (!build.name.trim()) return null;
              const actions = playheadRuntime.availableActions[index] || [];
              const action = selectedAction(playheadRuntime, index);
              const problem = placementProblem(index, safePlayhead, action?.key);
              const actualCost = selectedActionCost(playheadRuntime, index, action);
              const baseCost = action?.baseCost ?? playheadRuntime.baseNextCosts[index] ?? build.exCost;
              const discounted = actualCost < baseCost;
              const sources = playheadRuntime.nextCostSources[index] || [];
              const debt = playheadRuntime.debtAllowances[index] || 0;
              const loaned = debt > 0 && playheadRuntime.cost + 0.0005 < actualCost;
              return (
                <div className="cost-material-item" key={index} style={studentColorStyle(index)}>
                  <button
                    className={`${problem ? "blocked" : "playable"} ${discounted ? "discounted" : ""} ${loaned ? "loaned" : ""}`}
                    draggable={!timelineLocked}
                    onDragStart={(event) => event.dataTransfer.setData("application/x-bamt-card", String(index))}
                    onClick={() => addMaterialAtPlayhead(index)}
                    title={[problem ? `规划警告：${problem}` : `在 ${formatCountdown(duration - safePlayhead)} 释放`, "灰色素材仍可自由拖入轨道", action?.source || "", ...sources].filter(Boolean).join("\n")}
                  >
                    <span>{index + 1}</span>
                    <strong>{runtimeCardName(index)}</strong>
                    <small><b>{actualCost}C</b>{discounted && <del>{baseCost}C</del>} · {loaned ? `可前借 ${debt}C` : problem || "可释放"}</small>
                    {(discounted || action?.source) && <em>{[action?.source, ...sources].filter(Boolean).join("；") || "下一次 EX 已减费"}</em>}
                  </button>
                  {actions.length > 1 && <select aria-label={`${build.name} EX 形态`} value={action?.key || ""} onChange={(event) => setDraftActionKeys((current) => ({ ...current, [index]: event.target.value }))}>{actions.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label} · {candidate.baseCost}C</option>)}</select>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="cost-student-lanes">
          <div className="cost-student-lanes-title"><strong>学生出牌轨</strong><span>灰色素材也能自由放置；牌序、COST 与目标错误只作提示，严格成轴时统一校验</span></div>
          {builds.map((build, studentIndex) => build.name.trim() && (
          <div className="cost-track-lane-row student-lane" style={studentColorStyle(studentIndex)} key={studentIndex}>
          <div className="cost-track-lane-label"><i>{studentIndex + 1}</i><strong>{build.name}</strong><small>{build.exCost} COST</small></div>
          <div className={`cost-track-lane-surface ${timelineLocked ? "locked" : ""}`} onPointerDown={seekFromPointer} onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropMaterial(event, studentIndex)}>
            <div className="cost-track-playhead" style={{ left: `${safePlayhead / duration * 100}%` }} />
            {timedEntries.filter(({ entry }) => (!entry.kind || entry.kind === "play") && findEntrySkillSourceIndex(phase, entry) === studentIndex).map(({ entry, second }) => {
              const runtime = entryRuntimeMap.get(entry.id);
              const costClass = runtime?.loaned ? "loaned" : runtime?.reduced ? "reduced" : "";
              return <button
                key={entry.id}
                className={`cost-track-clip ${eventClass(entry)} ${selectedEntryId === entry.id ? "selected" : ""} ${validation.entryIssues.has(entry.id) || runtime && !runtime.legal ? "has-issue" : ""}`}
                style={{ ...studentColorStyle(studentIndex), left: `${second / duration * 100}%`, width: `${Math.max(64, clampNumber(entry.effectDurationSeconds, TIMELINE_STEP_SECONDS, duration, 1) * pixelsPerSecond)}px` }}
                onClick={() => focusEntry(entry, second)}
                onPointerDown={(event) => beginDrag(event, entry)}
                title={["左右拖动以调整时间", runtime?.problem, ...(runtime?.sources || [])].filter(Boolean).join("\n")}
              >
                <GripVertical size={14} />
                <span>{entryLabel(entry)}</span>
                <small>{formatCountdown(duration - second)} · {formatFrameSecond(clampNumber(entry.effectDurationSeconds, TIMELINE_STEP_SECONDS, duration, 1))}s</small>
                {(!entry.kind || entry.kind === "play") && <span className={`cost-clip-cost-handle ${costClass}`} title={runtime?.sources.join("\n") || "该时点的实际技能 COST"}><Coins size={12} />{runtime?.actualCost ?? entry.costSpent ?? 0}</span>}
                {(validation.entryIssues.has(entry.id) || runtime && !runtime.legal) && <AlertTriangle className="cost-clip-warning" size={14} />}
              </button>;
            })}
            {!timedEntries.some(({ entry }) => (!entry.kind || entry.kind === "play") && findEntrySkillSourceIndex(phase, entry) === studentIndex) && <div className="cost-track-drop-hint"><Magnet size={16} />{playheadRuntime.hand.includes(studentIndex) || [...playheadRuntime.copiedCards.values()].includes(studentIndex) ? `拖入 ${build.name} 技能` : "等待补位"}</div>}
          </div>
          </div>
          ))}
          <div className="cost-track-lane-row marker-lane">
            <div className="cost-track-lane-label"><strong>轴事件</strong><small>转场 / 撤退 / 收刀 / 送人</small></div>
            <div className="cost-track-lane-surface" onPointerDown={seekFromPointer}>
              <div className="cost-track-playhead" style={{ left: `${safePlayhead / duration * 100}%` }} />
              {timedEntries.filter(({ entry }) => Boolean(entry.kind && entry.kind !== "play")).map(({ entry, second }) => <button key={entry.id} className={`cost-track-clip ${eventClass(entry)}`} style={{ left: `${second / duration * 100}%`, width: "88px" }} onClick={() => focusEntry(entry, second)} onPointerDown={(event) => beginDrag(event, entry)}><GripVertical size={13} /><span>{entryLabel(entry)}</span><small>{formatCountdown(duration - second)}</small></button>)}
            </div>
          </div>
        </div>

        <input className="cost-track-scrubber" type="range" min="0" max={duration} step={1 / 30} value={safePlayhead} onChange={(event) => setPlayhead(Number(event.target.value))} />
        </div>
        </div>
        {hoverPoint && hoverRuntime && (
          <aside className="cost-track-hover-card" style={{ left: Math.max(12, Math.min(window.innerWidth - 330, hoverPoint.clientX + 16)), top: Math.max(12, Math.min(window.innerHeight - 250, hoverPoint.clientY + 16)) }}>
            <header><strong>{formatCountdown(duration - hoverPoint.second)}</strong><span>{formatFrameSecond(hoverPoint.second)}s · 帧 {timelineFrame(hoverPoint.second)}</span></header>
            <div><span>当前 COST</span><b>{hoverRuntime.cost.toFixed(3)}</b><small>{hoverRuntime.recoveryPerSecond.toFixed(3)} c/s</small></div>
            <div><span>出牌区</span><b>{hoverRuntime.hand.map((index, slot) => `${slot + 1}.${builds[index]?.name || `角色${index + 1}`}`).join("  ") || "未锁定"}</b></div>
            <ul>{hoverRuntime.hand.map((index) => {
              const action = selectedAction(hoverRuntime, index);
              const actualCost = selectedActionCost(hoverRuntime, index, action);
              const baseCost = action?.baseCost ?? hoverRuntime.baseNextCosts[index] ?? builds[index].exCost;
              const debt = hoverRuntime.debtAllowances[index] || 0;
              const payment = resolveCostPayment(hoverRuntime.cost, actualCost, debt);
              const ready = payment.enough;
              const loaned = ready && hoverRuntime.cost + 0.0005 < actualCost;
              return <li key={index} style={studentColorStyle(index)} className={ready ? "ready" : "short"} title={[action?.source, ...(hoverRuntime.nextCostSources[index] || [])].filter(Boolean).join("\n")}><i />{builds[index].name}<span>{actualCost}C{actualCost < baseCost ? ` ← ${baseCost}C` : ""} · {loaned ? `可前借 ${debt}C` : ready ? "可释放" : `差 ${(actualCost - hoverRuntime.cost - debt).toFixed(2)}C`}</span></li>;
            })}</ul>
          </aside>
        )}
      </section>

      <aside className="cost-track-inspector bottom-inspector">
        <div className="cost-inspector-tabs" role="tablist" aria-label="时间轴检查器">
          <button className={inspectorView === "event" ? "active" : ""} onClick={() => setInspectorView("event")}>事件属性</button>
          <button className={inspectorView === "calculator" ? "active" : ""} onClick={() => setInspectorView("calculator")}>时间 / COST</button>
        </div>
        {inspectorView === "calculator" && <div className="cost-track-calculator">
          <div className="cost-track-heading compact"><h3><Calculator size={19} />时间计算器</h3><span>拖动播放头查看任意时间点</span></div>
          <div className="cost-track-calculator-grid">
            <label>经过时间<input type="number" min="0" max={duration} step={1 / 30} value={formatFrameSecond(safePlayhead)} onChange={(event) => setPlayhead(snapTimelineSecond(Number(event.target.value), duration))} /></label>
            <label>战斗倒计时<input value={formatCountdown(duration - safePlayhead)} onChange={(event) => { const countdown = parseClock(event.target.value); if (countdown !== null) setPlayhead(clamp(duration - countdown, 0, duration)); }} /></label>
            <div><span>当前 COST</span><strong>{playheadRuntime.cost.toFixed(3)}</strong></div>
            <div><span>场上人数</span><strong>{playheadRuntime.activeCount}</strong></div>
            <div><span>当前回费</span><strong>{playheadRuntime.recoveryPerSecond.toFixed(3)} c/s</strong></div>
            <div><span>每 1 COST</span><strong>{playheadRuntime.recoveryPerSecond > 0 ? (1 / playheadRuntime.recoveryPerSecond).toFixed(2) + " 秒" : "∞"}</strong></div>
          </div>
        </div>}

        {inspectorView === "event" && <div className="cost-track-event-inspector">
          <div className="cost-track-heading compact"><h3>事件属性</h3><span>{selectedEntry ? entryLabel(selectedEntry) : "选择轨道中的事件"}</span></div>
          {selectedEntry ? (
            <div className="cost-track-event-fields">
              <label>倒计时<input disabled={timelineLocked} value={formatCountdown(duration - (resolveEntrySecond(selectedEntry, duration) ?? safePlayhead))} onChange={(event) => { const countdown = parseClock(event.target.value); if (countdown !== null) setEntrySecond(selectedEntry, duration - countdown); }} /></label>
              <label>经过秒数<input disabled={timelineLocked} type="number" min="0" max={duration} step={1 / 30} value={formatFrameSecond(resolveEntrySecond(selectedEntry, duration) ?? safePlayhead)} onChange={(event) => setEntrySecond(selectedEntry, Number(event.target.value))} /></label>
              {(!selectedEntry.kind || selectedEntry.kind === "play") && (selectedEntryRuntime?.availableActions[selectedEntryStudentIndex]?.length || 0) > 1 && <label>EX 技能形态<select value={selectedEntryAction?.key || ""} onChange={(event) => {
                const action = selectedEntryRuntime?.availableActions[selectedEntryStudentIndex]?.find((candidate) => candidate.key === event.target.value);
                if (!action) return;
                const nextCost = selectedEntryRuntime?.actionCosts[selectedEntryStudentIndex]?.find((candidate) => candidate.key === action.key)?.cost ?? action.baseCost;
                onEntryChange(selectedEntry.id, { exActionKey: action.key, costSpent: nextCost, playMode: action.forcedPlayMode || selectedEntry.playMode || "normal" });
              }}>{selectedEntryRuntime?.availableActions[selectedEntryStudentIndex]?.map((action) => <option key={action.key} value={action.key}>{action.label} · {action.baseCost}C</option>)}</select></label>}
              {(!selectedEntry.kind || selectedEntry.kind === "play") && <label>本次实际 COST<input className={selectedEntryPresentation?.loaned ? "loaned" : selectedEntryPresentation?.reduced ? "reduced" : ""} type="number" readOnly value={selectedEntryPresentation?.actualCost ?? selectedEntry.costSpent ?? 0} />{selectedEntryPresentation && <small>{selectedEntryPresentation.reduced ? `原 ${selectedEntryPresentation.baseCost}C，已减免 ${Number((selectedEntryPresentation.baseCost - selectedEntryPresentation.actualCost).toFixed(2))}C` : `基础费用 ${selectedEntryPresentation.baseCost}C`}{selectedEntryPresentation.loaned ? `；当前 COST 不足但可前借 ${selectedEntryPresentation.debtAllowance}C` : ""}</small>}{selectedEntryPresentation && selectedEntryPresentation.sources.length > 0 && <small className="cost-runtime-sources">{selectedEntryPresentation.sources.join("；")}</small>}</label>}
              {(!selectedEntry.kind || selectedEntry.kind === "play") && <label>覆盖时长（秒）<input type="number" min={TIMELINE_STEP_SECONDS} max={duration} step={TIMELINE_STEP_SECONDS} value={selectedEntry.effectDurationSeconds ?? 1} onChange={(event) => onEntryChange(selectedEntry.id, { effectDurationSeconds: snapTimelineSecond(Number(event.target.value), duration) || TIMELINE_STEP_SECONDS })} /></label>}
              {(!selectedEntry.kind || selectedEntry.kind === "play") && <label>出牌后<select disabled={Boolean(selectedEntryAction?.forcedPlayMode)} value={selectedEntryPresentation?.effectiveMode || "normal"} onChange={(event) => onEntryChange(selectedEntry.id, { playMode: event.target.value as CostTrackEntry["playMode"] })}><option value="normal">普通沉底</option><option value="lock">锁牌留位</option><option value="copy">复制留位</option></select>{selectedEntryAction?.forcedPlayMode && <small>{selectedEntryAction.source || "该技能形态固定牌池行为"}</small>}</label>}
              {selectedEntrySkillTarget?.scope === "selectedAlly" && <label>EX 技能施加对象<select value={selectedEntry.effectTargetIndex ?? ""} onChange={(event) => onEntryChange(selectedEntry.id, { effectTargetIndex: event.target.value === "" ? undefined : Number(event.target.value) })}><option value="">请选择对象</option>{Array.from(selectedEntryRuntime?.active || []).filter((index) => !selectedEntrySkillTarget.excludesSelf || index !== selectedEntryStudentIndex).map((index) => <option key={index} value={index}>{builds[index].name || `角色${index + 1}`}</option>)}</select></label>}
              {selectedEntrySkillTarget?.scope === "selectedStrikers" && selectedEntryAction?.fixedTargetIndexes?.length ? <label>EX 技能施加对象<input readOnly value={selectedEntryAction.fixedTargetIndexes.map((index) => builds[index]?.name || `角色${index + 1}`).join("、")} /><small>首次使用“伊吹的好朋友！”后固定，后续 EX 与 NS 均作用于这两名好友。</small></label> : null}
              {selectedEntrySkillTarget?.scope === "selectedStrikers" && !selectedEntryAction?.fixedTargetIndexes?.length && <fieldset className="cost-effect-target-picker"><legend>EX 技能施加对象（{selectedEntryAction?.exactTargetCount ? `恰好 ${selectedEntryAction.exactTargetCount}` : `最多 ${selectedEntrySkillTarget.count ?? 3}`} 名）</legend>{Array.from(selectedEntryRuntime?.active || []).filter((index) => builds[index]?.position === "striker" && (!selectedEntrySkillTarget.excludesSelf || index !== selectedEntryStudentIndex)).map((index) => {
                const selected = (selectedEntry.effectTargetIndexes || []).includes(index);
                const limit = selectedEntryAction?.exactTargetCount ?? selectedEntrySkillTarget.count ?? 3;
                return <button type="button" key={index} className={selected ? "selected" : ""} onClick={() => {
                  const current = selectedEntry.effectTargetIndexes || [];
                  const next = selected ? current.filter((target) => target !== index) : current.length < limit ? [...current, index] : current;
                  onEntryChange(selectedEntry.id, { effectTargetIndexes: next });
                }}>{builds[index].name || `角色${index + 1}`}</button>;
              })}</fieldset>}
              {selectedEntryBuild?.exTargeting?.side === "enemy" && <label>敌方 / 点位目标<input value={selectedEntry.target || ""} placeholder="BOSS、目标名称或点位备注" onChange={(event) => onEntryChange(selectedEntry.id, { target: event.target.value })} /></label>}
              {selectedEntryConditionalGrant && <label>费用条件层数<input type="number" min="0" step="1" value={selectedEntry.costConditionCount ?? 0} onChange={(event) => onEntryChange(selectedEntry.id, { costConditionCount: Math.max(0, Math.round(Number(event.target.value) || 0)) })} /></label>}
              {selectedEntryExtraCost && <label>额外消耗 COST<input type="number" min="0" max={costEffectValue(selectedEntryExtraCost, selectedEntryBuild?.exLevel ?? 1)} step="1" value={selectedEntry.extraCostSpent ?? 0} onChange={(event) => onEntryChange(selectedEntry.id, { extraCostSpent: clampNumber(event.target.value, 0, costEffectValue(selectedEntryExtraCost, selectedEntryBuild?.exLevel ?? 1), 0) })} /></label>}
              <button className="cost-entry-delete" disabled={timelineLocked} onClick={() => { onEntryDelete(selectedEntry.id); setSelectedEntryId(null); }}><Trash2 size={15} />删除事件</button>
            </div>
          ) : <p className="hint">事件卡片可以直接左右拖动。设置时间后，传统编辑器里的释放条件会同步为战斗倒计时。</p>}
          {selectedEntryIssues.length > 0 && <div className="cost-track-selected-issues">{selectedEntryIssues.map((issue, index) => <span className={issue.severity} key={index}>{issue.message}</span>)}</div>}
        </div>}
      </aside>
      </div>

      {showTextPreview && <section className="cost-text-axis-preview">
        <div className="cost-track-heading compact">
          <div><h3>文字轴预览</h3><span>随轨道实时更新；待修正事件会保留在草稿中并明确标记</span></div>
          <button onClick={() => navigator.clipboard.writeText(textPreview)}><Copy size={15} />复制文字轴</button>
        </div>
        <pre>{textPreview}</pre>
      </section>}

      {eventManagerExpanded && <section className="cost-track-event-manager">
        <div className="cost-track-heading compact">
          <h3>时间事件管理</h3>
          <span>{timedEntries.length} 条已定时事件 · 从上到下按战斗时间执行</span>
        </div>
        <div className="cost-track-event-table" role="table" aria-label="时间轴全部事件">
          <div className="cost-track-event-row head" role="row">
            <span>顺序</span><span>轨道时刻</span><span>事件</span><span>文字轴触发</span><span>实际费用</span><span>技能对象</span><span>牌池行为</span><span>操作</span>
          </div>
          {timedEntries.map(({ entry, second }, index) => {
            const studentIndex = findEntryStudentIndex(phase, entry);
            const skillSourceIndex = findEntrySkillSourceIndex(phase, entry);
            const skillBuild = builds[skillSourceIndex];
            const runtime = entryRuntimeMap.get(entry.id);
            const targetNames = (entry.effectTargetIndexes?.length ? entry.effectTargetIndexes : Number.isInteger(entry.effectTargetIndex) ? [entry.effectTargetIndex!] : [])
              .map((targetIndex) => builds[targetIndex]?.name || `角色${targetIndex + 1}`)
              .join("、");
            const effectiveMode = runtime?.effectiveMode || entry.playMode || "normal";
            const costClass = runtime?.loaned ? "loaned" : runtime?.reduced ? "reduced" : runtime && !runtime.legal ? "invalid" : "";
            const textTriggerValue = entry.triggerType === "cost"
              ? `${(inspectCostTrackEntryAvailableCost(phase, entry.id) ?? 0).toFixed(1)}费`
              : entry.triggerType === "chain" ? "+ 上一事件" : formatCountdown(duration - second);
            return <div className={`cost-track-event-row ${selectedEntryId === entry.id ? "selected" : ""}`} role="row" key={entry.id}>
              <b>{index + 1}</b>
              <label><input disabled={timelineLocked} value={formatCountdown(duration - second)} onChange={(event) => { const countdown = parseClock(event.target.value); if (countdown !== null) setEntrySecond(entry, duration - countdown); }} /><small>{formatFrameSecond(second)}s</small></label>
              <button className="event-name" onClick={() => focusEntry(entry, second)}>{entryLabel(entry)}<small>{entry.kind && entry.kind !== "play" ? "轴事件" : skillBuild?.exTargeting?.side === "enemy" ? "敌方目标技能" : "学生 EX"}</small></button>
              <label className={`event-text-trigger ${entry.triggerType}`}>
                <select value={entry.triggerType} onChange={(event) => onEntryChange(entry.id, { triggerType: event.target.value as CostTrackEntry["triggerType"], triggerValue: "" })}>
                  <option value="time">时间</option>
                  <option value="cost">费用</option>
                  <option value="chain">衔接</option>
                </select>
                <small>{textTriggerValue}</small>
              </label>
              <span className={`event-cost ${costClass}`} title={[runtime?.problem, ...(runtime?.sources || [])].filter(Boolean).join("\n")}>{!entry.kind || entry.kind === "play" ? `${runtime?.actualCost ?? entry.costSpent ?? skillBuild?.exCost ?? 0}C` : "-"}{runtime?.reduced && <small>原 {runtime.baseCost}C</small>}{runtime?.loaned && <small>可前借</small>}</span>
              <span>{targetNames || entry.target || (skillBuild?.exTargeting?.scope === "self" ? "自身" : skillBuild?.exTargeting?.side === "enemy" ? "敌方/点位" : "-")}</span>
              <select disabled={Boolean(entry.kind && entry.kind !== "play") || Boolean(runtime?.action?.forcedPlayMode)} value={effectiveMode} onChange={(event) => onEntryChange(entry.id, { playMode: event.target.value as CostTrackEntry["playMode"] })}><option value="normal">普通沉底</option><option value="lock">锁牌留位</option><option value="copy">复制留位</option></select>
              <button className="icon-only danger" disabled={timelineLocked} title={timelineLocked ? "解锁轨道后才能删除" : "删除事件"} onClick={() => onEntryDelete(entry.id)}><Trash2 size={14} /></button>
            </div>;
          })}
          {timedEntries.length === 0 && <p className="hint">还没有已定时事件。把学生技能素材拖到轨道后，会在这里统一按时间管理。</p>}
        </div>
      </section>}

      <section className={`cost-track-validation ${validation.valid ? "valid" : "invalid"}`}>
        <div className="cost-track-validation-head">
          <div>
            {validation.valid ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
            <span><strong>{validation.valid ? "逻辑校验通过" : "仍可自由编辑"}</strong><small>{commitMessage}</small></span>
          </div>
          <button className="primary" onClick={commitTimeline}><MousePointer2 size={17} />严格校验并锁定</button>
        </div>
        {validation.issues.length > 0 ? (
          <div className="cost-track-issue-list">
            {validation.issues.slice(0, 12).map((issue, index) => <span className={issue.severity} key={`${issue.entryId || "global"}-${index}`}>{issue.severity === "error" ? "错误" : "提示"}：{issue.message}</span>)}
            {validation.issues.length > 12 && <span>另有 {validation.issues.length - 12} 条提示，请修正前面的事件后继续检查。</span>}
          </div>
        ) : <p>所有已放置事件均满足时间、费用、存活状态与当前 1/2/3 号出牌区规则。</p>}
      </section>

      {untimedEntries.length > 0 && (
        <section className="cost-track-untimed">
          <div><h3>未定时事件</h3><p>费用、衔接和未填写时间的事件不会擅自参与 COST 计算。</p></div>
          <div className="cost-track-untimed-list">
            {untimedEntries.map((entry) => <button key={entry.id} onClick={() => { setEntrySecond(entry, safePlayhead); focusEntry(entry, safePlayhead); }}>{entryLabel(entry)}<span>放到播放头</span></button>)}
          </div>
        </section>
      )}
    </div>
  );
}
