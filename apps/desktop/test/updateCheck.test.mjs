import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const updateCheck = readFileSync(new URL("../src/updateCheck.ts", import.meta.url), "utf8");
const contextSource = readFileSync(new URL("../src/context/AppContext.tsx", import.meta.url), "utf8");
const settingsView = readFileSync(new URL("../src/components/SettingsView.tsx", import.meta.url), "utf8");
const tauriConf = readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8");
const releaseWorkflow = readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8");

test("update check compares semver correctly", async () => {
  const { isNewerVersion } = await import("../src/updateCheck.ts");
  assert.equal(isNewerVersion("v0.1.2", "0.1.1"), true);
  assert.equal(isNewerVersion("v0.2.0", "0.1.1"), true);
  assert.equal(isNewerVersion("v1.0.0", "0.9.9"), true);
  assert.equal(isNewerVersion("v0.1.1", "0.1.1"), false);
  assert.equal(isNewerVersion("v0.1.0", "0.1.1"), false);
  // 十位补丁号：0.1.10 > 0.1.9（不是字符串比较）
  assert.equal(isNewerVersion("v0.1.10", "0.1.9"), true);
});

test("update check flows end to end", () => {
  // GitHub API 只读 + CSP 显式放行（不放行就白写）
  assert.match(updateCheck, /api\.github\.com\/repos\/Hisakazu333\/NekoLattice\/releases\/latest/);
  assert.match(tauriConf, /connect-src[^"]*https:\/\/api\.github\.com/);
  // 提示不自动下载（自动更新需要签名，后续接 updater）
  assert.match(contextSource, /checkForUpdate/);
  assert.match(contextSource, /updateInfo/);
  // 设置页有版本行与前往下载
  assert.match(settingsView, /updateInfo/);
  assert.match(settingsView, /前往下载/);
});

test("release workflow builds intel mac too", () => {
  assert.match(releaseWorkflow, /macos-intel:/);
  assert.match(releaseWorkflow, /--target x86_64-apple-darwin/);
  assert.match(releaseWorkflow, /needs: \[macos, macos-intel, windows\]/);
});

test("an installed version bump does not trigger its own update notification", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "nekodrop-update-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "src-tauri"));
  writeFileSync(join(root, "src-tauri", "tauri.conf.json"), JSON.stringify({ version: "0.1.2" }));
  const modulePath = join(root, "src", "updateCheck.mts");
  writeFileSync(modulePath, updateCheck);
  const { CURRENT_VERSION, checkForUpdate } = await import(pathToFileURL(modulePath).href);

  let tag = "v0.1.2";
  t.mock.method(globalThis, "fetch", async () => Response.json({ tag_name: tag }));
  assert.equal(await checkForUpdate(), null, "the installed release is not an update");
  assert.equal(CURRENT_VERSION, "0.1.2");
  tag = "v0.1.3";
  assert.equal((await checkForUpdate())?.tagName, tag);
});

test("the version row shows the installed version without claiming an unchecked update status", () => {
  assert.match(settingsView, /t\("\{version\} · 当前版本", \{ version: CURRENT_VERSION \}\)/);
  assert.doesNotMatch(settingsView, /已是最新/);
});
