import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

const timelinePath = path.resolve(process.argv[2] || "data/timelines/总力战轴.clip.json");
const phaseIndex = Math.max(0, Number(process.argv[3]) || 0);
const entrySource = `
  import fs from "node:fs";
  import { inspectCostTrackRuntime } from "./src/TimelineCostTracks.tsx";
  const document = JSON.parse(fs.readFileSync(${JSON.stringify(timelinePath)}, "utf8"));
  const phase = document.phases[${phaseIndex}];
  const waterShirokoIndex = phase.students.findIndex((name) => name === "白子（泳装）");
  const cherinoIndex = phase.students.findIndex((name) => name === "切里诺");
  if (waterShirokoIndex >= 0) {
    const state = inspectCostTrackRuntime(phase, 1);
    const reducedTargets = state.appliedCostEffects
      .filter((effect) => effect.sourceIndex === waterShirokoIndex && effect.type === "costDiscountFlat")
      .flatMap((effect) => effect.targets);
    if (!reducedTargets.length || reducedTargets.includes(waterShirokoIndex)) {
      throw new Error("Water Shiroko battle-start discount was not applied to allies correctly");
    }
  }
  const checkpoints = [0, 1, ...phase.entries
    .map((entry) => Number(entry.timelineSecond))
    .filter(Number.isFinite)
    .flatMap((second) => [second, second + 1 / 30])];
  for (const second of [...new Set(checkpoints)].sort((left, right) => left - right)) {
    const state = inspectCostTrackRuntime(phase, second);
    console.log(JSON.stringify({
      second,
      cost: Number(state.cost.toFixed(3)),
      hand: state.hand.map((index) => phase.students[index]),
      deck: state.deck.map((index) => phase.students[index]),
      nextCosts: state.nextCosts,
      nextCostSources: state.nextCostSources,
      appliedCostEffects: state.appliedCostEffects,
      automaticCostEffects: second === 0 ? state.automaticCostEffects : undefined
    }));
  }
  if (cherinoIndex >= 0) {
    const cherinoPlay = phase.entries
      .filter((entry) => (entry.kind === undefined || entry.kind === "play") && entry.cardIndex === cherinoIndex && (entry.playMode || "normal") === "normal")
      .sort((left, right) => Number(left.timelineSecond) - Number(right.timelineSecond))[0];
    if (cherinoPlay) {
      const after = inspectCostTrackRuntime(phase, Number(cherinoPlay.timelineSecond));
      if (after.hand.includes(cherinoIndex)) throw new Error("Cherino remained in hand after a legal normal play");
    }
  }
`;

const result = await esbuild.build({
  stdin: { contents: entrySource, resolveDir: process.cwd(), sourcefile: "timeline-runtime-check.ts" },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  loader: { ".ts": "ts", ".tsx": "tsx", ".json": "json" }
});

await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
