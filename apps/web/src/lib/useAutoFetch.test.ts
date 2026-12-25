import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { scheduleAutoFetch, useAutoFetch } from "./useAutoFetch";

test("useAutoFetch is a no-op during SSR render", () => {
  let calls = 0;
  function Sample({ fetchKey }: { fetchKey: string | null }) {
    useAutoFetch(fetchKey, () => {
      calls += 1;
    });
    return React.createElement("span", null, fetchKey ?? "idle");
  }

  const html = renderToStaticMarkup(
    React.createElement(Sample, { fetchKey: "role-1" })
  );
  assert.equal(html, "<span>role-1</span>");
  assert.equal(calls, 0);
});

test("scheduleAutoFetch cancels StrictMode double-mount and runs once for active key", async () => {
  let calls = 0;
  const cancelFirst = scheduleAutoFetch("role-1", () => {
    calls += 1;
  });
  cancelFirst();

  const cancelNull = scheduleAutoFetch(null, () => {
    calls += 10;
  });
  cancelNull();

  scheduleAutoFetch("role-1", () => {
    calls += 1;
  });

  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(calls, 1);
});
