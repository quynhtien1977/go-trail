import assert from "node:assert/strict";
import { test } from "node:test";
import { readTripWrite, storeTripCover } from "../src/server/trip-cover.ts";
import { tripCoverMaxBytes } from "../src/schemas/trip-cover.ts";

test("trip writes keep JSON support and decode a single bounded multipart payload", async () => {
  const url = "https://gotrail.example";
  const trip = { name: "Bà Đen" };
  const body = new FormData();
  const file = new File([new Uint8Array([255, 216, 255, 224])], "cover.jpg", { type: "image/jpeg" });
  body.set("trip", JSON.stringify(trip));
  body.set("cover", file);
  const request = () => new Request(url, { method: "POST", body });
  const [result, cover] = await readTripWrite(request());
  assert.deepEqual(result, trip);
  assert.equal(cover.name, "cover.jpg");
  assert.deepEqual(await cover.bytes(), await file.bytes());
  body.append("cover", file);
  await assert.rejects(readTripWrite(request()), { status: 422 });
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(4 * 1024 * 1024 + 1));
    controller.close();
  } });
  await assert.rejects(readTripWrite(new Request(url, { method: "POST", duplex: "half", body: stream,
    headers: { "Content-Type": "multipart/form-data; boundary=fixture" } })), { status: 413 });
  assert.deepEqual(await readTripWrite(new Request(url, { method: "POST", body: JSON.stringify(trip),
    headers: { "Content-Type": "application/json" } })), [trip]);
});

test("invalid image content and size are rejected before storage", async () => {
  await assert.rejects(storeTripCover(new File(["Not an image"], "cover.jpg", { type: "image/jpeg" })), { code: "TRIP_COVER_INVALID" });
  await assert.rejects(storeTripCover(new File([new Uint8Array(tripCoverMaxBytes + 1)], "big.jpg", { type: "image/jpeg" })),
    { code: "TRIP_COVER_TOO_LARGE" });
});
