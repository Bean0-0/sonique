import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Marketplace points to the shipped extension, documentation and preview", () => {
  const listing = JSON.parse(readFileSync("manifest.json", "utf8"));
  assert.equal(listing.name, "Sonique");
  assert.ok(listing.description.trim());
  assert.equal(listing.main, "sonique.js");
  assert.ok(readFileSync(listing.main, "utf8").includes("sonique-extension"));
  assert.match(readFileSync(listing.readme, "utf8"), /^# Sonique/);
  assert.equal(
    readFileSync(listing.preview).subarray(0, 8).toString("hex"),
    "89504e470d0a1a0a",
  );
});
