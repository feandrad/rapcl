#!/usr/bin/env python3
"""
split-models-dev.test.py - Unit and regression test suite for split-models-dev.py.
"""

import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

# Dynamically import split-models-dev.py
SCRIPT_PATH = Path(__file__).resolve().parent / "split-models-dev.py"
spec = importlib.util.spec_from_file_location("split_models_dev", SCRIPT_PATH)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class TestSplitModelsDev(unittest.TestCase):
    def setUp(self):
        self.test_dir = Path(tempfile.mkdtemp(prefix="test_split_models_dev_"))

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_provider_grouping_rules(self):
        """Validates that provider names and aliases map to correct files."""
        # Google & Gemini
        self.assertEqual(mod.resolve_provider_group("google"), "google")
        self.assertEqual(mod.resolve_provider_group("google-vertex"), "google")
        self.assertEqual(mod.resolve_provider_group("google-vertex-anthropic"), "google")
        self.assertEqual(mod.resolve_provider_group("gemini"), "google")
        self.assertEqual(mod.resolve_provider_group("gemini-dev"), "google")

        # Anthropic
        self.assertEqual(mod.resolve_provider_group("anthropic"), "anthropic")
        self.assertEqual(mod.resolve_provider_group("claude-api"), "anthropic")

        # Mistral
        self.assertEqual(mod.resolve_provider_group("mistral"), "mistral")
        self.assertEqual(mod.resolve_provider_group("mistral-ai"), "mistral")

        # OpenAI
        self.assertEqual(mod.resolve_provider_group("openai"), "openai")
        self.assertEqual(mod.resolve_provider_group("chatgpt"), "openai")

        # Meta vs Ollama (ensure no substring false positives)
        self.assertEqual(mod.resolve_provider_group("meta"), "meta")
        self.assertEqual(mod.resolve_provider_group("llama"), "meta")
        self.assertEqual(mod.resolve_provider_group("meta-llama"), "meta")
        self.assertEqual(mod.resolve_provider_group("ollama-cloud"), "ollama")
        self.assertEqual(mod.resolve_provider_group("ollama"), "ollama")

        # Obscure / unmapped providers
        self.assertEqual(mod.resolve_provider_group("random_obscure_service"), "others")
        self.assertEqual(mod.resolve_provider_group("302ai"), "others")
        self.assertEqual(mod.resolve_provider_group("crof"), "others")
        self.assertEqual(mod.resolve_provider_group("bailing"), "others")

    def test_split_and_recombine(self):
        """Validates that partitioning preserves 100% of providers and models."""
        mock_catalog = {
            "google": {
                "id": "google",
                "name": "Google",
                "models": {
                    "gemini-flash": {"name": "Gemini Flash"},
                    "gemini-pro": {"name": "Gemini Pro"},
                },
            },
            "anthropic": {
                "id": "anthropic",
                "name": "Anthropic",
                "models": {
                    "claude-opus-4-5": {"name": "Claude Opus 4.5"},
                    "claude-sonnet-4-5": {"name": "Claude Sonnet 4.5"},
                },
            },
            "mistral": {
                "id": "mistral",
                "name": "Mistral",
                "models": {
                    "codestral": {"name": "Codestral"},
                },
            },
            "obscure_router_1": {
                "id": "obscure_router_1",
                "name": "Obscure Router",
                "models": {
                    "m1": {"name": "M1"},
                },
            },
        }

        partitioned = mod.split_catalog(mock_catalog)

        # Ensure correct targets exist
        self.assertIn("google", partitioned)
        self.assertIn("anthropic", partitioned)
        self.assertIn("mistral", partitioned)
        self.assertIn("others", partitioned)

        self.assertIn("google", partitioned["google"])
        self.assertIn("anthropic", partitioned["anthropic"])
        self.assertIn("mistral", partitioned["mistral"])
        self.assertIn("obscure_router_1", partitioned["others"])

        # Recombine to verify 100% fidelity
        recombined = {}
        for group_dict in partitioned.values():
            recombined.update(group_dict)

        self.assertEqual(recombined, mock_catalog)

    def test_file_generation_and_cleanup(self):
        """Validates writing split files and cleanup behavior."""
        mock_catalog = {
            "google": {"name": "Google", "models": {"gemini-3.8": {}}},
            "anthropic": {"name": "Anthropic", "models": {"opus": {}}},
            "mistral": {"name": "Mistral", "models": {"codestral": {}}},
            "obscure": {"name": "Obscure", "models": {"custom": {}}},
        }

        # Keep a raw snapshot and markdown file to test they are NEVER deleted by clean
        raw_file = self.test_dir / "models.dev.json"
        raw_file.write_text('{"mock": true}', encoding="utf-8")
        doc_file = self.test_dir / "models.dev.md"
        doc_file.write_text("# Doc", encoding="utf-8")

        partitioned = mod.split_catalog(mock_catalog)
        stats = mod.write_partitioned_files(partitioned, self.test_dir, clean=True)

        self.assertTrue((self.test_dir / "google.json").is_file())
        self.assertTrue((self.test_dir / "anthropic.json").is_file())
        self.assertTrue((self.test_dir / "mistral.json").is_file())
        self.assertTrue((self.test_dir / "others.json").is_file())

        # Raw file and doc file must remain untouched
        self.assertTrue(raw_file.is_file())
        self.assertEqual(raw_file.read_text(encoding="utf-8"), '{"mock": true}')
        self.assertTrue(doc_file.is_file())
        self.assertEqual(doc_file.read_text(encoding="utf-8"), "# Doc")

        # Verify JSON structure inside anthropic.json
        with open(self.test_dir / "anthropic.json", "r", encoding="utf-8") as f:
            anthropic_data = json.load(f)
        self.assertIn("anthropic", anthropic_data)
        self.assertIn("opus", anthropic_data["anthropic"]["models"])

    def test_real_catalog_fidelity(self):
        """Tests the actual models.dev.json snapshot to ensure zero lost models or providers."""
        default_file = mod.find_default_catalog_file()
        if not default_file.is_file():
            self.skipTest(f"Real snapshot not found at {default_file}")

        catalog = mod.load_catalog(default_file)
        initial_providers_count = len(catalog)
        initial_models_count = sum(
            len(p.get("models", {}))
            for p in catalog.values()
            if isinstance(p, dict)
        )

        partitioned = mod.split_catalog(catalog)

        partitioned_providers_count = sum(len(g) for g in partitioned.values())
        partitioned_models_count = sum(
            sum(len(p.get("models", {})) for p in g.values() if isinstance(p, dict))
            for g in partitioned.values()
        )

        self.assertEqual(initial_providers_count, partitioned_providers_count)
        self.assertEqual(initial_models_count, partitioned_models_count)


if __name__ == "__main__":
    unittest.main()
