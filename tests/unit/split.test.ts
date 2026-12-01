import { describe, expect, it } from "vitest";
import { splitAmounts } from "../../src/lib/split";

describe("splitAmounts", () => {
  it("splits equally with the remainder on the Payer", () => {
    expect(splitAmounts({ total: 100, ticked: ["ana", "ben", "cat"], payer: "ana", edited: {} })).toEqual({ ana: 34, ben: 33, cat: 33 });
  });

  it("still gives the remainder to the Payer when the Payer is unticked", () => {
    expect(splitAmounts({ total: 101, ticked: ["ben", "cat"], payer: "ana", edited: {} })).toEqual({ ana: 1, ben: 50, cat: 50 });
  });

  it("keeps edited amounts and splits only what is left among the rest", () => {
    expect(splitAmounts({ total: 100, ticked: ["ana", "ben", "cat"], payer: "ana", edited: { ben: 70 } })).toEqual({ ana: 15, ben: 70, cat: 15 });
  });

  it("leaves the difference unassigned when everyone has been edited", () => {
    const amounts = splitAmounts({ total: 100, ticked: ["ben", "cat"], payer: "ana", edited: { ben: 10, cat: 10, ana: 0 } });
    expect(amounts).toEqual({ ana: 0, ben: 10, cat: 10 });
  });

  it("gives nothing to anyone for an invalid total", () => {
    expect(splitAmounts({ total: 0, ticked: ["ana", "ben"], payer: "ana", edited: {} })).toEqual({ ana: 0, ben: 0 });
  });
});
