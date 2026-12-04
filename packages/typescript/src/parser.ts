import {AgentReference, DirectModelReference, InvocationReference} from "./types.js";
import {MalformedInvocationError} from "./errors.js";

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Normalizes an invocation string to canonical format.
 * Converts shorthand "a:<agent-id>[#<variant>]" to "agent:<agent-id>[#<variant>]".
 */
export function normalizeInvocation(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith("a:")) {
    return `agent:${trimmed.slice(2)}`;
  }
  return trimmed;
}

/**
 * Parses a raw invocation string into a typed Intermediate Representation (IR / AST).
 *
 * Supported formats:
 * - agent:<agent-id>[#<variant-id>]
 * - a:<agent-id>[#<variant-id>] (shorthand, normalized to canonical)
 * - <provider-id>/<model-id>[#<variant-id>] (direct OpenCode-style reference)
 */
export function parseInvocation(input: string): InvocationReference {
  if (typeof input !== "string") {
    throw new MalformedInvocationError("Invocation reference must be a non-empty string.");
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new MalformedInvocationError("Invocation reference cannot be empty or whitespace.", input);
  }

  if (/\s/.test(trimmed)) {
    throw new MalformedInvocationError("Invocation reference cannot contain internal whitespace.", input);
  }

  // Check for multiple '#' symbols
  const hashCount = (trimmed.match(/#/g) || []).length;
  if (hashCount > 1) {
    throw new MalformedInvocationError("Invocation reference cannot contain multiple '#' delimiters.", input);
  }

  const [base, variantSegment] = trimmed.split("#") as [string, string | undefined];
  let variantId: string | undefined;

  if (hashCount === 1) {
    if (!variantSegment || variantSegment.trim().length === 0) {
      throw new MalformedInvocationError("Empty variant segment after '#' delimiter.", input);
    }
    variantId = variantSegment.trim();
    if (!ID_PATTERN.test(variantId)) {
      throw new MalformedInvocationError(`Invalid variant identifier "${variantId}".`, input);
    }
  }

  // Check for Agent reference
  if (base.startsWith("agent:") || base.startsWith("a:")) {
    const isShorthand = base.startsWith("a:");
    const agentId = isShorthand ? base.slice(2) : base.slice(6);

    if (!agentId || agentId.trim().length === 0) {
      throw new MalformedInvocationError("Empty agent identifier in agent invocation.", input);
    }

    if (!ID_PATTERN.test(agentId)) {
      throw new MalformedInvocationError(`Invalid agent identifier "${agentId}".`, input);
    }

    const canonical = variantId ? `agent:${agentId}#${variantId}` : `agent:${agentId}`;

    const ref: AgentReference = Object.freeze({
      kind: "agent",
      raw: input,
      canonical,
      agentId,
      variantId,
    });
    return ref;
  }

  // Check for Direct Model reference (<provider>/<model>)
  const firstSlashIndex = base.indexOf("/");
  if (firstSlashIndex === -1) {
    throw new MalformedInvocationError(
      `Invocation reference "${input}" is neither a valid agent reference (agent:X or a:X) nor a direct model reference (provider/model).`,
      input
    );
  }

  const providerId = base.slice(0, firstSlashIndex);
  const modelId = base.slice(firstSlashIndex + 1);

  if (!providerId || providerId.trim().length === 0) {
    throw new MalformedInvocationError("Empty provider identifier in direct model reference.", input);
  }

  if (!ID_PATTERN.test(providerId)) {
    throw new MalformedInvocationError(`Invalid provider identifier "${providerId}".`, input);
  }

  if (!modelId || modelId.trim().length === 0) {
    throw new MalformedInvocationError("Empty model identifier in direct model reference.", input);
  }

  const canonical = variantId ? `${providerId}/${modelId}#${variantId}` : `${providerId}/${modelId}`;

  const ref: DirectModelReference = Object.freeze({
    kind: "direct-model",
    raw: input,
    canonical,
    providerId,
    modelId,
    variantId,
  });
  return ref;
}
