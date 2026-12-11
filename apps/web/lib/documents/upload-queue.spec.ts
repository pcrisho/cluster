import { isBusy, runUploads } from "./upload-queue"

const hooks = () => {
  const log: string[] = []
  return {
    log,
    onStart: (n: number) => log.push(`start ${n}`),
    onDone: (n: number) => log.push(`done ${n}`),
    onFail: (n: number, e: unknown) =>
      log.push(`fail ${n} ${(e as { code?: string }).code}`),
  }
}

describe("runUploads", () => {
  it("never runs more than `concurrency` at once and finishes every item", async () => {
    let running = 0
    let peak = 0
    const h = hooks()
    await runUploads(
      [1, 2, 3, 4, 5, 6, 7],
      async () => {
        running++
        peak = Math.max(peak, running)
        await new Promise((r) => setTimeout(r, 1))
        running--
      },
      h,
      { concurrency: 3 }
    )
    expect(peak).toBe(3)
    expect(h.log.filter((l) => l.startsWith("done"))).toHaveLength(7)
  })

  it("a failed item does not stop the others", async () => {
    const h = hooks()
    await runUploads(
      [1, 2, 3],
      async (n) => {
        if (n === 2) throw { code: "FILE_TOO_LARGE", status: 413 }
      },
      h
    )
    expect(h.log).toContain("fail 2 FILE_TOO_LARGE")
    expect(h.log).toContain("done 1")
    expect(h.log).toContain("done 3")
  })

  it("retries a busy answer after waiting, then gives up", async () => {
    const waits: number[] = []
    const wait = async (ms: number) => void waits.push(ms)
    let calls = 0
    const h = hooks()
    await runUploads(
      [1],
      async () => {
        calls++
        if (calls < 3) throw { code: "UPLOAD_BUSY", status: 503 }
      },
      h,
      { retryDelays: [10, 20, 30], wait }
    )
    expect(waits).toEqual([10, 20])
    expect(h.log).toEqual(["start 1", "done 1"])

    const always = hooks()
    await runUploads(
      [1],
      async () => {
        throw { code: "RATE_LIMITED", status: 429 }
      },
      always,
      { retryDelays: [1], wait }
    )
    expect(always.log).toEqual(["start 1", "fail 1 RATE_LIMITED"])
  })

  it("does nothing for no items", async () => {
    const h = hooks()
    await runUploads([], async () => {}, h)
    expect(h.log).toEqual([])
  })
})

describe("isBusy", () => {
  it("is true for a full gate or a rate limit only", () => {
    expect(isBusy({ code: "UPLOAD_BUSY", status: 503 })).toBe(true)
    expect(isBusy({ code: "X", status: 429 })).toBe(true)
    expect(isBusy({ code: "UPLOAD_NO_SPACE", status: 507 })).toBe(false)
    expect(isBusy(null)).toBe(false)
  })
})
