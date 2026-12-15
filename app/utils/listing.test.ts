import { afterEach, expect, it, vi } from "vitest";
import { checkListingError } from "./listing";

afterEach(() => vi.unstubAllGlobals());

it("preserves listing failure status and treats missing status as a fatal server error", () => {
  vi.stubGlobal("createError", (options: object) => Object.assign(new Error(), options));
  expect(() => checkListingError(undefined)).not.toThrow();
  for (const [error, statusCode, statusMessage] of [
    [{ statusCode: 503, statusMessage: "Unavailable" }, 503, "Unavailable"],
    [{}, 500, "Failed to load"],
  ] as const) {
    expect(() => checkListingError(error)).toThrow(
      expect.objectContaining({
        statusCode,
        statusMessage,
        fatal: true,
      }),
    );
  }
});
