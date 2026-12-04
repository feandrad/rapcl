import * as fs from "node:fs";
import * as path from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const schemaDir = path.resolve(import.meta.dirname, "../../../schema");
const schemaFiles = [
  "providers.schema.json",
  "agents.schema.json",
  "capabilities.schema.json",
  "models-local.schema.json",
  "harnesses.schema.json",
];

console.log("Validating JSON Schemas in:", schemaDir);

let hasError = false;

for (const file of schemaFiles) {
  const filePath = path.join(schemaDir, file);
  if (!fs.existsSync(filePath)) {
    console.error(`❌ Schema file missing: ${file}`);
    hasError = true;
    continue;
  }

  try {
    const content = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    const validate = ajv.compile(content);
    if (typeof validate === "function") {
      console.log(`✅ ${file} is valid Draft 2020-12 schema.`);
    } else {
      console.error(`❌ ${file} failed to compile.`);
      hasError = true;
    }
  } catch (err) {
    console.error(`❌ Error compiling schema ${file}:`, err.message);
    hasError = true;
  }
}

if (hasError) {
  process.exit(1);
} else {
  console.log("All schemas validated successfully.");
}
