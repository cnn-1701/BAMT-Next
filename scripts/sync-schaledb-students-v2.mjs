import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sourceUrl = "https://schaledb.com/data/cn/students.min.json";
const imageBaseUrl = "https://schaledb.com/images/student/collection";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = resolve(root, "src/data/schaledb-students.json");
const costCatalogPath = resolve(root, "docs/cost-skill-catalog.md");

const roundSeconds = (value) => Math.round(value * 1000) / 1000;
const finiteNumber = (value) => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const secondsFromFrames = (value) => {
  const frames = finiteNumber(value);
  return frames !== null && frames >= 0 ? roundSeconds(frames / 30) : null;
};
const secondsFromMilliseconds = (value) => {
  const milliseconds = finiteNumber(value);
  return milliseconds !== null && milliseconds >= 0 ? roundSeconds(milliseconds / 1000) : null;
};
const skillTagLabels = {
  CostRegen: "COST回复力", EnhanceExDamageRate: "EX技能伤害率", Shield: "护盾",
  HealPower: "治愈力", MAXHP: "体力上限", Range: "射程", CostChange: "COST消耗"
};
const plainText = (value) => String(value || "")
  .replace(/<br\s*\/?>/gi, "\n")
  .replace(/<(?:b|d):([^>]+)>/g, (_, key) => skillTagLabels[key] || key)
  .replace(/<[^>]*>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const firstLine = (value) => plainText(value).split(/\r?\n/, 1)[0].trim();
const firstNumber = (text, pattern) => {
  const match = String(text || "").match(pattern);
  return match ? Number(match[1]) : null;
};

function mapEffectTimings(skill) {
  return (Array.isArray(skill?.Effects) ? skill.Effects : []).map((effect) => ({
    type: String(effect?.Type || ""),
    stat: String(effect?.Stat || ""),
    target: Array.isArray(effect?.Target) ? effect.Target.map(String) : effect?.Target ? [String(effect.Target)] : [],
    values: Array.isArray(effect?.Value?.[0]) ? effect.Value[0].map(Number) : [],
    valueSets: Array.isArray(effect?.Value) ? effect.Value.filter(Array.isArray).map((values) => values.map(Number)) : [],
    applyFrame: finiteNumber(effect?.ApplyFrame),
    applySeconds: secondsFromFrames(effect?.ApplyFrame),
    durationSeconds: secondsFromMilliseconds(effect?.Duration),
    periodSeconds: secondsFromMilliseconds(effect?.Period),
    uses: finiteNumber(effect?.Uses),
    overrideSlot: String(effect?.OverrideSlot || "")
  }));
}

function numericParameterValues(skill, parameterIndex) {
  const values = skill?.Parameters?.[parameterIndex];
  if (!Array.isArray(values)) return [];
  return values.map((value) => {
    const match = String(value).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : 0;
  });
}

function classifySkillTarget(skill) {
  const text = plainText(skill?.Desc).replace(/\s+/g, "");
  const rawTargets = [...new Set((skill?.Effects || []).flatMap((effect) => Array.isArray(effect?.Target) ? effect.Target : effect?.Target ? [effect.Target] : []).map(String))];
  const excludesSelf = /除自身外/.test(text);
  const count = firstNumber(text, /(?:对|选中|选择|选定)(\d+)名/) ?? firstNumber(text, /最多(\d+)名/);
  if (/敌方|敌人|敌军|BOSS|首领/.test(text)) {
    const area = /圆形范围|扇形范围|直线范围|矩形范围|范围内/.test(text);
    return { side: "enemy", scope: area ? "enemyArea" : "selectedEnemy", count: count ?? (area ? null : 1), excludesSelf: false, selectable: !area, rawTargets };
  }
  if (/我方|友方|自身/.test(text)) {
    if (/我方全体|全体学生|除自身外的我方单位(?!造成)/.test(text) && count === null) {
      return { side: "ally", scope: excludesSelf ? "allAlliesExceptSelf" : "allAllies", count: null, excludesSelf, selectable: false, rawTargets };
    }
    if (/自身/.test(text) && !/我方|友方/.test(text)) return { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets };
    if (/生命值百分比最低|生命值最低/.test(text)) return { side: "ally", scope: "lowestHpAlly", count: count ?? 1, excludesSelf, selectable: false, rawTargets };
    if (/前锋/.test(text) && count !== null) return { side: "ally", scope: "selectedStrikers", count, excludesSelf, selectable: true, rawTargets };
    if (count !== null || /对1名|选中1名|选择1名|选定1名/.test(text)) return { side: "ally", scope: "selectedAlly", count: count ?? 1, excludesSelf, selectable: true, rawTargets };
    return { side: "ally", scope: excludesSelf ? "allAlliesExceptSelf" : "allAllies", count: null, excludesSelf, selectable: false, rawTargets };
  }
  return { side: "none", scope: "none", count: null, excludesSelf: false, selectable: false, rawTargets };
}

function classifyEffectTarget(skill, rawTarget, fallback = classifySkillTarget(skill)) {
  const rawTargets = [...new Set((Array.isArray(rawTarget) ? rawTarget : rawTarget ? [rawTarget] : []).map(String))];
  if (!rawTargets.length) return fallback;
  const has = (value) => rawTargets.includes(value);
  const rawSet = new Set(rawTargets);
  if (rawSet.size === 1 && has("Self")) {
    return { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets };
  }
  if (has("Enemy") || has("EnemyMain") || has("EnemySupport")) {
    const area = fallback.side === "enemy" && fallback.scope === "enemyArea";
    return { side: "enemy", scope: area ? "enemyArea" : "selectedEnemy", count: fallback.count ?? (area ? null : 1), excludesSelf: false, selectable: !area, rawTargets };
  }
  if (has("Self") && has("AllyMain") && has("AllySupport")) {
    return { side: "ally", scope: "allAllies", count: null, excludesSelf: false, selectable: false, rawTargets };
  }
  if (has("AllyMain") && has("AllySupport") && !has("Self")) {
    return { side: "ally", scope: "allAlliesExceptSelf", count: null, excludesSelf: true, selectable: false, rawTargets };
  }
  if (has("Ally") || has("AllyMain") || has("AllySupport")) {
    if (fallback.side === "ally") return { ...fallback, rawTargets };
    return { side: "ally", scope: "selectedAlly", count: 1, excludesSelf: false, selectable: true, rawTargets };
  }
  return { ...fallback, rawTargets };
}

function mapCostEffects(skill, effects) {
  const targeting = classifySkillTarget(skill);
  const mapped = effects.flatMap((effect) => {
    if (effect.type === "CostChange") {
      const source = (skill?.Effects || []).find((candidate) => candidate?.Type === "CostChange" && finiteNumber(candidate?.ApplyFrame) === effect.applyFrame) || {};
      const rawScale = Array.isArray(source.Scale) ? source.Scale.map(Number) : [];
      const percent = source.ValueType === "Coefficient";
      let usesByLevel = [];
      const usePlaceholder = String(skill?.Desc || "").match(/EX技能使用<\?(\d+)>后失效/);
      if (usePlaceholder) usesByLevel = numericParameterValues(skill, Number(usePlaceholder[1]) - 1);
      const staticUses = finiteNumber(source.Uses);
      return [{
        type: percent ? "costDiscountPercent" : "costDiscountFlat",
        values: rawScale.map((value) => percent ? roundSeconds(value / 100) : value),
        uses: staticUses ?? 1,
        usesByLevel,
        target: classifyEffectTarget(skill, source.Target, targeting),
        applyFrame: effect.applyFrame,
        applySeconds: effect.applySeconds,
        durationSeconds: effect.durationSeconds,
        formula: "nextEx"
      }];
    }
    if (effect.stat === "RegenCost_Coefficient" && effect.values.length) {
      return [{ type: "recoveryPercent", values: effect.values.map((value) => roundSeconds(value / 100)), uses: null, usesByLevel: [], target: classifyEffectTarget(skill, effect.target, targeting), applyFrame: effect.applyFrame, applySeconds: effect.applySeconds, durationSeconds: effect.durationSeconds, formula: "whileActive" }];
    }
    if (effect.stat === "RegenCost_Base" && effect.values.length) {
      const valueSets = (effect.valueSets || []).map((values) => values.map((value) => roundSeconds(value)));
      const text = plainText(skill?.Desc);
      const schoolMatch = text.match(/编队内(?:编入)?([^\s，。]+(?:学园|联邦|学院))学生/);
      const armorStriker = /编队内[^\n。]*装甲前锋学生数/.test(text);
      const manualCondition = Boolean(effect.overrideSlot) && valueSets.length > 1 && valueSets.some((values, index) => index > 0 && values.some((value, level) => value !== valueSets[0]?.[level]));
      return [{
        type: "recoveryBase", values: effect.values.map((value) => roundSeconds(value)),
        conditionValueSets: valueSets.length > 1 ? valueSets : undefined,
        conditionLabel: schoolMatch ? `${schoolMatch[1]}学生数` : armorStriker ? "重型装甲前锋数（不含自身）" : manualCondition ? "条件是否成立" : undefined,
        conditionKey: schoolMatch ? "sameSchool" : armorStriker ? "HeavyArmor" : manualCondition ? effect.overrideSlot : undefined,
        conditionMax: schoolMatch ? valueSets.length : armorStriker ? Math.max(0, valueSets.length - 1) : manualCondition ? 1 : undefined,
        uses: null, usesByLevel: [], target: classifyEffectTarget(skill, effect.target, targeting),
        applyFrame: effect.applyFrame, applySeconds: effect.applySeconds, durationSeconds: effect.durationSeconds,
        formula: schoolMatch ? "byRosterSchoolCount" : armorStriker ? "byRosterArmorStrikerCount" : manualCondition ? "manualCondition" : "whileActive"
      }];
    }
    return [];
  });

  const rawDesc = String(skill?.Desc || "");
  const plainDesc = plainText(rawDesc);
  const directGrantPattern = /获得[\s\S]{0,100}?<\?(\d+)>技能COST/g;
  for (const match of rawDesc.matchAll(directGrantPattern)) {
    const parameterIndex = Number(match[1]) - 1;
    const context = rawDesc.slice(Math.max(0, match.index - 30), match.index + match[0].length);
    mapped.push({
      type: "directGrant",
      values: numericParameterValues(skill, parameterIndex),
      uses: 1,
      usesByLevel: [],
      target: classifySkillTarget({ ...skill, Desc: /对自身/.test(context) ? "对自身" : skill.Desc }),
      applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? secondsFromFrames(skill?.Duration),
      durationSeconds: null,
      formula: /层数×|数量×|学生数×/.test(context) ? "scaledByCondition" : "fixed"
    });
  }

  // Some skills encode dynamic COST text without a machine-readable Effect.
  // Keep the formula explicit so the timeline can either calculate it or ask
  // the editor for the missing condition count instead of inventing a value.
  const scaledGrantPattern = /获得\(([^()]{0,40})×<\?(\d+)>\)技能COST/g;
  for (const match of rawDesc.matchAll(scaledGrantPattern)) {
    const context = match[1];
    const values = numericParameterValues(skill, Number(match[2]) - 1);
    if (!values.length) continue;
    mapped.push({
      type: "directGrant", values, uses: 1, usesByLevel: [],
      target: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] },
      applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? 0,
      durationSeconds: null,
      formula: /编队已编入学生数/.test(context) ? "perRosterMember" : "scaledByCondition"
    });
  }

  // A few weapon/gear skills describe the discount only in prose. Preserve
  // their activation-count table instead of pretending it is level scaling.
  const activationDiscounts = [...plainDesc.matchAll(/第(\d+)次：COST消耗减少(\d+(?:\.\d+)?)/g)]
    .map((match) => ({ activation: Number(match[1]), value: -Number(match[2]) }));
  if (activationDiscounts.length && !mapped.some((effect) => effect.type === "costDiscountFlat" || effect.type === "costDiscountPercent")) {
    const maxActivation = Math.max(...activationDiscounts.map((item) => item.activation));
    const conditionalValues = Array.from({ length: maxActivation + 1 }, (_, activation) => activationDiscounts.find((item) => item.activation === activation)?.value ?? 0);
    mapped.push({
      type: "costDiscountFlat", values: [conditionalValues[1] ?? 0], conditionalValues,
      uses: 1, usesByLevel: [],
      target: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] },
      applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      durationSeconds: null, formula: "byActivationCount"
    });
  }

  // Some event-driven next-EX discounts are prose-only (for example Umika's
  // 55-normal-attack trigger) and have no CostChange entry in Effects.
  const proseDiscount = plainDesc.match(/COST消耗减少(\d+(?:\.\d+)?)/);
  if (proseDiscount && !activationDiscounts.length && !mapped.some((effect) => effect.type === "costDiscountFlat" || effect.type === "costDiscountPercent")) {
    mapped.push({
      type: "costDiscountFlat", values: [-Number(proseDiscount[1])], uses: 1, usesByLevel: [],
      target: /对自身/.test(plainDesc)
        ? { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] }
        : targeting,
      applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      durationSeconds: null, formula: "nextEx"
    });
  }

  if (/CostOverload|COST超载|费用超载/.test(rawDesc)) {
    const duration = effects.map((effect) => effect.durationSeconds).filter((value) => value !== null).sort((a, b) => b - a)[0]
      ?? firstNumber(plainDesc, /持续(\d+(?:\.\d+)?)秒/);
    mapped.push({
      type: "costOverload", values: [5], uses: null, usesByLevel: [], target: targeting,
      applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
      durationSeconds: duration, formula: "overloadDebt"
    });
  }

  const extraCostLimit = firstNumber(plainText(rawDesc), /最多可额外消耗(\d+(?:\.\d+)?)技能COST/);
  if (extraCostLimit !== null) mapped.push({
    type: "extraCostLimit", values: [extraCostLimit], uses: null, usesByLevel: [],
    target: { side: "ally", scope: "self", count: 1, excludesSelf: false, selectable: false, rawTargets: ["Self"] },
    applyFrame: null, applySeconds: null, durationSeconds: null, formula: "optionalExtraCost"
  });

  const extraDiscount = rawDesc.match(/额外消耗技能COST时[\s\S]{0,80}?减少<\?(\d+)>/);
  if (extraDiscount) mapped.push({
    type: "extraCostDiscount", values: numericParameterValues(skill, Number(extraDiscount[1]) - 1), uses: 1, usesByLevel: [],
    target: classifySkillTarget(skill), applyFrame: effects.map((effect) => effect.applyFrame).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
    applySeconds: effects.map((effect) => effect.applySeconds).filter((value) => value !== null).sort((a, b) => a - b)[0] ?? null,
    durationSeconds: effects.map((effect) => effect.durationSeconds).filter((value) => value !== null).sort((a, b) => b - a)[0] ?? null,
    formula: "nextEx"
  });

  if (/复制的技能牌的基础COST为\(选中目标的该EX技能的基础COST-1\)/.test(rawDesc)) mapped.push({
    type: "copiedExBaseCost", values: [-1], uses: 1, usesByLevel: [],
    target: classifySkillTarget(skill), applyFrame: null, applySeconds: null, durationSeconds: null, formula: "copiedTargetCost"
  });
  return mapped;
}

