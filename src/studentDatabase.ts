import database from "./data/schaledb-students.json";

export type NsTriggerType =
  | "fixedInterval" | "battleStart" | "battleStartAndInterval"
  | "normalAttackCount" | "onNormalAttack" | "hpThreshold" | "allyHpThreshold"
  | "ammoEmpty" | "ammoThreshold" | "selfExUse" | "selfExUseCount" | "allyExUseCount"
  | "onKill" | "killCount" | "criticalHitCount" | "stackThreshold"
  | "fieldPresenceDuration" | "fieldEntry" | "stateEnded" | "customEvent";

export type SkillEffectTiming = {
  type: string;
  stat: string;
  target: string[];
  values: number[];
  valueSets?: number[][];
  applyFrame: number | null;
  applySeconds: number | null;
  durationSeconds: number | null;
  periodSeconds: number | null;
  uses: number | null;
};

export type SkillRecoveryEffect = {
  type: "flatSelf" | "percentTeam";
  values: number[];
  target: string[];
};

export type SkillTargeting = {
  side: "ally" | "enemy" | "none";
  scope: "self" | "selectedAlly" | "selectedStrikers" | "allAllies" | "allAlliesExceptSelf" | "lowestHpAlly" | "selectedEnemy" | "enemyArea" | "none";
  count: number | null;
  excludesSelf: boolean;
  selectable: boolean;
  rawTargets: string[];
};

export type SkillCostEffect = {
  type: "recoveryBase" | "recoveryPercent" | "costDiscountFlat" | "costDiscountPercent" | "directGrant" | "extraCostLimit" | "extraCostDiscount" | "copiedExBaseCost" | "costOverload";
  values: number[];
  /** Values selected by an in-battle condition rather than skill level. */
  conditionalValues?: number[];
  /** Level-scaled values indexed by an in-battle or roster condition. */
  conditionValueSets?: number[][];
  conditionLabel?: string;
  conditionKey?: string;
  conditionMax?: number;
  uses: number | null;
  usesByLevel: number[];
  target: SkillTargeting;
  applyFrame: number | null;
  applySeconds: number | null;
  durationSeconds: number | null;
  formula: "whileActive" | "nextEx" | "fixed" | "scaledByCondition" | "perRosterMember" | "optionalExtraCost" | "copiedTargetCost" | "byActivationCount" | "overloadDebt" | "byRosterSchoolCount" | "byRosterArmorStrikerCount" | "manualCondition";
};

export type SkillTiming = {
  /** Compatibility alias for actionSeconds. It is not effect duration. */
  animationSeconds: number | null;
  actionFrames: number | null;
  actionSeconds: number | null;
  firstApplicationFrame: number | null;
  firstApplicationSeconds: number | null;
  effectDurationSeconds: number | null;
  recoveryEffects: SkillRecoveryEffect[];
  targeting: SkillTargeting;
  costEffects: SkillCostEffect[];
  effects: SkillEffectTiming[];
};

export type DatabaseSkill = SkillTiming & {
  name: string;
  description: string;
  descriptions: string[];
};

export type NsTrigger = {
  type: NsTriggerType;
  label: string;
  automatic: boolean;
  firstTriggerSeconds: number | null;
  intervalSeconds: number | null;
  count: number | null;
  cooldownSeconds: number | null;
  maxActivations: number | null;
};

export type NsDatabaseSkill = DatabaseSkill & {
  intervalSeconds: number | null;
  trigger: NsTrigger;
};

export type StudentDatabaseEntry = {
  id: number;
  name: string;
  pathName: string;
  school: string;
  armorType: string;
  squadType: string;
  position: "striker" | "special";
  starGrade: number;
  baseRecovery: number;
  released: boolean[];
  iconUrl: string;
  ex: DatabaseSkill & { costs: number[] };
  ns: NsDatabaseSkill;
  gearNs: NsDatabaseSkill | null;
  ps: DatabaseSkill & { activation: "fieldEntry" | "event" };
  ss: DatabaseSkill & { activation: "fieldEntry" | "event" };
};

export const studentDatabase = database.students as StudentDatabaseEntry[];
export const studentDatabaseTimingCoverage = studentDatabase.reduce((coverage, student) => {
  coverage.exAction += student.ex.actionFrames !== null ? 1 : 0;
  coverage.exFirstApplication += student.ex.firstApplicationFrame !== null ? 1 : 0;
  coverage.nsAction += student.ns.actionFrames !== null ? 1 : 0;
  coverage.nsFirstApplication += student.ns.firstApplicationFrame !== null ? 1 : 0;
  return coverage;
}, {
  total: studentDatabase.length,
  exAction: 0,
  exFirstApplication: 0,
  nsAction: 0,
  nsFirstApplication: 0
});
export const studentDatabaseMeta = {
  source: database.source,
  generatedAt: database.generatedAt,
  schema: database.schema,
  region: database.region,
  timingNote: database.timingNote
};
