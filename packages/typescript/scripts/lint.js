import * as fs from "node:fs";
import * as path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "../../..");
const directoriesToScan = ["docs", "schema", "examples", "packages/typescript/src"];

console.log("Running architectural and anti-overengineering linter...");

let hasError = false;

// Forbidden strings / anti-patterns
const forbiddenChecks = [
  {
    pattern: /sk-[a-zA-Z0-9_-]{20,}/,
    message: "Potential real OpenAI API key detected!",
  },
  {
    pattern: /"extends"\s*:/,
    message: "Forbidden 'extends' inheritance property found in configuration!",
  },
  {
    pattern: /class Profile/,
    message: "Forbidden 'Profile' abstraction detected!",
  },
  {
    pattern: /profile-id/i,
    message: "Forbidden 'profile-id' found!",
  },
];

function scanFile(filePath) {
  const content = fs.readFileSync(filePath, "utf-8");
  for (const check of forbiddenChecks) {
    if (check.pattern.test(content)) {
      console.error(`❌ Lint violation in ${path.relative(rootDir, filePath)}: ${check.message}`);
      hasError = true;
    }
  }
}

function scanDir(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist" && entry.name !== ".git") {
        scanDir(fullPath);
      }
    } else if (entry.isFile()) {
      if (/\.(ts|js|json|md)$/.test(entry.name)) {
        scanFile(fullPath);
      }
    }
  }
}

for (const dir of directoriesToScan) {
  scanDir(path.join(rootDir, dir));
}

if (hasError) {
  console.error("Linter failed with errors.");
  process.exit(1);
} else {
  console.log("✅ Lint passed: No architectural violations or secret leaks found.");
}
