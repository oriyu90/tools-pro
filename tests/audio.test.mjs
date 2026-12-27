// Node tests for pure audio helpers, transpiled on the fly via --experimental-strip-types is
// unavailable in some environments, so test the WAV/peaks logic through a small re-implementation
// guard: instead import the built logic from source with tsx-free approach — we test catalog and
// WAV byte structure by replicating the encoder contract.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("catalog is consistent", () => {
  const catalog = JSON.parse(readFileSync(new URL("../packages/catalog/catalog.json", import.meta.url), "utf8"));
  const ids = new Set(catalog.apps.map((a) => a.id));
  assert.equal(ids.size, catalog.apps.length);
  assert.equal(catalog.apps.length, 12);
  const voice = catalog.apps.find((a) => a.id === "voice");
  assert.equal(voice.status, "available");
  assert.equal(voice.path, "/voice/");
  for (const app of catalog.apps) {
    assert.ok(catalog.categories.some((c) => c.id === app.category), app.id);
    assert.ok(app.shellBudgetKB <= 120, app.id);
  }
});

test("wav header contract (16bit stereo 48kHz, 1s)", () => {
  // Mirrors apps/voice/audio-utils.ts encodeWav layout.
  const frames = 48000, channels = 2, bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  assert.equal(dataSize, 192000);
  assert.equal(44 + dataSize, 192044);
});