function renderSkillDescriptions(skill) {
  const parameters = Array.isArray(skill?.Parameters) ? skill.Parameters : [];
  const levelCount = Math.max(1, ...parameters.map((values) => Array.isArray(values) ? values.length : 0));
  return Array.from({ length: levelCount }, (_, level) => plainText(String(skill?.Desc || "").replace(/<\?(\d+)>/g, (_, rawIndex) => {
    const values = parameters[Number(rawIndex) - 1];
    return Array.isArray(values) ? String(values[Math.min(level, values.length - 1)] ?? "") : "";
  })));
}

function mapRecoveryEffects(effects) {
  return effects.flatMap((effect) => {
    if (!effect.values.length) return [];
    if (effect.stat === "RegenCost_Coefficient") {
      return [{ type: "percentTeam", values: effect.values.map((value) => roundSeconds(value / 100)), target: effect.target }];
    }
    if (effect.stat === "RegenCost_Base") {
      return [{ type: "flatSelf", values: effect.values.map((value) => roundSeconds(value)), target: effect.target }];
    }
    return [];
  });
}

function mapSkillTiming(skill) {
  const effects = mapEffectTimings(skill);
  const frames = effects.map((effect) => effect.applyFrame).filter((value) => value !== null);
  const durations = effects.map((effect) => effect.durationSeconds).filter((value) => value !== null);
  const firstApplicationFrame = frames.length ? Math.min(...frames) : null;
  return {
    // Legacy alias: action animation time only, never effect coverage.
    animationSeconds: secondsFromFrames(skill?.Duration),
    actionFrames: finiteNumber(skill?.Duration),
    actionSeconds: secondsFromFrames(skill?.Duration),
    firstApplicationFrame,
    firstApplicationSeconds: secondsFromFrames(firstApplicationFrame),
    effectDurationSeconds: durations.length ? Math.max(...durations) : null,
    recoveryEffects: mapRecoveryEffects(effects),
    targeting: classifySkillTarget(skill),
    costEffects: mapCostEffects(skill, effects),
    effects
  };
}

