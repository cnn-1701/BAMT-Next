# SchaleDB 技能时序字段说明

本文记录 BAMT-Next 时间轴读取 SchaleDB 技能数据时采用的语义，避免把 EX、NS、动作帧、生效帧和持续时间混为一谈。

## 四种时间必须分开

1. **触发时刻 / 触发周期**：决定 NS 何时开始执行。例如“每 25 秒”“战斗开始时”“每 12 次普通攻击”。它来自 NS 描述的触发语句，不来自 `Duration`。
2. **动作时长**：技能角色动作从开始到结束的时间。SchaleDB 技能顶层 `Duration` 是 30 fps 帧数，BAMT 保存为 `actionFrames` 和 `actionSeconds`。它不是增益或减益的覆盖时长。
3. **效果生效帧**：技能动作开始后，具体效果在哪一帧落地。它来自 `Effects[].ApplyFrame`，BAMT 保存为 `firstApplicationFrame` / `firstApplicationSeconds`。没有该字段时保持 `null`，不猜测。
4. **效果持续时间**：增益、减益、持续伤害、持续回复等实际覆盖多久。它来自 `Effects[].Duration`，单位为毫秒，BAMT 保存为 `effectDurationSeconds`。瞬时伤害通常没有持续时间，应显示为瞬时事件或最小时间片。

`Effects[].Period` 表示持续效果每次结算的间隔，不是 NS 的触发周期。例如持续回复 20 秒、每 4 秒回复一次，应记录为效果持续 `20s`、效果跳数周期 `4s`。

## EX 与 NS 的职责

- **EX**：由玩家出牌触发。时间轴素材的头部位于玩家释放时刻；技能动作、生效延迟和效果覆盖分别显示。EX 没有 NS 的固定周期概念。
- **NS**：由战斗逻辑触发。只有明确的固定时间或开场触发可以自动铺轨；依赖血量、弹药、普攻、击杀、叠层或其他技能的 NS 必须等待对应事件，不能伪造固定秒数。
- **PS / SS**：通常为常驻或条件被动。其回费影响由编成面板单独配置，不能套用 NS 周期。

## NS 触发类型

### 可自动计算

| 类型 | 示例 | 时间轴行为 |
| --- | --- | --- |
| `fixedInterval` | 每 25 秒、每 30 秒 | 从首次周期开始重复铺轨 |
| `battleStart` | 战斗开始时 | 只在 0 秒触发一次 |
| `battleStartAndInterval` | 战斗开始时，并且每 30 秒 | 0 秒触发，之后按周期重复 |

### 事件驱动

| 类型 | 触发依据 |
| --- | --- |
| `normalAttackCount` | 普通攻击累计次数 |
| `onNormalAttack` | 某次普通攻击发生 |
| `hpThreshold` / `allyHpThreshold` | 自身或友方 HP 阈值 |
| `ammoEmpty` / `ammoThreshold` | 弹药耗尽或数量阈值 |
| `selfExUse` / `selfExUseCount` | 自身使用 EX 或累计次数 |
| `allyExUseCount` | 友方累计使用 EX |
| `onKill` / `killCount` | 击杀或累计击杀 |
| `criticalHitCount` | 累计暴击次数 |
| `stackThreshold` | 状态、标记或叠层达到阈值 |
| `fieldPresenceDuration` | 登场或在场达到指定时长 |
| `stateEnded` | 状态、装置或特殊模式结束 |
| `customEvent` | 无法可靠归入以上类型的特殊条件 |

事件驱动 NS 默认不自动生成覆盖窗口。后续时间轴事件系统记录到相应条件后，才能计算真正的触发时刻。描述里出现“冷却时间”时，冷却只限制再次触发，不等于自动触发周期。

## 数据示例

- 真纪 EX：动作约 `3.667s`，但增益持续 `30s`。轨道覆盖应使用 `30s`。
- 真纪 NS：动作约 `1.9s`，约第 `1.067s` 生效，减益持续 `15s`，每 `25s` 触发。
- 星野 NS：HP 达到阈值后触发；动作约 `2.833s`，持续回复 `20s`，每 `4s` 结算一次。它不能按 20 秒自动重复。
- 水着白子 NS：战斗开始时触发一次，效果持续 `60s`。
- 瞬时伤害 NS：可能没有 `Effects[].Duration`，持续时间应为 `null`，而不是把动作时长当成伤害持续。

## 当前数据约束

- 学生范围按 `IsReleased[0]` 读取日服已实装角色。
- BAMT v2 数据保留 `animationSeconds` 兼容旧配置，但该字段只是 `actionSeconds` 的别名。
- 数据源格式可能变化，同步后必须运行类型检查，并抽查触发分类与时序字段。
- SchaleDB 数据用于辅助排轴，特殊机制仍允许用户手动修正。
