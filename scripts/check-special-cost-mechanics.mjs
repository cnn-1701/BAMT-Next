import esbuild from "esbuild";
import vm from "node:vm";

const entrySource = `
  import {
    createStudentBuild,
    createStudentBuildFromDatabase,
    inspectCostTrackEntryRuntime,
    inspectCostTrackRuntime
  } from "./src/TimelineCostTracks.tsx";
  import { studentDatabase } from "./src/studentDatabase.ts";

  const ids = {
    hanako: 10074,
    noa: 10109,
    neru: 10111,
    mika: 10122,
    kisaki: 10145,
    nagisa: 20048
  };
  const student = (id) => {
    const value = studentDatabase.find((candidate) => candidate.id === id);
    if (!value) throw new Error(\`Missing student database entry \${id}\`);
    return value;
  };
  const build = (id, index, duration = 240) => createStudentBuildFromDatabase(
    student(id),
    createStudentBuild(student(id).name, index),
    duration
  );
  const dummy = (name, index, exCost = 1) => ({ ...createStudentBuild(name, index), exCost });
  const phase = (builds, entries = [], startCost = 10) => ({
    title: "special-cost-test",
    students: builds.map((item) => item.name),
    studentBuilds: builds,
    entries,
    selectedCards: [0, 1, 2, 3, 4],
    deckOrder: [0, 1, 2, 3, 4, 5],
    costTrackSettings: {
      durationSeconds: 240,
      startCost,
      recoveryBonusPercent: 0,
      flatRecoveryBonus: 0,
      specialS4Count: 0
    }
  });
  const play = (id, cardIndex, second, exActionKey, effectTargetIndex) => ({
    id,
    kind: "play",
    triggerType: "time",
    triggerValue: "",
    card: "",
    target: "",
    note: "",
    cardIndex,
    timelineSecond: second,
    exActionKey,
    effectTargetIndex,
    playMode: "normal"
  });
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };

  {
    const builds = [build(ids.mika, 0), ...Array.from({ length: 5 }, (_, index) => dummy(\`Mika ally \${index + 1}\`, index + 1))];
    const entries = [
      play("mika-enter", 0, 0, "enter"),
      play("mika-shot-1", 0, 5, "attack"),
      play("mika-shot-2", 0, 10, "attack"),
      play("mika-shot-3", 0, 15, "attack"),
      play("mika-exit", 0, 16, "exit")
    ];
    const testPhase = phase(builds, entries);
    const entered = inspectCostTrackRuntime(testPhase, 0);
    assert(entered.hand.includes(0), "Swimsuit Mika did not stay in hand after entering continuous-fire state");
    assert(entered.availableActions[0].some((action) => action.key === "exit" && action.baseCost === 0), "Swimsuit Mika 0C exit action is missing");
    const thirdShot = inspectCostTrackEntryRuntime(testPhase, "mika-shot-3");
    assert(thirdShot?.actualCost === 6 && thirdShot.effectiveMode === "lock", "Swimsuit Mika escalating locked attack cost is incorrect");
    const exited = inspectCostTrackRuntime(testPhase, 16);
    assert(!exited.hand.includes(0), "Swimsuit Mika did not rotate after the 0C exit action");
  }

  {
    const builds = [build(ids.hanako, 0), ...Array.from({ length: 5 }, (_, index) => dummy(\`Hanako ally \${index + 1}\`, index + 1))];
    const entries = [
      play("ally-1", 1, 1),
      play("ally-2", 2, 5),
      play("ally-3", 3, 9),
      play("hanako-water", 0, 13)
    ];
    const testPhase = phase(builds, entries);
    const before = inspectCostTrackEntryRuntime(testPhase, "hanako-water");
    assert(before?.effectiveMode === "lock", "Swimsuit Hanako did not lock with at least one water token");
    const after = inspectCostTrackRuntime(testPhase, 13);
    assert(after.hand.includes(0), "Swimsuit Hanako rotated despite consuming a water token");
    assert(after.specialStates[0].waterTokens === 0 && after.specialStates[0].waterProgress === 20, "Swimsuit Hanako water state was not consumed correctly");
  }

  {
    const builds = [build(ids.neru, 0), ...Array.from({ length: 5 }, (_, index) => dummy(\`Neru ally \${index + 1}\`, index + 1))];
    const entries = [play("neru-transform", 0, 0, "base"), play("neru-attack", 0, 8, "attack")];
    const testPhase = phase(builds, entries);
    const transformed = inspectCostTrackRuntime(testPhase, 0);
    assert(transformed.hand.includes(0), "Uniform Neru did not stay in hand after the 1C transformation");
    assert(transformed.availableActions[0][0]?.key === "attack" && transformed.availableActions[0][0]?.baseCost === 4, "Uniform Neru transformed EX was not exposed as 4C");
    const after = inspectCostTrackRuntime(testPhase, 8);
    assert(!after.hand.includes(0), "Uniform Neru transformed attack did not rotate normally");
  }

  {
    const builds = [build(ids.kisaki, 0), ...Array.from({ length: 5 }, (_, index) => dummy(\`Kisaki ally \${index + 1}\`, index + 1))];
    const entries = [
      { ...play("kisaki-base", 0, 0, "base"), effectTargetIndexes: [1, 2, 3] },
      play("kisaki-exercise-1", 0, 1, "exercise"),
      play("kisaki-exercise-2", 0, 2, "exercise")
    ];
    const testPhase = phase(builds, entries);
    const replaced = inspectCostTrackRuntime(testPhase, 0);
    assert(replaced.hand.includes(0), "Swimsuit Kisaki did not stay in hand after creating replacement cards");
    assert(replaced.availableActions[0][0]?.key === "exercise" && replaced.availableActions[0][0]?.baseCost === 0, "Swimsuit Kisaki did not expose the 0C replacement card");
    const firstReplacement = inspectCostTrackEntryRuntime(testPhase, "kisaki-exercise-1");
    assert(firstReplacement?.legal && firstReplacement.effectiveMode === "lock", \`Swimsuit Kisaki first 0C replacement did not stay in place: \${JSON.stringify(firstReplacement)}\`);
    const finished = inspectCostTrackRuntime(testPhase, 2);
    assert(!finished.hand.includes(0) && finished.specialStates[0].replacementUses === 0, \`Swimsuit Kisaki final 0C replacement did not restore and rotate the original card: \${JSON.stringify({ hand: finished.hand, deck: finished.deck, state: finished.specialStates[0] })}\`);
  }

  {
    const builds = [build(ids.noa, 0), ...Array.from({ length: 5 }, (_, index) => dummy(\`Noa ally \${index + 1}\`, index + 1))];
    const entries = [
      play("noa-regular-1", 0, 0, "base"),
      play("noa-cycle-1", 1, 5),
      play("noa-cycle-2", 2, 9),
      play("noa-cycle-3", 3, 13),
      play("noa-regular-2", 0, 17, "base")
    ];
    const testPhase = phase(builds, entries);
    const ready = inspectCostTrackRuntime(testPhase, 21);
    assert(ready.availableActions[0][0]?.key === "lightsOut" && ready.availableActions[0][0]?.baseCost === 3, "Pajama Noa special EX did not replace the card after two regular EX uses");
    assert(ready.recoveryPerSecond > 0.42, "Pajama Noa event-triggered recovery buff did not affect COST recovery");
  }

  {
    const target = dummy("Loan target", 1, 10);
    const builds = [build(ids.nagisa, 0), target, ...Array.from({ length: 4 }, (_, index) => dummy(\`Nagisa ally \${index + 1}\`, index + 2))];
    const entries = [play("nagisa-overload", 0, 0, "base", 1), play("loaned-play", 1, 3)];
    const testPhase = phase(builds, entries);
    const loaned = inspectCostTrackEntryRuntime(testPhase, "loaned-play");
    assert(loaned?.legal && loaned.loaned && loaned.debtAllowance === 5, "Swimsuit Nagisa overload did not authorize a COST-deficit play");
    const after = inspectCostTrackRuntime(testPhase, 3);
    assert(after.cost < 0, "COST overload did not preserve the temporary negative balance");
  }

  console.log("Special COST/card-state regression checks passed");
`;

const result = await esbuild.build({
  stdin: { contents: entrySource, resolveDir: process.cwd(), sourcefile: "special-cost-check.ts" },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  loader: { ".ts": "ts", ".tsx": "tsx", ".json": "json" }
});

vm.runInThisContext(result.outputFiles[0].text, {
  filename: "special-cost-check.bundle.cjs"
});
