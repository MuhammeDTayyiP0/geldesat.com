import assert from "node:assert/strict";
import test from "node:test";
import { collectPages } from "./export-pages";
test("exports every page in order and refuses duplicates", async () => {
  const read = (values: string[]) =>
    collectPages(
      async (page) => ({ total: values.length, rows: [values[page - 1]] }),
      (v) => v,
      () => {},
      () => false,
    );
  assert.deepEqual(await read(["b", "a"]), ["b", "a"]);
  await assert.rejects(read(["a", "a"]), /Liste değişti/);
});
test("cancelling stops further export calls", async () => {
  let cancelled = false;
  assert.equal(
    await collectPages(
      async () => ({ total: 3, rows: ["1"] }),
      (v) => v,
      () => {
        cancelled = true;
      },
      () => cancelled,
    ),
    null,
  );
});
