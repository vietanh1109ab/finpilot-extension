"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const testsDirectory = path.join(root, "tests");
const tests = fs.readdirSync(testsDirectory)
  .filter((name) => name.endsWith("regression.js"))
  .sort();
const failures = [];

for (const name of tests) {
  const result = spawnSync(process.execPath, [path.join(testsDirectory, name)], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status !== 0) {
    failures.push({ name, output: result.stderr || result.stdout });
    continue;
  }
  console.log(`[regression] ${name}: pass`);
}

if (failures.length) {
  for (const failure of failures) {
    console.error(`[regression] ${failure.name}: fail\n${failure.output}`);
  }
  process.exit(1);
}

console.log(`Regression suite passed: ${tests.length} tests`);
