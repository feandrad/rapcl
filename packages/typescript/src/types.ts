/**
 * Core type definitions for RAPcl (Reusable Agent/Provider Configuration Layer).
 */

// ==========================================
// Static Configuration Types (Normalized)
// ==========================================

export interface VariantDefinition {
  readonly model?: string;
  readonly timeout?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly [key: string]: unknown;
}

export interface ProviderDefinition {
  readonly type: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly timeout?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly variants?: Readonly<Record<string, VariantDefinition>>;
  readonly [key: string]: unknown;
}

export interface CommandAccessDefinition {
  readonly type: "command";
  readonly command: string;
  readonly args?: readonly string[];
}

export interface HttpAccessDefinition {
  readonly type: "http";
  readonly endpoint: string;
}

export interface SocketAccessDefinition {
  readonly type: "socket";
  readonly path: string;
}

export interface CustomAccessDefinition {
  readonly type: "custom";
  readonly adapter: string;
  readonly config?: Readonly<Record<string, unknown>>;
}

export type AgentAccessDefinition =
  | CommandAccessDefinition
  | HttpAccessDefinition
  | SocketAccessDefinition
  | CustomAccessDefinition;

/**
 * An Agent variant swaps only the engine of an Agent: its provider, an optional
 * variant of that provider, and its access (hence its harness). Every field is
 * optional and defaults to the Agent's own. The persona (name, description,
 * instructions, capabilities, tools, skills, permissions) is always inherited
 * from the Agent. Agent variants cannot nest.
 */
export interface AgentVariantDefinition {
  /** Provider ID backing this variant. Defaults to the Agent's provider. */
  readonly provider?: string;
  /** Variant of the provider this Agent variant resolves to. Absent means none. */
  readonly providerVariant?: string;
  /** Access configuration for this variant. Defaults to the Agent's access. */
  readonly access?: AgentAccessDefinition;
}

export interface AgentDefinition {
  readonly provider: string;
  readonly name: string;
  readonly description: string;
  readonly capabilities?: readonly string[];
  readonly access?: AgentAccessDefinition;
  readonly variants?: Readonly<Record<string, AgentVariantDefinition>>;
  readonly instructions?: string;
  readonly tools?: readonly unknown[];
  readonly skills?: readonly unknown[];
  readonly permissions?: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
}

export interface CapabilityDefinition {
  readonly name: string;
  readonly description: string;
  readonly [key: string]: unknown;
}

export interface LocalModelMetadata {
  readonly name?: string;
  readonly reasoning?: boolean;
  readonly tool_call?: boolean;
  readonly attachment?: boolean;
  readonly structured_output?: boolean;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
  readonly doc?: string;
  readonly [key: string]: unknown;
}

export interface ProvidersFile {
  readonly $schema?: string;
  readonly providers: Readonly<Record<string, ProviderDefinition>>;
}

export interface AgentsFile {
  readonly $schema?: string;
  readonly agents: Readonly<Record<string, AgentDefinition>>;
}

export interface CapabilitiesFile {
  readonly $schema?: string;
  readonly capabilities: Readonly<Record<string, CapabilityDefinition>>;
}

export interface LocalModelsFile {
  readonly $schema?: string;
  readonly models: Readonly<Record<string, LocalModelMetadata>>;
}

export interface HarnessPlatformCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly notes?: string;
  readonly template?: string;
  readonly [key: string]: unknown;
}

export interface HarnessDefinition {
  readonly command: string;
  readonly name?: string;
  readonly description?: string;
  readonly available?: boolean;
  readonly path?: string;
  readonly platforms?: Readonly<Record<string, HarnessPlatformCall>>;
  readonly call?: HarnessPlatformCall;
  readonly [key: string]: unknown;
}

export interface HarnessesFile {
  readonly $schema?: string;
  readonly harnesses: Readonly<Record<string, HarnessDefinition>>;
}

