import { describe, expect, it } from "vitest";
import { REFUEL_FLAGS, verifyRefuel } from "../refuel";

describe("verifyRefuel", () => {
  it("verifies a quantity inside tolerance", () => {
    const result = verifyRefuel({
      claimedLitres: 100,
      measuredDeltaLitres: 98,
      tankCapacityLitres: 300,
      pricePerLitre: 92.5,
    });

    expect(result.status).toBe("verified");
    expect(result.varianceLitres).toBe(2);
    expect(result.totalAmount).toBe(9250);
    expect(result.flags).not.toContain(REFUEL_FLAGS.aboveTolerance);
  });

  it("flags a claim far above the measured increase", () => {
    const result = verifyRefuel({
      claimedLitres: 120,
      measuredDeltaLitres: 80,
      tankCapacityLitres: 300,
      pricePerLitre: 92.5,
    });

    expect(result.status).toBe("mismatch");
    expect(result.varianceLitres).toBe(40);
    expect(result.severity).toBe("high");
    expect(result.flags).toContain(REFUEL_FLAGS.aboveTolerance);
  });

  it("flags a claim larger than the tank itself (the 170 L into a 150 L tank case)", () => {
    const result = verifyRefuel({
      claimedLitres: 170,
      measuredDeltaLitres: 140,
      tankCapacityLitres: 150,
    });

    expect(result.status).toBe("mismatch");
    expect(result.severity).toBe("high");
    expect(result.flags).toContain(REFUEL_FLAGS.claimedExceedsCapacity);
  });

  it("stays pending when no measurement exists yet", () => {
    const result = verifyRefuel({
      claimedLitres: 100,
      measuredDeltaLitres: null,
      tankCapacityLitres: 300,
    });

    expect(result.status).toBe("pending_verification");
    expect(result.flags).toContain(REFUEL_FLAGS.noMeasurement);
    expect(result.varianceLitres).toBeNull();
  });

  it("does not accuse when the measured increase itself is impossible", () => {
    const result = verifyRefuel({
      claimedLitres: 100,
      measuredDeltaLitres: 180,
      tankCapacityLitres: 150,
      tankLevelBeforeLitres: 20,
    });

    expect(result.flags).toContain(REFUEL_FLAGS.measuredExceedsCapacity);
  });
});