function classifyNsTrigger(skill) {
  const label = firstLine(skill?.Desc);
  const text = label.replace(/\s+/g, "");
  const interval = firstNumber(text, /每(\d+(?:\.\d+)?)秒/);
  const cooldown = firstNumber(text, /冷却时间[:：]?(\d+(?:\.\d+)?)秒/);
  const count = firstNumber(text, /每(?:进行)?(\d+)次/)
    ?? firstNumber(text, /(?:累计|合计)(\d+)次/)
    ?? firstNumber(text, /拥有(\d+)个/);
  const base = {
    type: "customEvent", label, automatic: false,
    firstTriggerSeconds: null, intervalSeconds: null,
    count, cooldownSeconds: cooldown, maxActivations: null
  };
  if (/战斗开始时/.test(text) && interval !== null) return { ...base, type: "battleStartAndInterval", automatic: true, firstTriggerSeconds: 0, intervalSeconds: interval };
  if (/战斗开始时/.test(text)) return { ...base, type: "battleStart", automatic: true, firstTriggerSeconds: 0, maxActivations: 1 };
  if (interval !== null && !/(使用EX技能|状态|装置|进入|退出|解除)/.test(text)) return { ...base, type: "fixedInterval", automatic: true, firstTriggerSeconds: interval, intervalSeconds: interval };
  if (/普通攻击/.test(text) && /(每|累计|合计)/.test(text)) return { ...base, type: "normalAttackCount" };
  if (/普通攻击时/.test(text)) return { ...base, type: "onNormalAttack" };
  if ((/(?:友方|我方单位).*(?:HP|生命值)|(?:除自身外).*(?:HP|生命值)|(?:HP|生命值).*我方单位/i.test(text)) && /(?:以下|不高于|小于|低于|<=|≤)/.test(text)) return { ...base, type: "allyHpThreshold" };
  if (/(?:HP|生命值).*(?:以下|不高于|小于|低于|<=|≤)/i.test(text)) return { ...base, type: "hpThreshold" };
  if (/(?:弹药|余弹数).*(?:耗尽|为空|用尽|归零)/.test(text)) return { ...base, type: "ammoEmpty" };
  if (/(?:弹药|余弹数).*(?:以下|不高于|小于|低于|<=|≤)/.test(text)) return { ...base, type: "ammoThreshold" };
  if (/友方.*使用.*EX技能/.test(text)) return { ...base, type: "allyExUseCount" };
  if (/使用.*EX技能/.test(text) && /(每|累计|合计)/.test(text)) return { ...base, type: "selfExUseCount" };
  if (/使用.*EX技能/.test(text)) return { ...base, type: "selfExUse" };
  if (/(击败|消灭).*敌/.test(text) && /(每|累计|合计)/.test(text)) return { ...base, type: "killCount" };
  if (/(击败|消灭).*敌/.test(text)) return { ...base, type: "onKill" };
  if (/暴击/.test(text) && /(每|累计|合计)/.test(text)) return { ...base, type: "criticalHitCount" };
  if (/(叠加|层数|个数|拥有|获得).*(?:达到|为|个|层|份)/.test(text)) return { ...base, type: "stackThreshold" };
  if (/(登场|在场|存在|驻场).*(\d+(?:\.\d+)?)秒/.test(text)) return { ...base, type: "fieldPresenceDuration", firstTriggerSeconds: firstNumber(text, /(\d+(?:\.\d+)?)秒/) };
  if (/(战术入场|入场)时/.test(text)) return { ...base, type: "fieldEntry" };
  if (/(状态|装置|射击).*(结束|解除|消失|退出)|自身(?:退出|失去)时/.test(text)) return { ...base, type: "stateEnded" };
  return base;
}

