import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JarStatusPanel } from "./JarStatusPanel";

test("jar status card renders sampled state and actions without submitting a reset", () => {
  const roleId = "00000000-0000-4000-8000-000000000001";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const now = Date.now();
  client.setQueryData(["jar", roleId], { roleId, helperStopTime: Math.floor(now / 1000) + 3661,
    sampledAt: new Date(now).toISOString(), checkedAt: new Date(now).toISOString(),
    activeRunId: null, cooldownUntil: null, operation: null });
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(JarStatusPanel, { roleId })));
  const heading = html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1]?.replace(/<[^>]*>/g, "");
  assert.equal(heading, "罐子发条");
  const labels = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(m => m[1]!.replace(/<[^>]*>/g, ""));
  assert.deepEqual(labels, ["刷新计时", "主动续时"]);
  assert.equal(client.getMutationCache().getAll().length, 0);
  client.clear();
});

test("desktop role detail directly mounts the same jar state panel before quick actions", () => {
  const source = readFileSync(new URL("../../tokens/components/RoleDetailPanel.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ JarStatusPanel \} from "@\/features\/game\/jar\/JarStatusPanel"/);
  const mounted = source.indexOf("<JarStatusPanel roleId={role.id}");
  const actions = source.indexOf("{/* Monster 3-Column Quick Actions Grid */}");
  assert.ok(mounted >= 0 && mounted < actions);
});

test("jar reset button submits directly without a browser confirmation gate", () => {
  const source = readFileSync(new URL("./JarStatusPanel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /window\.confirm\s*\(/);
  assert.match(source, /onClick=\{\(\) => \{\s*setNotice\(null\);\s*reset\.mutate\(\);\s*\}\}/);
});

test("only the active layout starts a combined resource and jar refresh; the standalone jar dialog opts in", () => {
  const page = readFileSync(new URL("../../tokens/pages/TokensPage.tsx", import.meta.url), "utf8");
  const modal = readFileSync(new URL("../../tokens/components/quick-actions/RoleQuickActionModal.tsx", import.meta.url), "utf8");
  const resources = readFileSync(new URL("../api.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("./JarStatusPanel.tsx", import.meta.url), "utf8");
  assert.match(page, /autoRefresh=\{desktopLayout\}/);
  assert.match(page, /autoRefresh=\{!desktopLayout && selectedDetailRole\?\.id === role\.id\}/);
  assert.match(modal, /<JarStatusPanel[^>]+autoRefresh/);
  assert.match(resources, /invalidateQueries\(\{ queryKey: queryKeys\.gameJar\(roleId\), exact: true \}\)/);
  assert.match(panel, /enabled: autoRefresh && query\.isSuccess && !syncingResources/);
});
