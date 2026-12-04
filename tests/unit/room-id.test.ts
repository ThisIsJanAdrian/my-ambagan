import { describe, expect, it } from "vitest";
import { formatRoomId, inviteLink } from "../../src/lib/room-id";

describe("formatRoomId", () => {
  it("inserts a dash after every five letters", () => {
    expect(formatRoomId("quicksnakebootspower")).toBe("quick-snake-boots-power");
    expect(formatRoomId("quick")).toBe("quick");
    expect(formatRoomId("quicks")).toBe("quick-s");
  });

  it("drops capitals' case, spaces and other characters", () => {
    expect(formatRoomId("Quick Snake_boots1 POWER!")).toBe("quick-snake-boots-power");
  });

  it("stops at four words", () => {
    expect(formatRoomId("quicksnakebootspowerextra")).toBe("quick-snake-boots-power");
  });

  it("extracts the Room ID from a pasted Invite link", () => {
    expect(formatRoomId("https://ambagan.app/join/quick-snake-boots-power")).toBe("quick-snake-boots-power");
    expect(formatRoomId("https://ambagan.app/?join=quick-snake-boots-power")).toBe("quick-snake-boots-power");
    expect(formatRoomId("http://localhost:3000/join/quick-snake-boots-power?x=1")).toBe("quick-snake-boots-power");
  });
});

describe("inviteLink", () => {
  it("is the origin with /join/<room id>", () => {
    expect(inviteLink("https://ambagan.app", "quick-snake-boots-power")).toBe("https://ambagan.app/join/quick-snake-boots-power");
  });
});
