import * as fs from "node:fs";
import * as path from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {loadConfig, validateConfig} from "../dist/index.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const schemaDir = path.resolve(import.meta.dirname, "../../../schema");
const examplesDir = path.resolve(import.meta.dirname, "../../../examples");

console.log("Validating examples in:", examplesDir);

const fileSchemaMap = [
  { file: "providers.json", schema: "providers.schema.json" },
  { file: "agents.json", schema: "agents.schema.json" },
  { file: "capabilities.json", schema: "capabilities.schema.json" },
  { file: "models.local.json", schema: "models-local.schema.json" },
  { file: "harnesses.json", schema: "harnesses.schema.json" },
];

let hasError = false;

// 1. JSON Schema validation
for (const { file, schema } of fileSchemaMap) {
  const filePath = path.join(examplesDir, file);
  const schemaPath = path.join(schemaDir, schema);

  if (!fs.existsSync(filePath)) {
    console.error(`❌ Example file missing: ${file}`);
    hasError = true;
    continue;
  }

  const schemaContent = JSON.parse(fs.readFileSync(schemaPath, "utf-8"));
  const exampleContent = JSON.parse(fs.readFileSync(filePath, "utf-8"));

  const validate = ajv.compile(schemaContent);
  const valid = validate(exampleContent);

  if (!valid) {
    console.error(`❌ Schema validation failed for example "${file}":`, validate.errors);
    hasError = true;
  } else {
    console.log(`✅ ${file} matches ${schema}`);
  }
}

// 2. Cross-file semantic validation
try {
  const config = loadConfig({ configDir: examplesDir, validate: false });
  const result = validateConfig(config);

  if (!result.valid) {
    console.error("❌ Semantic validation failed on examples:", result.errors);
    hasError = true;
  } else {
    console.log("✅ Cross-file semantic validation passed for examples.");
  }

  if (result.warnings.length > 0) {
    console.log("ℹ️  Semantic warnings:", result.warnings);
  }
} catch (err) {
  console.error("❌ Error loading examples config:", err);
  hasError = true;
}

if (hasError) {
  process.exit(1);
} else {
  console.log("All examples validated successfully against schemas and semantic rules.");
}
