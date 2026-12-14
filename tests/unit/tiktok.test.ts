import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTikTokHandle, tiktokUrl } from "../../lib/tiktok";

test("a username, an @username or a pasted link all become the bare username", () => {
  assert.equal(normalizeTikTokHandle("moratchi.tcg"), "moratchi.tcg");
  assert.equal(normalizeTikTokHandle("  @Morachi_TCG "), "Morachi_TCG");
  assert.equal(normalizeTikTokHandle("https://www.tiktok.com/@morachitcg?lang=en"), "morachitcg");
  assert.equal(normalizeTikTokHandle("tiktok.com/@morachitcg/video/123"), "morachitcg");
});
test("empty stays empty; spaces, symbols and over-long names are refused", () => {
  assert.equal(normalizeTikTokHandle("   "), "");
  assert.equal(normalizeTikTokHandle("two words"), null);
  assert.equal(normalizeTikTokHandle("bad!name"), null);
  assert.equal(normalizeTikTokHandle("a"), null);
  assert.equal(normalizeTikTokHandle("x".repeat(25)), null);
});
test("the link points at the page", () => assert.equal(tiktokUrl("morachitcg"), "https://www.tiktok.com/@morachitcg"));
