import * as fs from "node:fs";
import * as path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "../../..");
const directoriesToScan = ["docs", "schema", "examples", "packages/typescript/src"];

console.log("Checking format across files...");

let hasError = false;

function checkFile(filePath) {
  const content = fs.readFileSync(filePath, "utf-8");

  // If JSON, verify it parses as valid JSON
  if (filePath.endsWith(".json")) {
    try {
      JSON.parse(content);
    } catch (err) {
      console.error(`❌ Invalid JSON formatting in ${path.relative(rootDir, filePath)}: ${err.message}`);
      hasError = true;
    }
  }

  // Ensure newline at end of file
  if (content.length > 0 && !content.endsWith("\n")) {
    console.error(`❌ Missing newline at EOF in ${path.relative(rootDir, filePath)}`);
    hasError = true;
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
        checkFile(fullPath);
      }
    }
  }
}

for (const dir of directoriesToScan) {
  scanDir(path.join(rootDir, dir));
}

if (hasError) {
  process.exit(1);
} else {
  console.log("✅ Format check passed.");
}
