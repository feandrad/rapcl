import * as fs from "node:fs";
import * as path from "node:path";
import {
  AgentsFile,
  CapabilitiesFile,
  HarnessesFile,
  LocalModelsFile,
  ProvidersFile,
  RAPclConfig,
} from "./types.js";
import {assertValidConfig} from "./validation.js";
import {RAPclError} from "./errors.js";

export interface LoadConfigOptions {
  /**
   * Directory containing standard files:
   * providers.json, agents.json, capabilities.json, optional models.local.json, and optional harnesses.json
   */
  readonly configDir?: string;

  /**
   * Explicit file paths if not using standard directory naming
   */
  readonly providersPath?: string;
  readonly agentsPath?: string;
  readonly capabilitiesPath?: string;
  readonly localModelsPath?: string;
  readonly harnessesPath?: string;

  /**
   * Directly provided in-memory objects (useful for testing)
   */
  readonly providers?: ProvidersFile | ProvidersFile["providers"];
  readonly agents?: AgentsFile | AgentsFile["agents"];
  readonly capabilities?: CapabilitiesFile | CapabilitiesFile["capabilities"];
  readonly localModels?: LocalModelsFile | LocalModelsFile["models"];
  readonly harnesses?: HarnessesFile | HarnessesFile["harnesses"];

  /**
   * Whether to run semantic validation immediately after loading (default: true)
   */
  readonly validate?: boolean;
}

function readJsonFile<T>(filePath: string): T {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(content) as T;
  } catch (err: unknown) {
    throw new RAPclError(
      `Failed to read or parse JSON file at "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
      "FILE_LOAD_ERROR"
    );
  }
}

/**
 * Loads and constructs a unified in-memory RAPclConfig representation
 * from files, a directory, or in-memory objects.
 */
export function loadConfig(options: LoadConfigOptions): RAPclConfig {
  let providersData: ProvidersFile["providers"] = {};
  let agentsData: AgentsFile["agents"] = {};
  let capabilitiesData: CapabilitiesFile["capabilities"] = {};
  let localModelsData: LocalModelsFile["models"] | undefined;
  let harnessesData: HarnessesFile["harnesses"] | undefined;

  const configDir = options.configDir;

  // Resolve Providers
  if (options.providers) {
    if ("providers" in options.providers && typeof options.providers.providers === "object") {
      providersData = options.providers.providers as ProvidersFile["providers"];
    } else {
      providersData = options.providers as ProvidersFile["providers"];
    }
  } else {
    const provPath = options.providersPath || (configDir ? path.join(configDir, "providers.json") : undefined);
    if (provPath && fs.existsSync(provPath)) {
      const parsed = readJsonFile<ProvidersFile>(provPath);
      providersData = parsed.providers || {};
    }
  }

  // Resolve Agents
  if (options.agents) {
    if ("agents" in options.agents && typeof options.agents.agents === "object") {
      agentsData = options.agents.agents as AgentsFile["agents"];
    } else {
      agentsData = options.agents as AgentsFile["agents"];
    }
  } else {
    const agPath = options.agentsPath || (configDir ? path.join(configDir, "agents.json") : undefined);
    if (agPath && fs.existsSync(agPath)) {
      const parsed = readJsonFile<AgentsFile>(agPath);
      agentsData = parsed.agents || {};
    }
  }

  // Resolve Capabilities
  if (options.capabilities) {
    if ("capabilities" in options.capabilities && typeof options.capabilities.capabilities === "object") {
      capabilitiesData = options.capabilities.capabilities as CapabilitiesFile["capabilities"];
    } else {
      capabilitiesData = options.capabilities as CapabilitiesFile["capabilities"];
    }
  } else {
    const capPath = options.capabilitiesPath || (configDir ? path.join(configDir, "capabilities.json") : undefined);
    if (capPath && fs.existsSync(capPath)) {
      const parsed = readJsonFile<CapabilitiesFile>(capPath);
      capabilitiesData = parsed.capabilities || {};
    }
  }

  // Resolve Local Models
  if (options.localModels) {
    if ("models" in options.localModels && typeof options.localModels.models === "object") {
      localModelsData = options.localModels.models as LocalModelsFile["models"];
    } else {
      localModelsData = options.localModels as LocalModelsFile["models"];
    }
  } else {
    const lmPath = options.localModelsPath || (configDir ? path.join(configDir, "models.local.json") : undefined);
    if (lmPath && fs.existsSync(lmPath)) {
      const parsed = readJsonFile<LocalModelsFile>(lmPath);
      localModelsData = parsed.models;
    }
  }

  // Resolve Harnesses
  if (options.harnesses) {
    if ("harnesses" in options.harnesses && typeof options.harnesses.harnesses === "object") {
      harnessesData = options.harnesses.harnesses as HarnessesFile["harnesses"];
    } else {
      harnessesData = options.harnesses as HarnessesFile["harnesses"];
    }
  } else {
    const hnPath = options.harnessesPath || (configDir ? path.join(configDir, "harnesses.json") : undefined);
    if (hnPath && fs.existsSync(hnPath)) {
      const parsed = readJsonFile<HarnessesFile>(hnPath);
      harnessesData = parsed.harnesses;
    }
  }

  const config: RAPclConfig = Object.freeze({
    providers: Object.freeze(providersData),
    agents: Object.freeze(agentsData),
    capabilities: Object.freeze(capabilitiesData),
    localModels: localModelsData ? Object.freeze(localModelsData) : undefined,
    harnesses: harnessesData ? Object.freeze(harnessesData) : undefined,
  });

  if (options.validate !== false) {
    assertValidConfig(config);
  }

  return config;
}
