import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sourceUrl = "https://schaledb.com/data/cn/students.min.json";
const imageBaseUrl = "https://schaledb.com/images/student/collection";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = resolve(root, "src/data/schaledb-students.json");

function firstNumber(text, pattern) {
  const match = String(text || "").match(pattern);
  return match ? Number(match[1]) : null;
}

function secondsFromFrames(value) {
  const frames = Number(value);
  return Number.isFinite(frames) && frames > 0 ? Math.round(frames / 30 * 1000) / 1000 : null;
}

const localSourcePath = process.argv[2];
const students = localSourcePath
  ? JSON.parse(await readFile(resolve(localSourcePath), "utf8"))
  : await (async () => {
      const response = await fetch(sourceUrl, { headers: { "User-Agent": "BAMT-Next student database sync" } });
      if (!response.ok) throw new Error(`SchaleDB download failed: ${response.status} ${response.statusText}`);
      return response.json();
    })();

const index = students
  .filter((student) => Array.isArray(student.IsReleased) && student.IsReleased.some(Boolean))
  .map((student) => {
    const skills = Array.isArray(student.Skills) ? student.Skills : [];
    const ex = skills.find((skill) => skill.SkillType === "ex");
    const ns = skills.find((skill) => skill.SkillType === "normal") || skills.find((skill) => skill.SkillType === "gearnormal");
    const ps = skills.find((skill) => skill.SkillType === "passive");
    const ss = skills.find((skill) => skill.SkillType === "sub");
    const nsDescription = String(ns?.Desc || "");
    return {
      id: Number(student.Id),
      name: String(student.Name || student.PersonalName || student.PathName || student.Id),
      pathName: String(student.PathName || ""),
      school: String(student.School || ""),
      squadType: String(student.SquadType || ""),
      position: student.SquadType === "Main" ? "striker" : "special",
      starGrade: Number(student.StarGrade || 1),
      baseRecovery: Number(student.RegenCost || 700),
      released: student.IsReleased.map(Boolean),
      iconUrl: `${imageBaseUrl}/${student.Id}.webp`,
      ex: {
        name: String(ex?.Name || ""),
        description: String(ex?.Desc || ""),
        costs: Array.isArray(ex?.Cost) ? ex.Cost.map(Number) : [],
        animationSeconds: secondsFromFrames(ex?.Duration)
      },
      ns: {
        name: String(ns?.Name || ""),
        description: nsDescription,
        intervalSeconds: firstNumber(nsDescription, /(?:每|间隔)\s*(\d+(?:\.\d+)?)\s*秒/),
        animationSeconds: secondsFromFrames(ns?.Duration)
      },
      ps: { name: String(ps?.Name || ""), description: String(ps?.Desc || "") },
      ss: { name: String(ss?.Name || ""), description: String(ss?.Desc || "") }
    };
  })
  .sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify({
  schema: "bamt.schaledb.students.v1",
  source: sourceUrl,
  generatedAt: new Date().toISOString(),
  durationNote: "SchaleDB Duration is converted from 30 fps frame counts; verify unusual skills manually.",
  students: index
}, null, 2)}\n`, "utf8");

console.log(`Wrote ${index.length} released students to ${outputPath}`);
