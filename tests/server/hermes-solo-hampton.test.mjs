// BUS-28 phase 2: the Hampton Hermes's custodian forwards only its own door's five routes.
import test from "node:test";
import assert from "node:assert/strict";
import { allowed } from "../../hermes/solo-hampton.mjs";

const O = "https://app.example";
test("only next, check, category, photos and pause of the Hampton door, by their own method", () => {
  for (const [method, path] of [["GET", "/api/hermes/hampton/next"], ["POST", "/api/hermes/hampton/listings/HE-R001/check"],
    ["POST", "/api/hermes/hampton/listings/HE-S1234/category"], ["POST", "/api/hermes/hampton/listings/HE-R001/photos"], ["POST", "/api/hermes/hampton/pause"]])
    assert.equal(allowed(O + path, { method }, O), true, `${method} ${path}`);
  for (const [method, path] of [["POST", "/api/hermes/hampton/next"], ["GET", "/api/hermes/hampton/pause"], ["GET", "/api/hermes/news"],
    ["GET", "/api/hermes/status"], ["POST", "/api/hermes/pause"], ["POST", "/api/hermes/imports/next"], ["POST", "/api/hermes/jobs/1/draft"],
    ["POST", "/api/hermes/market/claim"], ["POST", "/api/hermes/hampton/listings/HE-R001/check/x"], ["POST", "/api/hermes/hampton/listings/1/check"],
    ["POST", "/api/hermes/hampton/listings/HE-R001/check?x=1"], ["DELETE", "/api/hermes/hampton/pause"], ["POST", "/api/hermes/hampton/listings/he-r001/check"]])
    assert.equal(allowed(O + path, { method }, O), false, `${method} ${path}`);
  assert.equal(allowed("https://evil.example/api/hermes/hampton/next", {}, O), false);
  assert.equal(allowed(O + "/api/hermes/hampton/next", {}, undefined), false);
});
