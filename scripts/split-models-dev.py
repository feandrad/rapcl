#!/usr/bin/env python3
"""
split-models-dev.py - Partition models.dev.json catalog by provider / company.

Groups upstream models.dev catalog entries into per-provider/company JSON files:
  - Google / Gemini -> google.json
  - Anthropic (Opus, Sonnet, etc.) -> anthropic.json
  - Mistral -> mistral.json
  - OpenAI -> openai.json
  - ...other major providers -> <provider>.json
  - Obscure / unmapped providers -> others.json

Supports re-digesting dynamic API updates deterministically.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Default paths
DEFAULT_URL = "https://models.dev/api.json"

# Explicit provider ID overrides (checked first)
EXPLICIT_PROVIDER_MAP: Dict[str, str] = {
    # Google & Vertex ecosystems
    "google": "google",
    "google-vertex": "google",
    "google-vertex-anthropic": "google",
    # Anthropic
    "anthropic": "anthropic",
    # OpenAI
    "openai": "openai",
    # Mistral
    "mistral": "mistral",
    # DeepSeek
    "deepseek": "deepseek",
    # Meta / Llama
    "meta": "meta",
    "llama": "meta",
    # Cohere
    "cohere": "cohere",
    # xAI
    "xai": "xai",
    # Alibaba / Qwen
    "alibaba": "alibaba",
    "alibaba-cn": "alibaba",
    "alibaba-coding-plan": "alibaba",
    "alibaba-coding-plan-cn": "alibaba",
    "alibaba-token-plan": "alibaba",
    "alibaba-token-plan-cn": "alibaba",
    # Tencent / Hunyuan
    "tencent-coding-plan": "tencent",
    "tencent-token-plan": "tencent",
    "tencent-tokenhub": "tencent",
    # Moonshot AI / Kimi
    "moonshotai": "moonshot",
    "moonshotai-cn": "moonshot",
    "kimi-code-plan-cn": "moonshot",
    "kimi-code-plan-global": "moonshot",
    # Zhipu AI / GLM
    "zhipuai": "zhipuai",
    "zhipuai-coding-plan": "zhipuai",
    # MiniMax
    "minimax": "minimax",
    "minimax-cn": "minimax",
    "minimax-coding-plan": "minimax",
    "minimax-cn-coding-plan": "minimax",
    # StepFun
    "stepfun": "stepfun",
    "stepfun-ai": "stepfun",
    "stepfun-step-plan": "stepfun",
    "stepfun-ai-step-plan": "stepfun",
    # Xiaomi
    "xiaomi": "xiaomi",
    "xiaomi-token-plan-cn": "xiaomi",
    "xiaomi-token-plan-ams": "xiaomi",
    "xiaomi-token-plan-sgp": "xiaomi",
    # Cloud Hyperscalers
    "amazon-bedrock": "amazon",
    "azure": "azure",
    "azure-cognitive-services": "azure",
    "cloudflare-workers-ai": "cloudflare",
    "cloudflare-ai-gateway": "cloudflare",
    # Fast Inference & Developer Platforms
    "groq": "groq",
    "cerebras": "cerebras",
    "perplexity": "perplexity",
    "perplexity-agent": "perplexity",
    "openrouter": "openrouter",
    "togetherai": "togetherai",
    "fireworks-ai": "fireworks",
    "ollama-cloud": "ollama",
    "huggingface": "huggingface",
    "github-copilot": "github",
    "gitlab": "gitlab",
    "deepinfra": "deepinfra",
    "siliconflow": "siliconflow",
    "siliconflow-cn": "siliconflow",
    "volcengine": "volcengine",
    "volcengine-coding-plan": "volcengine",
    "zai": "zai",
    "zai-coding-plan": "zai",
}

# Regex pattern rules (checked in order if provider ID is not in EXPLICIT_PROVIDER_MAP)
# Note: uses delimiters to avoid false positives (e.g., 'ollama' contains 'llama')
PATTERN_RULES: List[Tuple[str, str]] = [
    (r"(?:^|[-_.])(?:google|gemini)(?:[-_.]|$)", "google"),
    (r"(?:^|[-_.])(?:anthropic|claude)(?:[-_.]|$)", "anthropic"),
    (r"(?:^|[-_.])(?:openai|chatgpt)(?:[-_.]|$)", "openai"),
    (r"(?:^|[-_.])(?:mistral|codestral)(?:[-_.]|$)", "mistral"),
    (r"(?:^|[-_.])deepseek(?:[-_.]|$)", "deepseek"),
    (r"(?:^|[-_.])(?:meta|llama)(?:[-_.]|$)", "meta"),
    (r"(?:^|[-_.])cohere(?:[-_.]|$)", "cohere"),
    (r"(?:^|[-_.])(?:xai|grok)(?:[-_.]|$)", "xai"),
    (r"(?:^|[-_.])(?:alibaba|qwen)(?:[-_.]|$)", "alibaba"),
    (r"(?:^|[-_.])(?:tencent|hunyuan)(?:[-_.]|$)", "tencent"),
    (r"(?:^|[-_.])(?:moonshot|kimi)(?:[-_.]|$)|moonshotai", "moonshot"),
    (r"(?:^|[-_.])(?:zhipu|zhipuai|glm)(?:[-_.]|$)", "zhipuai"),
    (r"(?:^|[-_.])minimax(?:[-_.]|$)", "minimax"),
    (r"(?:^|[-_.])stepfun(?:[-_.]|$)", "stepfun"),
    (r"(?:^|[-_.])xiaomi(?:[-_.]|$)", "xiaomi"),
    (r"(?:^|[-_.])(?:amazon|bedrock|aws)(?:[-_.]|$)", "amazon"),
    (r"(?:^|[-_.])(?:azure|microsoft)(?:[-_.]|$)", "azure"),
    (r"(?:^|[-_.])cloudflare(?:[-_.]|$)", "cloudflare"),
    (r"(?:^|[-_.])perplexity(?:[-_.]|$)", "perplexity"),
    (r"(?:^|[-_.])groq(?:[-_.]|$)", "groq"),
    (r"(?:^|[-_.])cerebras(?:[-_.]|$)", "cerebras"),
    (r"(?:^|[-_.])openrouter(?:[-_.]|$)", "openrouter"),
    (r"(?:^|[-_.])together(?:ai)?(?:[-_.]|$)", "togetherai"),
    (r"(?:^|[-_.])fireworks(?:[-_.]|$)", "fireworks"),
    (r"(?:^|[-_.])ollama(?:[-_.]|$)", "ollama"),
    (r"(?:^|[-_.])huggingface(?:[-_.]|$)", "huggingface"),
    (r"(?:^|[-_.])github(?:[-_.]|$)", "github"),
    (r"(?:^|[-_.])gitlab(?:[-_.]|$)", "gitlab"),
    (r"(?:^|[-_.])deepinfra(?:[-_.]|$)", "deepinfra"),
    (r"(?:^|[-_.])siliconflow(?:[-_.]|$)", "siliconflow"),
    (r"(?:^|[-_.])volcengine(?:[-_.]|$)", "volcengine"),
    (r"(?:^|[-_.])zai(?:[-_.]|$)", "zai"),
]

FALLBACK_GROUP = "others"


def resolve_provider_group(provider_id: str, provider_meta: Optional[Dict[str, Any]] = None) -> str:
    """
    Deterministically assigns a provider ID (and optional metadata) to a group file.
    1. Checks explicit overrides.
    2. Checks pattern rules against provider ID.
    3. Checks pattern rules against provider 'name' or 'npm' if available.
    4. Falls back to 'others'.
    """
    pid_clean = provider_id.strip().lower()

    if pid_clean in EXPLICIT_PROVIDER_MAP:
        return EXPLICIT_PROVIDER_MAP[pid_clean]

    # Pattern check on provider ID
    for pattern, group in PATTERN_RULES:
        if re.search(pattern, pid_clean, re.IGNORECASE):
            return group

    # Secondary check on provider display name or npm package
    if provider_meta and isinstance(provider_meta, dict):
        name = str(provider_meta.get("name", "")).strip().lower()
        npm = str(provider_meta.get("npm", "")).strip().lower()
        for candidate in (name, npm):
            if candidate:
                for pattern, group in PATTERN_RULES:
                    if re.search(pattern, candidate, re.IGNORECASE):
                        return group

    return FALLBACK_GROUP


def find_default_catalog_file() -> Path:
    """Finds the default models.dev.json in known repository locations."""
    script_dir = Path(__file__).resolve().parent
    repo_root = script_dir.parent

    candidates = [
        repo_root / "kb" / "ref" / "models" / "models.dev.json",
        repo_root / "kb" / "ref" / "models.dev.json",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return candidates[0]


def fetch_upstream_catalog(url: str = DEFAULT_URL, timeout_secs: int = 60) -> Dict[str, Any]:
    """Fetches the latest catalog from upstream models.dev API."""
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "rapcl-models-splitter/1.0"},
    )
    with urllib.request.urlopen(req, timeout=timeout_secs) as resp:
        content = resp.read().decode("utf-8")
        data = json.loads(content)
        if not isinstance(data, dict) or not data:
            raise ValueError(f"Upstream returned empty or non-dict payload from {url}")
        return data


def load_catalog(source_path: Path) -> Dict[str, Any]:
    """Loads and validates a local models.dev.json file."""
    if not source_path.is_file():
        raise FileNotFoundError(f"Catalog file not found: {source_path}")
    with open(source_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or not data:
        raise ValueError(f"Catalog at {source_path} must be a non-empty JSON object")
    return data


def split_catalog(
    catalog: Dict[str, Any],
) -> Dict[str, Dict[str, Any]]:
    """
    Partitions the catalog into a dictionary mapping:
    group_name -> { provider_id: provider_obj, ... }
    """
    partitioned: Dict[str, Dict[str, Any]] = {}

    for provider_id, provider_data in catalog.items():
        group = resolve_provider_group(provider_id, provider_data if isinstance(provider_data, dict) else None)
        if group not in partitioned:
            partitioned[group] = {}
        partitioned[group][provider_id] = provider_data

    # Ensure 'others' exists even if empty, for consistency
    if FALLBACK_GROUP not in partitioned:
        partitioned[FALLBACK_GROUP] = {}

    return partitioned


def write_partitioned_files(
    partitioned: Dict[str, Dict[str, Any]],
    output_dir: Path,
    clean: bool = False,
    dry_run: bool = False,
) -> List[Dict[str, Any]]:
    """
    Writes partitioned groups into individual JSON files:
    <output_dir>/<group>.json
    Returns a summary list of generated file stats.
    """
    if not dry_run:
        output_dir.mkdir(parents=True, exist_ok=True)

    # If clean is requested, remove previously generated group files
    if clean and not dry_run:
        for item in output_dir.glob("*.json"):
            # Never remove models.dev.json or other source files
            if item.name not in ("models.dev.json", "package.json", "tsconfig.json"):
                stem = item.stem
                if stem in partitioned or stem == FALLBACK_GROUP or stem in EXPLICIT_PROVIDER_MAP.values():
                    item.unlink()

    stats: List[Dict[str, Any]] = []

    for group_name in sorted(partitioned.keys()):
        group_data = partitioned[group_name]
        filename = f"{group_name}.json"
        target_path = output_dir / filename

        providers_count = len(group_data)
        models_count = sum(
            len(p.get("models", {}))
            for p in group_data.values()
            if isinstance(p, dict)
        )

        formatted_json = json.dumps(group_data, indent=2, ensure_ascii=False) + "\n"
        size_bytes = len(formatted_json.encode("utf-8"))

        if not dry_run:
            temp_path = target_path.with_suffix(".tmp")
            with open(temp_path, "w", encoding="utf-8") as f:
                f.write(formatted_json)
            temp_path.replace(target_path)

        stats.append({
            "group": group_name,
            "filename": filename,
            "path": target_path,
            "providers": providers_count,
            "models": models_count,
            "size_bytes": size_bytes,
        })

    return stats


def search_catalog(catalog: Dict[str, Any], query: str) -> None:
    """Searches models across the catalog and prints matching results."""
    query_clean = query.strip().lower()
    matches = []

    for provider_id, pdata in catalog.items():
        if not isinstance(pdata, dict):
            continue
        pname = pdata.get("name", provider_id)
        models = pdata.get("models", {})
        if not isinstance(models, dict):
            continue

        for model_id, mdata in models.items():
            if not isinstance(mdata, dict):
                continue
            mname = mdata.get("name", model_id)
            desc = mdata.get("description", "")
            composite = f"{provider_id}/{model_id}".lower()

            if (
                query_clean in composite
                or query_clean in mname.lower()
                or query_clean in pname.lower()
                or query_clean in desc.lower()
            ):
                matches.append({
                    "composite": f"{provider_id}/{model_id}",
                    "name": mname,
                    "provider": pname,
                    "context": mdata.get("limit", {}).get("context"),
                    "output_limit": mdata.get("limit", {}).get("output"),
                    "cost_input": mdata.get("cost", {}).get("input"),
                    "cost_output": mdata.get("cost", {}).get("output"),
                    "reasoning": mdata.get("reasoning", False),
                })

    print(f"\n🔍 Search results for '{query}' ({len(matches)} models found):")
    if not matches:
        print("  No models matched.")
        return

    for m in sorted(matches, key=lambda x: x["composite"])[:50]:
        cost_str = ""
        if m["cost_input"] is not None and m["cost_output"] is not None:
            cost_str = f" | In: ${m['cost_input']}/M, Out: ${m['cost_output']}/M"
        ctx_str = f"{m['context']:,} tokens" if m["context"] else "n/a"
        reason_str = " [reasoning]" if m["reasoning"] else ""
        print(f"  • {m['composite']:<45} ({m['name']}{reason_str}) | Ctx: {ctx_str}{cost_str}")

    if len(matches) > 50:
        print(f"  ... and {len(matches) - 50} more matches.")


def print_summary_table(stats: List[Dict[str, Any]], total_providers: int, total_models: int) -> None:
    """Prints a formatted terminal summary table of all partitioned files."""
    header = f"{'File':<22} | {'Providers':<10} | {'Models':<8} | {'Size':<10}"
    separator = "-" * len(header)
    print("\n" + separator)
    print(header)
    print(separator)

    for s in stats:
        size_str = f"{s['size_bytes'] / 1024:.1f} KB"
        if s["size_bytes"] >= 1024 * 1024:
            size_str = f"{s['size_bytes'] / (1024 * 1024):.2f} MB"
        print(f"{s['filename']:<22} | {s['providers']:<10d} | {s['models']:<8d} | {size_str:<10}")

    print(separator)
    total_size = sum(s["size_bytes"] for s in stats)
    total_size_str = f"{total_size / (1024 * 1024):.2f} MB"
    print(f"{'TOTAL':<22} | {total_providers:<10d} | {total_models:<8d} | {total_size_str:<10}")
    print(separator + "\n")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Split models.dev.json into modular per-provider JSON files.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument(
        "-i",
        "--input",
        type=Path,
        default=None,
        help="Path to models.dev.json catalog file. Defaults to auto-discovery.",
    )
    parser.add_argument(
        "-o",
        "--output-dir",
        type=Path,
        default=None,
        help="Directory to save split JSON files. Defaults to same directory as input file.",
    )
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="Download fresh catalog from upstream models.dev API before splitting.",
    )
    parser.add_argument(
        "--url",
        type=str,
        default=DEFAULT_URL,
        help="Upstream URL to fetch from when --fetch is enabled.",
    )
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Remove previously generated provider JSON files before writing new ones.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulate the split and print statistics without writing files.",
    )
    parser.add_argument(
        "-s",
        "--search",
        type=str,
        default=None,
        help="Quickly search for a model name or ID across the catalog without writing files.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    # Determine input path
    input_path = args.input or find_default_catalog_file()
    output_dir = args.output_dir or input_path.parent

    # If --fetch is specified, download fresh snapshot
    if args.fetch:
        print(f"Fetching fresh snapshot from {args.url}...")
        try:
            catalog = fetch_upstream_catalog(args.url)
            # Write back to input file if not dry run
            if not args.dry_run:
                input_path.parent.mkdir(parents=True, exist_ok=True)
                with open(input_path, "w", encoding="utf-8") as f:
                    json.dump(catalog, f, indent=2, ensure_ascii=False)
                    f.write("\n")
                print(f"Updated raw catalog snapshot: {input_path}")
        except Exception as e:
            sys.stderr.write(f"ERROR: Failed to fetch from {args.url}: {e}\n")
            return 1
    else:
        try:
            catalog = load_catalog(input_path)
        except Exception as e:
            sys.stderr.write(f"ERROR: Failed to load catalog from {input_path}: {e}\n")
            return 1

    # Search mode
    if args.search:
        search_catalog(catalog, args.search)
        return 0

    total_providers = len(catalog)
    total_models = sum(
        len(p.get("models", {}))
        for p in catalog.values()
        if isinstance(p, dict)
    )

    print(f"Loaded {total_providers} providers and {total_models} models from {input_path}")
    print(f"Partitioning into destination: {output_dir}")

    partitioned = split_catalog(catalog)
    stats = write_partitioned_files(
        partitioned=partitioned,
        output_dir=output_dir,
        clean=args.clean,
        dry_run=args.dry_run,
    )

    print_summary_table(stats, total_providers, total_models)
    action_verb = "Simulated generation of" if args.dry_run else "Successfully generated"
    print(f"{action_verb} {len(stats)} provider JSON files in {output_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
