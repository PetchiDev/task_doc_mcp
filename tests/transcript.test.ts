import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractLastTurn,
  extractUserQuery,
} from "../src/transcript.js";

describe("extractUserQuery", () => {
  it("pulls text from user_query tags", () => {
    const raw = "<timestamp>now</timestamp>\n<user_query>Fix pagination</user_query>";
    assert.equal(extractUserQuery(raw), "Fix pagination");
  });
});

describe("extractLastTurn", () => {
  it("returns the latest user prompt and assistant reply", () => {
    const lines = [
      {
        role: "user",
        message: {
          content: [{ type: "text", text: "<user_query>First ask</user_query>" }],
        },
      },
      {
        role: "assistant",
        message: {
          content: [{ type: "text", text: "First answer" }],
        },
      },
      {
        role: "user",
        message: {
          content: [{ type: "text", text: "<user_query>Second ask</user_query>" }],
        },
      },
      {
        role: "assistant",
        message: {
          content: [{ type: "text", text: "Second answer part 1" }],
        },
      },
      {
        role: "assistant",
        message: {
          content: [{ type: "text", text: "Second answer part 2" }],
        },
      },
    ];

    const turn = extractLastTurn(lines);
    assert.deepEqual(turn, {
      prompt: "Second ask",
      response: "Second answer part 1\n\nSecond answer part 2",
      fileChanges: [],
    });
  });
});