export interface RAPclConfig {
  readonly providers: Readonly<Record<string, ProviderDefinition>>;
  readonly agents: Readonly<Record<string, AgentDefinition>>;
  readonly capabilities: Readonly<Record<string, CapabilityDefinition>>;
  readonly localModels?: Readonly<Record<string, LocalModelMetadata>>;
  readonly harnesses?: Readonly<Record<string, HarnessDefinition>>;
}


// ==========================================
// Runtime & Materialized Descriptors
// ==========================================

export interface CapabilityDescriptor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export interface AgentDescriptor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly CapabilityDescriptor[];
}

export interface EffectiveProvider {
  readonly type: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly timeout?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly [key: string]: unknown;
}

export type RuntimeOverrides = Readonly<Record<string, unknown>>;

// ==========================================
// Invocation AST & Intermediate Representation
// ==========================================

export interface AgentReference {
  readonly kind: "agent";
  readonly raw: string;
  readonly canonical: string;
  readonly agentId: string;
  readonly variantId?: string;
}

export interface DirectModelReference {
  readonly kind: "direct-model";
  readonly raw: string;
  readonly canonical: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly variantId?: string;
}

export type InvocationReference = AgentReference | DirectModelReference;

/**
 * The engine an Agent reference selects: the provider (with an optional
 * provider variant) and the access, hence the harness. A session starts with
 * one engine; selecting another variant means starting a new session.
 */
export interface AgentEngine {
  /** Provider ID the engine resolves to. */
  readonly providerId: string;
  /** Provider variant applied to that provider, when any. */
  readonly providerVariant?: string;
  /** Agent variant that selected this engine; absent for the default engine or a provider variant. */
  readonly agentVariant?: string;
  /** Access of the engine; absent when neither the Agent variant nor the Agent defines one. */
  readonly access?: AgentAccessDefinition;
}

export interface ResolvedAgentInvocation {
  readonly kind: "agent";
  readonly agent: AgentDescriptor;
  readonly provider: EffectiveProvider;
  readonly requestedVariant?: string;
  /** Provider ID the invocation resolved to (the Agent variant's, else the Agent's). */
  readonly providerId: string;
  /** Agent variant that selected the engine, when the requested variant is one. */
  readonly agentVariant?: string;
  /** Provider variant merged into the EffectiveProvider, when any. */
  readonly providerVariant?: string;
}

export interface ResolvedDirectModelInvocation {
  readonly kind: "direct-model";
  readonly reference: DirectModelReference;
  readonly provider: EffectiveProvider;
  readonly requestedVariant?: string;
}

export type ResolvedInvocation = ResolvedAgentInvocation | ResolvedDirectModelInvocation;

// ==========================================
// Model Catalog & Metadata Types
// ==========================================

export interface ModelCatalogEntry {
  readonly id: string;
  readonly name?: string;
  readonly reasoning?: boolean;
  readonly tool_call?: boolean;
  readonly attachment?: boolean;
  readonly structured_output?: boolean;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
  readonly doc?: string;
  readonly [key: string]: unknown;
}

export type EffectiveModelCatalog = Readonly<Record<string, ModelCatalogEntry>>;

export interface RollingCatalogConfig {
  readonly source: "models.dev";
  readonly mode: "rolling";
  readonly refreshInterval?: string | number; // e.g. "24h" or milliseconds
  readonly refreshOnStartup?: boolean;
  readonly maxStaleAge?: string | number;     // e.g. "7d" or milliseconds
}

export interface PinnedCatalogConfig {
  readonly source: "models.dev";
  readonly mode: "pinned";
  readonly revision: string;
}

export type CatalogConfig = RollingCatalogConfig | PinnedCatalogConfig;

export interface CatalogCacheEntry {
  readonly timestamp: number;
  readonly catalog: Record<string, ModelCatalogEntry>;
  readonly revision?: string;
}

export interface CatalogCacheStorage {
  get(key: string): Promise<CatalogCacheEntry | null> | CatalogCacheEntry | null;
  set(key: string, entry: CatalogCacheEntry): Promise<void> | void;
}

export type HttpGetClient = (
  url: string,
  headers?: Record<string, string>
) => Promise<{ status: number; data: unknown }>;
