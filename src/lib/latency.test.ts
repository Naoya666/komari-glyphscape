// The latency strip's colour and depth (latency.ts). Run with `npm test`.
import { blockTier, carryForward, slotCount } from "./latency.ts"

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}

// A steady 105 ms line: one amber, at the line's normal depth, end to end.
for (const v of [100, 103, 105, 108, 111]) eq(blockTier(v, 105), { tone: "warn", depth: 0 }, `平稳 105 ms 线上的 ${v} ms`)
// Its slow stretches stand out in the same colour, deeper.
eq(blockTier(118, 105), { tone: "warn", depth: 1 }, "高出常态 12%、13 ms")
eq(blockTier(135, 105), { tone: "warn", depth: 2 }, "高出常态 28%、30 ms")
// Far enough above the usual, a colour up.
eq(blockTier(160, 105), { tone: "hot", depth: 2 }, "高出常态 52%、55 ms")
eq(blockTier(70, 35), { tone: "warn", depth: 2 }, "快线上翻倍的尖峰")
// A fast line's normal is green and faint; a feelable bump is deeper green.
eq(blockTier(40, 40), { tone: "ok", depth: 0 }, "快线常态")
eq(blockTier(46, 40), { tone: "ok", depth: 1 }, "快线小幅变慢")
eq(blockTier(52, 40), { tone: "ok", depth: 2 }, "快线明显变慢")
// Twice the usual on a 1 ms line is still nothing.
eq(blockTier(2, 1), { tone: "ok", depth: 0 }, "1 ms 线上的 2 ms")
// Outright slow, a timeout, no data.
eq(blockTier(260, 255), { tone: "hot", depth: 0 }, "常态就在 250 ms 以上")
eq(blockTier(null, 105), { tone: "timeout", depth: 2 }, "超时")
eq(blockTier(undefined, 105), { tone: "none", depth: 0 }, "无数据")
eq(blockTier(120, null), { tone: "warn", depth: 0 }, "没有常态可比")

// Empty slots carry the last measurement forward. A 300 s probe in 120 s slots
// yields a measured slot every ~2.5 slots: no grey holes after the first sample.
eq(carryForward([40, undefined, undefined, 55, undefined]), {
  slots: [40, 40, 40, 55, 55],
  filled: [false, true, true, false, true],
}, "大间隔：空格延续上一次读数")
// Timeouts (null) are a value too, and hold just like a number.
eq(carryForward([null, undefined, 30]), {
  slots: [null, null, 30],
  filled: [false, true, false],
}, "超时延续")
// Slots before the first sample have nothing to hold: stay empty, not filled.
eq(carryForward([undefined, undefined, 25]), {
  slots: [undefined, undefined, 25],
  filled: [false, false, false],
}, "首个采样前的空格保持空")
// All empty stays empty.
eq(carryForward([undefined, undefined]), { slots: [undefined, undefined], filled: [false, false] }, "全空")

// Adaptive block count: one block per probe interval, capped at 30.
eq(slotCount(300, 1), 12, "300 s 间隔 / 1 小时 = 12 格")
eq(slotCount(300, 6), 30, "300 s 间隔 / 6 小时 封顶 30 格")
eq(slotCount(300, 24), 30, "300 s 间隔 / 24 小时 封顶 30 格")
eq(slotCount(60, 6), 30, "60 s 间隔 / 6 小时 封顶 30 格")
eq(slotCount(60, 24), 30, "60 s 间隔 / 24 小时 封顶 30 格")
eq(slotCount(60, 1), 30, "60 s 间隔 / 1 小时 封顶 30 格")
eq(slotCount(600, 1), 8, "600 s 间隔 / 1 小时 达到下限 8 格")
eq(slotCount(undefined, 1), 30, "未知间隔回退到 30 格")
eq(slotCount(0, 1), 30, "间隔为 0 回退到 30 格")
eq(slotCount(300, 0), 30, "窗口为 0 回退到 30 格")

if (failed) {
  console.error(`
${failed} 项不通过`)
  throw new Error("latency 校验未通过")
}
console.log("latency 校验通过")
