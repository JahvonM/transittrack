import { describe, expect, it } from "vitest";
import { XCD_PER_USD, buckets, ecd, inRange, jobMoney, perBucket, rangeOf, topBy } from "@/lib/masterReport";

// Wednesday 2 December 2026, 3 pm.
const now = new Date(2026, 11, 2, 15, 0);
const day = (d, h = 10) => new Date(2026, 11, d, h).toISOString();

describe("master report periods", () => {
  it("starts each period on its first day and cuts it into days, weeks or months", () => {
    const week = rangeOf("7d", now);
    expect(week.start).toEqual(new Date(2026, 10, 26));
    expect(buckets(week)).toHaveLength(7);
    expect(buckets(rangeOf("30d", now))).toHaveLength(30);
    // 90 days: whole weeks from a Monday, the last one this week.
    const quarter = rangeOf("90d", now);
    expect(quarter.start.getDay()).toBe(1);
    expect(buckets(quarter)).toHaveLength(13);
    expect(buckets(quarter).at(-1).start).toBe(new Date(2026, 10, 30).getTime());
    // 12 months: from the first of the month a year back, to this month.
    const year = rangeOf("12m", now);
    expect(year.start).toEqual(new Date(2026, 0, 1));
    expect(buckets(year)).toHaveLength(12);
    expect(rangeOf("nonsense", now).id).toBe("30d");
  });

  it("counts things into their day, and leaves out what's outside the period", () => {
    const week = rangeOf("7d", now);
    const rows = [{ at: day(1) }, { at: day(1, 18) }, { at: day(2, 9) }, { at: day(20) }, { at: "" }];
    const bars = perBucket(rows, (r) => r.at, buckets(week));
    expect(bars.map((b) => b.value)).toEqual([0, 0, 0, 0, 0, 2, 1]);
    expect(inRange(day(1), week)).toBe(true);
    expect(inRange(day(20), week)).toBe(false);
    expect(inRange("nope", week)).toBe(false);
  });
});

describe("master report sums", () => {
  it("puts the biggest first and folds the rest into Others", () => {
    const rows = ["A", "A", "A", "B", "B", "", "C", "D"].map((name) => ({ name }));
    expect(topBy(rows, (r) => r.name, () => 1, 3)).toEqual([{ name: "A", value: 3 }, { name: "B", value: 2 }, { name: "Others", value: 3 }]);
    expect(topBy(rows, (r) => r.name)).toContainEqual({ name: "Not given", value: 1 });
  });

  it("counts US$ jobs at the fixed EC$2.70 and skips jobs with no price", () => {
    expect(XCD_PER_USD).toBe(2.7);
    expect(jobMoney({ price: 100, currency: "USD" })).toBe(270);
    expect(jobMoney({ price: 100, currency: "XCD" })).toBe(100);
    expect(jobMoney({ price: "50" })).toBe(50);
    expect(jobMoney({ price: null })).toBe(0);
    expect(jobMoney({ price: "" })).toBe(0);
    expect(jobMoney({})).toBe(0);
    expect(ecd(1234.4)).toBe("EC$1,234");
  });
});