const mapEx = (skill = {}) => ({
  name: String(skill.Name || ""), description: String(skill.Desc || ""), descriptions: renderSkillDescriptions(skill),
  costs: Array.isArray(skill.Cost) ? skill.Cost.map(Number) : [], ...mapSkillTiming(skill)
});
const mapNs = (skill = {}) => {
  const trigger = classifyNsTrigger(skill);
  return {
    name: String(skill.Name || ""), description: String(skill.Desc || ""), descriptions: renderSkillDescriptions(skill),
    intervalSeconds: trigger.intervalSeconds, trigger, ...mapSkillTiming(skill)
  };
};
const mapPassive = (skill = {}) => ({
  name: String(skill.Name || ""), description: String(skill.Desc || ""), descriptions: renderSkillDescriptions(skill),
  activation: /(战术入场|入场)时/.test(firstLine(skill.Desc)) ? "fieldEntry" : "event",
  ...mapSkillTiming(skill)
});

const localSourcePath = process.argv[2];
const payload = localSourcePath
  ? JSON.parse(await readFile(resolve(localSourcePath), "utf8"))
  : await (async () => {
      const response = await fetch(sourceUrl, { headers: { "User-Agent": "BAMT-Next student database sync" } });
      if (!response.ok) throw new Error(`SchaleDB download failed: ${response.status} ${response.statusText}`);
      return response.json();
    })();
