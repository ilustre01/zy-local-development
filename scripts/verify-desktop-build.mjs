import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`Desktop preflight failed: ${message}`);
  process.exitCode = 1;
}

function requireFile(relativePath) {
  const absolutePath = join(projectRoot, relativePath);
  if (!existsSync(absolutePath)) fail(`Missing required file: ${relativePath}`);
}

function requireDirectoryWithFiles(relativePath) {
  const absolutePath = join(projectRoot, relativePath);
  if (!existsSync(absolutePath) || !readdirSync(absolutePath).length) {
    fail(`Missing or empty required directory: ${relativePath}`);
  }
}

const packageJson = JSON.parse(
  readFileSync(join(projectRoot, "package.json"), "utf8"),
);
const nextConfig = readFileSync(join(projectRoot, "next.config.mjs"), "utf8");

if (packageJson.main !== "desktop/main.cjs") {
  fail('package.json "main" must point to desktop/main.cjs.');
}

if (!nextConfig.includes("output: 'standalone'")) {
  fail("next.config.mjs must enable standalone output.");
}

if (nextConfig.includes("ignoreBuildErrors")) {
  fail("TypeScript build errors must not be ignored.");
}

const nodeMajor = Number(process.versions.node.split(".")[0]);
const nodeMinor = Number(process.versions.node.split(".")[1]);
if (nodeMajor < 20 || (nodeMajor === 20 && nodeMinor < 9)) {
  fail("Node.js 20.9 or newer is required to build the Next.js project.");
}

[
  "desktop/main.cjs",
  "desktop/preload.cjs",
  ".next/standalone/server.js",
  ".next/standalone/package.json",
].forEach(requireFile);

requireDirectoryWithFiles(".next/static");
requireDirectoryWithFiles("public");

if (process.exitCode === 1) {
  process.exit(1);
}

console.log("Desktop preflight passed: standalone server, static assets, Electron entry points and project configuration are present.");
