import { Calculator, Clock3, Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  calculateRaidClearTime,
  calculateRaidScoreBreakdown,
  defaultRaidScoreSettings,
  formatRaidElapsed,
  raidDifficulties,
  type RaidDifficulty,
  type RaidDuration,
  type RaidScoreSettings
} from "./raidScore";

type TimeInputMode = "elapsed" | "remaining";
type CalculatorMode = "time" | "score";
type PhaseInput = { id: number; value: string };

const difficultyLabels: Record<RaidDifficulty, string> = {
  Normal: "NORMAL",
  Hard: "HARD",
  VeryHard: "VERY HARD",
  Hardcore: "HARDCORE",
  Extreme: "EXTREME",
  Insane: "INSANE",
  Torment: "TORMENT",
  Lunatic: "LUNATIC"
};

const durationLabels: Record<RaidDuration, string> = {
  180: "3 分钟",
  240: "4 分钟",
  270: "4 分 30 秒"
};

function parseTimeInput(raw: string) {
  const value = raw.trim().replace("：", ":");
  if (!value) return null;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const match = value.match(/^(\d+):([0-5]?\d(?:\.\d+)?)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatScore(value: number) {
  return Math.round(value).toLocaleString("zh-CN");
}

export function RaidScoreCalculator() {
  const [mode, setMode] = useState<CalculatorMode>("time");
  const [timeMode, setTimeMode] = useState<TimeInputMode>("elapsed");
  const [settings, setSettings] = useState<RaidScoreSettings>(defaultRaidScoreSettings);
  const [phases, setPhases] = useState<PhaseInput[]>([{ id: 1, value: "" }]);
  const [targetScore, setTargetScore] = useState("");
  const [copied, setCopied] = useState(false);

  const phaseResults = useMemo(() => phases.map((phase) => {
    const input = parseTimeInput(phase.value);
    const valid = input !== null && input >= 0 && input <= settings.duration;
    const elapsed = !valid ? null : timeMode === "elapsed" ? input : settings.duration - input;
    return { ...phase, input, elapsed, valid };
  }), [phases, settings.duration, timeMode]);

  const allPhasesValid = phaseResults.every((phase) => phase.valid);
  const totalElapsed = allPhasesValid
    ? phaseResults.reduce((sum, phase) => sum + (phase.elapsed ?? 0), 0)
    : null;
  const breakdown = totalElapsed === null ? null : calculateRaidScoreBreakdown(totalElapsed, settings);

  const reverseTime = useMemo(() => {
    const score = Number(targetScore.replace(/,/g, ""));
    return targetScore.trim() && Number.isFinite(score) ? calculateRaidClearTime(score, settings) : null;
  }, [settings, targetScore]);

  const updateSetting = <K extends keyof RaidScoreSettings>(key: K, value: RaidScoreSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const reset = () => {
    setSettings(defaultRaidScoreSettings);
    setPhases([{ id: 1, value: "" }]);
    setTargetScore("");
    setCopied(false);
  };

  const addPhase = () => {
    setPhases((current) => [...current, { id: Math.max(...current.map((phase) => phase.id)) + 1, value: "" }]);
  };

  const removePhase = (id: number) => {
    setPhases((current) => current.length === 1 ? current : current.filter((phase) => phase.id !== id));
  };

  const copyResult = async () => {
    if (!breakdown || totalElapsed === null) return;
    const text = `${difficultyLabels[settings.difficulty]} / ${phases.length}P / 总用时 ${formatRaidElapsed(totalElapsed)} / ${formatScore(breakdown.total)} 分`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <section className="raid-calculator-page section-view">
      <header className="raid-calculator-header">
        <div className="raid-calculator-title">
          <span className="raid-calculator-icon"><Calculator size={24} /></span>
          <div>
            <small>RAID SCORE TOOL</small>
            <h1>总力战分数计算器</h1>
            <p>按单刀或多 P 的战斗用时、剩余时间计算分数，也可由目标分数反推允许用时。</p>
          </div>
        </div>
        <button className="raid-calculator-reset" onClick={reset}><RotateCcw size={16} />重置</button>
      </header>

      <div className="raid-calculator-mode" role="tablist" aria-label="计算方式">
        <button className={mode === "time" ? "active" : ""} onClick={() => setMode("time")}>按时间算分</button>
        <button className={mode === "score" ? "active" : ""} onClick={() => setMode("score")}>按分数反推</button>
      </div>

      <div className="raid-calculator-workspace">
        <div className="raid-calculator-inputs">
          <section className="raid-calculator-settings">
            <div className="raid-calculator-section-heading">
              <div><strong>计算条件</strong><span>选择本次总力战的难度与单 P 时限</span></div>
            </div>
            <div className="raid-calculator-field-grid">
              <label>难度
                <select value={settings.difficulty} onChange={(event) => updateSetting("difficulty", event.target.value as RaidDifficulty)}>
                  {raidDifficulties.map((difficulty) => <option key={difficulty} value={difficulty}>{difficultyLabels[difficulty]}</option>)}
                </select>
              </label>
              <label>战斗时限
                <select value={settings.duration} onChange={(event) => updateSetting("duration", Number(event.target.value) as RaidDuration)}>
                  {([180, 240, 270] as RaidDuration[]).map((duration) => <option key={duration} value={duration}>{durationLabels[duration]}</option>)}
                </select>
              </label>
            </div>
          </section>

          {mode === "time" ? (
            <section className="raid-calculator-phases">
              <div className="raid-calculator-section-heading">
                <div><strong>队伍记录</strong><span>每一行对应一支队伍，最后一行为收刀</span></div>
                <div className="raid-calculator-segments" role="group" aria-label="时间输入方式">
                  <button className={timeMode === "elapsed" ? "active" : ""} onClick={() => setTimeMode("elapsed")}>战斗用时</button>
                  <button className={timeMode === "remaining" ? "active" : ""} onClick={() => setTimeMode("remaining")}>剩余时间</button>
                </div>
              </div>
              <div className="raid-calculator-phase-list">
                {phaseResults.map((phase, index) => (
                  <div className={`raid-calculator-phase-row${phase.value && !phase.valid ? " invalid" : ""}`} key={phase.id}>
                    <span className="raid-calculator-phase-index">P{index + 1}</span>
                    <span className={index === phases.length - 1 ? "finish" : "retreat"}>{index === phases.length - 1 ? "收刀" : "撤退"}</span>
                    <label>
                      <span>{timeMode === "elapsed" ? "本 P 用时" : "本 P 剩余"}</span>
                      <input
                        value={phase.value}
                        placeholder={timeMode === "elapsed" ? "0:35.433" : `${Math.floor(settings.duration / 60)}:00.000`}
                        onChange={(event) => setPhases((current) => current.map((item) => item.id === phase.id ? { ...item, value: event.target.value } : item))}
                      />
                    </label>
                    <div className="raid-calculator-phase-conversion">
                      <small>折算用时</small>
                      <strong>{phase.elapsed === null ? "--:--.---" : formatRaidElapsed(phase.elapsed)}</strong>
                    </div>
                    <button className="raid-calculator-delete" title="删除这一 P" onClick={() => removePhase(phase.id)} disabled={phases.length === 1}><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
              <button className="raid-calculator-add" onClick={addPhase}><Plus size={16} />增加一支队伍</button>
              <p className="raid-calculator-input-help">支持直接输入秒数或 <code>分:秒.毫秒</code>。每 P 时间必须在 0 至 {formatRaidElapsed(settings.duration)} 之间。</p>
            </section>
          ) : (
            <section className="raid-calculator-reverse">
              <div className="raid-calculator-section-heading">
                <div><strong>目标分数</strong><span>输入目标总分，反推所有队伍可消耗的总时间</span></div>
              </div>
              <label>目标分数
                <input inputMode="numeric" value={targetScore} placeholder="例如 39,500,000" onChange={(event) => setTargetScore(event.target.value)} />
              </label>
              <div className="raid-calculator-reverse-result">
                <Clock3 size={20} />
                <div><small>允许总用时</small><strong>{reverseTime === null ? "--:--.---" : formatRaidElapsed(reverseTime)}</strong></div>
              </div>
              {targetScore && reverseTime === null && <p className="raid-calculator-error">该分数不在当前难度与时限的可反推范围内。</p>}
            </section>
          )}
        </div>

        <aside className="raid-calculator-result">
          <div className="raid-calculator-result-head">
            <span>计算结果</span>
            {mode === "time" && <button title="复制结果" onClick={copyResult} disabled={!breakdown}><Copy size={15} />{copied ? "已复制" : "复制"}</button>}
          </div>
          {mode === "time" ? (
            <>
              <div className="raid-calculator-score">
                <small>预计分数</small>
                <strong>{breakdown ? formatScore(breakdown.total) : "---"}</strong>
                <span>{difficultyLabels[settings.difficulty]} · {phases.length}P</span>
              </div>
              <dl className="raid-calculator-summary">
                <div><dt>总战斗用时</dt><dd>{totalElapsed === null ? "--:--.---" : formatRaidElapsed(totalElapsed)}</dd></div>
                <div><dt>难度分</dt><dd>{breakdown ? formatScore(breakdown.difficultyScore) : "---"}</dd></div>
                <div><dt>生命值分</dt><dd>{breakdown ? formatScore(breakdown.hpScore) : "---"}</dd></div>
                <div><dt>时间分</dt><dd>{breakdown ? formatScore(breakdown.timeScore) : "---"}</dd></div>
              </dl>
              <div className="raid-calculator-breakdown">
                <strong>各 P 用时</strong>
                {phaseResults.map((phase, index) => (
                  <div key={phase.id}><span>P{index + 1} · {index === phases.length - 1 ? "收刀" : "撤退"}</span><b>{phase.elapsed === null ? "--:--.---" : formatRaidElapsed(phase.elapsed)}</b></div>
                ))}
              </div>
            </>
          ) : (
            <div className="raid-calculator-score reverse">
              <small>目标分数对应总用时</small>
              <strong>{reverseTime === null ? "---" : formatRaidElapsed(reverseTime)}</strong>
              <span>{difficultyLabels[settings.difficulty]} · {durationLabels[settings.duration]}</span>
            </div>
          )}
          <p className="raid-calculator-note">多 P 时将各队实际战斗用时相加后统一计算时间分；撤退 P 的用时也计入总用时。</p>
        </aside>
      </div>
    </section>
  );
}
