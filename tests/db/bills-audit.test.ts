import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./harness";

let db: Db;
beforeEach(async () => {
  db = await Db.open();
});
afterEach(async () => {
  await db.close();
});

describe("Audit log entries about a Bill", () => {
  it("say which Bill they are about", async () => {
    const ana = await db.createAccountNamed("ana");
    const ben = await db.createAccountNamed("ben");
    const roomId = await ana.createRoom();
    await ben.joinRoom(roomId);
    await ana.postBill(roomId, { title: "Dinner", amount: 300 });
    await ben.postBill(roomId, { title: "Lunch", amount: 100 });
    const log = await ana.auditLog(roomId);
    const bills = log.filter((e) => e.event_type.startsWith("bill_")).map((e) => [e.event_type, e.bill_title]);
    expect(bills).toEqual([
      ["bill_posted", "Lunch"],
      ["bill_approved", "Dinner"],
      ["bill_posted", "Dinner"],
    ]);
    expect(log.find((e) => e.event_type === "room_created")?.bill_title).toBeNull();
  });
});
