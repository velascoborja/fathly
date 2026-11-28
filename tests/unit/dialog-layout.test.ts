import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

describe("dialog layout", () => {
  it("keeps grid rows at content height so the header never overlaps the form when scrolling", () => {
    const source = readFileSync("src/components/ui/dialog.tsx", "utf8")
    const scrollArea = source.match(/data-slot="dialog-scroll-area"[\s\S]*?"(grid [^"]*)"/)?.[1]

    expect(scrollArea).toContain("overflow-y-auto")
    expect(scrollArea).toContain("auto-rows-max")
  })
})
