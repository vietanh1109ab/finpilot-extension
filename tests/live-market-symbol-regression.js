const fs = require("fs");
const path = require("path");
const vm = require("vm");

const CONTENT_PATH = path.resolve(__dirname, "..", "content.js");
const FUNCTION_NAME = "selectLiveMarketSource";

function findMatchingDelimiter(source, openIndex, openCharacter, closeCharacter) {
  let depth = 0;
  let state = "code";
  let escaped = false;

  for (let index = openIndex; index < source.length; index += 1) {
    const character = source[index];
    const nextCharacter = source[index + 1];

    if (state === "line-comment") {
      if (character === "\n" || character === "\r") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (character === "*" && nextCharacter === "/") {
        state = "code";
        index += 1;
      }
      continue;
    }
    if (state !== "code") {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === state) {
        state = "code";
      }
      continue;
    }

    if (character === "/" && nextCharacter === "/") {
      state = "line-comment";
      index += 1;
      continue;
    }
    if (character === "/" && nextCharacter === "*") {
      state = "block-comment";
      index += 1;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") {
      state = character;
      continue;
    }
    if (character === openCharacter) depth += 1;
    if (character === closeCharacter) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  throw new Error(`Unclosed ${openCharacter}${closeCharacter} while extracting ${FUNCTION_NAME}.`);
}

function skipTrivia(source, startIndex) {
  let index = startIndex;
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index += 1;
      continue;
    }
    if (source[index] === "/" && source[index + 1] === "/") {
      index = source.indexOf("\n", index + 2);
      if (index === -1) return source.length;
      continue;
    }
    if (source[index] === "/" && source[index + 1] === "*") {
      const commentEnd = source.indexOf("*/", index + 2);
      if (commentEnd === -1) throw new Error(`Unclosed comment before ${FUNCTION_NAME} body.`);
      index = commentEnd + 2;
      continue;
    }
    return index;
  }
  return index;
}

function extractFunction(source) {
  const declarationPattern = new RegExp(`\\bfunction\\s+${FUNCTION_NAME}\\s*\\(`, "g");
  const declarations = [...source.matchAll(declarationPattern)];
  if (declarations.length !== 1) {
    throw new Error(
      `Expected exactly one ${FUNCTION_NAME} declaration in content.js; found ${declarations.length}.`
    );
  }

  const functionStart = declarations[0].index;
  const parametersStart = source.indexOf("(", functionStart);
  const parametersEnd = findMatchingDelimiter(source, parametersStart, "(", ")");
  const bodyStart = skipTrivia(source, parametersEnd + 1);
  if (source[bodyStart] !== "{") {
    throw new Error(`Could not locate the body of ${FUNCTION_NAME}.`);
  }
  const bodyEnd = findMatchingDelimiter(source, bodyStart, "{", "}");
  return source.slice(functionStart, bodyEnd + 1);
}

function loadIsolatedHelper() {
  const contentSource = fs.readFileSync(CONTENT_PATH, "utf8");
  const functionSource = extractFunction(contentSource);
  const helper = vm.runInNewContext(`"use strict"; (${functionSource})`, Object.create(null), {
    filename: `${CONTENT_PATH}#${FUNCTION_NAME}`,
    timeout: 1000
  });
  if (typeof helper !== "function") {
    throw new Error(`${FUNCTION_NAME} did not evaluate to a function.`);
  }
  return helper;
}

const cases = [
  {
    name: "matching FPT modal with depth uses modal",
    input: { requestedSymbol: " FPT ", modalSymbol: "fpt", modalHasDepth: true, scanSymbol: "ACB" },
    expected: "modal"
  },
  {
    name: "ACB request falls back to matching watchlist snapshot",
    input: { requestedSymbol: "acb", modalSymbol: "FPT", modalHasDepth: true, scanSymbol: " ACB " },
    expected: "watchlist"
  },
  {
    name: "ACB request without an ACB scan is unavailable",
    input: { requestedSymbol: "ACB", modalSymbol: "FPT", modalHasDepth: true },
    expected: "unavailable"
  },
  {
    name: "ACB modal without depth uses the matching watchlist snapshot",
    input: { requestedSymbol: " ACB ", modalSymbol: "acb", modalHasDepth: false, scanSymbol: "ACB" },
    expected: "watchlist"
  },
  {
    name: "scan data for a different symbol is rejected",
    input: { requestedSymbol: "ACB", modalSymbol: "FPT", modalHasDepth: true, scanSymbol: "FPT" },
    expected: "unavailable"
  }
];

function main() {
  const helper = loadIsolatedHelper();
  const failures = [];

  for (const testCase of cases) {
    try {
      const actual = helper(testCase.input);
      if (actual !== testCase.expected) {
        failures.push(
          `${testCase.name}: expected ${JSON.stringify(testCase.expected)}, received ${JSON.stringify(actual)}; ` +
          `input=${JSON.stringify(testCase.input)}`
        );
      }
    } catch (error) {
      failures.push(
        `${testCase.name}: helper threw ${error.name}: ${error.message}. ` +
        "The helper must run without external dependencies."
      );
    }
  }

  if (failures.length > 0) {
    console.error(`Live market symbol regression failed (${failures.length}/${cases.length}):`);
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }

  console.log(`Live market symbol regression passed: ${cases.length}/${cases.length}`);
}

try {
  main();
} catch (error) {
  console.error(`Live market symbol regression could not run: ${error.message || error}`);
  process.exit(1);
}