const students = Array.isArray(payload) ? payload : Object.values(payload);

const index = students.filter((student) => Array.isArray(student.IsReleased) && Boolean(student.IsReleased[0]))
  .map((student) => {
    const skills = student.Skills || {};
    return {
      id: Number(student.Id), name: String(student.Name || student.PersonalName || student.PathName || student.Id),
      pathName: String(student.PathName || ""), school: String(student.School || ""),
      armorType: String(student.ArmorType || ""),
      squadType: String(student.SquadType || ""), position: student.SquadType === "Main" ? "striker" : "special",
      starGrade: Number(student.StarGrade || 1), baseRecovery: Number(student.RegenCost || 700),
      released: student.IsReleased.map(Boolean), iconUrl: `${imageBaseUrl}/${student.Id}.webp`,
      ex: mapEx(skills.Ex), ns: mapNs(skills.Public), gearNs: skills.GearPublic ? mapNs(skills.GearPublic) : null,
      ps: mapPassive(skills.Passive),
      ss: mapPassive(skills.ExtraPassive)
    };
  }).sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  schema: "bamt.schaledb.students.v2", source: sourceUrl, generatedAt: new Date().toISOString(), region: "JP",
  timingNote: "actionSeconds uses skill action frames; firstApplicationSeconds uses Effects.ApplyFrame; effectDurationSeconds and periodSeconds use effect milliseconds.",
  students: index
}, null, 2)}\n`, "utf8");

const targetLabels = {
  self: "自身", selectedAlly: "选择的友方", selectedStrikers: "选择的前锋", allAllies: "我方全体",
  allAlliesExceptSelf: "除自身外我方全体", lowestHpAlly: "生命最低友方", selectedEnemy: "选择的敌人",
  enemyArea: "敌方区域", none: "未指定"
};
const effectLabels = {
  recoveryBase: "回费值增加", recoveryPercent: "回费倍率增加", costDiscountFlat: "下次 EX 固定减费",
  costDiscountPercent: "下次 EX 比例减费", directGrant: "直接获得 COST", extraCostLimit: "可额外消耗 COST 上限",
  extraCostDiscount: "额外消耗 COST 减免", copiedExBaseCost: "复制牌基础 COST 修正", costOverload: "COST 超载额度"
};
const catalogRows = index.flatMap((student) => [["EX", student.ex], ["NS", student.ns], ["装备NS", student.gearNs], ["PS", student.ps], ["SS", student.ss]]
  .flatMap(([kind, skill]) => (skill?.costEffects || []).map((effect) => {
    const maxValue = effect.values[effect.values.length - 1] ?? 0;
    const formulaSuffix = effect.formula === "perRosterMember" ? " × 编队人数"
      : effect.formula === "scaledByCondition" ? " × 条件层数"
      : effect.formula === "byRosterSchoolCount" ? `（按同校人数：${(effect.conditionValueSets || []).map((values, index) => `${index + 1}人=${values.at(-1) ?? 0}`).join(" / ")}）`
      : effect.formula === "byRosterArmorStrikerCount" ? `（按重甲前锋数：${(effect.conditionValueSets || []).map((values, index) => `${index}人=${values.at(-1) ?? 0}`).join(" / ")}）`
      : effect.formula === "manualCondition" ? `（条件未满足/满足：${(effect.conditionValueSets || []).map((values) => values.at(-1) ?? 0).join(" / ")}）`
      : effect.formula === "byActivationCount" ? `（按触发次数：${(effect.conditionalValues || []).slice(1).join(" / ")}）`
      : effect.formula === "overloadDebt" ? "（可前借）" : "";
    const value = `${effect.type === "recoveryPercent" || effect.type === "costDiscountPercent" ? `${maxValue}%` : String(maxValue)}${formulaSuffix}`;
    const timing = effect.applyFrame !== null ? `${effect.applyFrame} 帧 / ${effect.applySeconds}s` : "入场/条件触发";
    const duration = effect.durationSeconds !== null ? `${effect.durationSeconds}s` : effect.formula === "nextEx" ? `${effect.usesByLevel.at(-1) ?? effect.uses ?? 1} 次 EX` : "即时/常驻";
    const targetCount = effect.target.scope === "selectedStrikers" && effect.target.count ? `（最多 ${effect.target.count} 名）` : "";
    return `| ${student.name} | ${kind} | ${skill.name || "-"} | ${effectLabels[effect.type]} ${value} | ${targetLabels[effect.target.scope] || effect.target.scope}${targetCount} | ${timing} | ${duration} |`;
  })));
await mkdir(dirname(costCatalogPath), { recursive: true });
await writeFile(costCatalogPath, `# BAMT 费用相关技能目录\n\n> 本文件由 \`scripts/sync-schaledb-students-v2.mjs\` 从 SchaleDB 学生数据自动生成。对象按每条底层效果独立解析，不能用整段技能说明替代。\n\n| 学生 | 技能 | 技能名 | 费用效果（最高等级） | 施加对象 | 生效 | 持续/次数 |\n|---|---|---|---|---|---|---|\n${catalogRows.join("\n")}\n`, "utf8");
console.log(`Wrote ${index.length} JP-released students to ${outputPath}`);
console.log(`Wrote ${catalogRows.length} cost effects to ${costCatalogPath}`);
