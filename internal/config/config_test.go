package config

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func validConfig() Config {
	cfg := Empty()
	cfg.Providers["main"] = map[string]any{"type": "openai", "model": "gpt", "extension": "keep"}
	cfg.Capabilities["code"] = map[string]any{"name": "Code", "description": "Writes code"}
	cfg.Agents["coder"] = map[string]any{"provider": "main", "name": "Coder", "description": "Codes", "capabilities": []any{"code"}}
	return cfg
}

func TestReconcileIsPartialDeepAndIdempotent(t *testing.T) {
	current := validConfig()
	doc, err := ParseApply(strings.NewReader(`{"agents":{"coder":{"description":"Codes better"}}}`))
	if err != nil {
		t.Fatal(err)
	}
	once := Reconcile(current, doc, false)
	twice := Reconcile(once, doc, false)
	if !reflect.DeepEqual(once, twice) {
		t.Fatal("repeated apply changed configuration")
	}
	agent := once.Agents["coder"].(map[string]any)
	if agent["name"] != "Coder" || agent["description"] != "Codes better" {
		t.Fatalf("unexpected merged agent: %#v", agent)
	}
	if once.Providers["main"].(map[string]any)["extension"] != "keep" {
		t.Fatal("unrelated provider field was lost")
	}
}

func TestInvalidCandidateDoesNotChangeFiles(t *testing.T) {
	dir := t.TempDir()
	cfg := validConfig()
	if err := Write(dir, cfg); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(filepath.Join(dir, AgentsFile))
	doc, err := ParseApply(strings.NewReader(`{"agents":{"coder":{"provider":"missing"}}}`))
	if err != nil {
		t.Fatal(err)
	}
	candidate := Reconcile(cfg, doc, false)
	if len(Validate(candidate)) == 0 {
		t.Fatal("invalid reference passed validation")
	}
	after, _ := os.ReadFile(filepath.Join(dir, AgentsFile))
	if !bytes.Equal(before, after) {
		t.Fatal("validation mutated persistent configuration")
	}
}

func TestWriteLoadManualEquivalence(t *testing.T) {
	dir := t.TempDir()
	files := map[string]string{
		ProvidersFile:    `{"providers":{"main":{"type":"openai","model":"gpt"}}}`,
		AgentsFile:       `{"agents":{"coder":{"provider":"main","name":"Coder","description":"Codes"}}}`,
		CapabilitiesFile: `{"capabilities":{}}`,
	}
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	manual, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if problems := Validate(manual); len(problems) > 0 {
		t.Fatal(problems)
	}
	apply, err := ParseApply(strings.NewReader(`{"providers":{"main":{"type":"openai","model":"gpt"}},"agents":{"coder":{"provider":"main","name":"Coder","description":"Codes"}},"capabilities":{}}`))
	if err != nil {
		t.Fatal(err)
	}
	generated := Reconcile(Empty(), apply, false)
	if !reflect.DeepEqual(manual.Providers, generated.Providers) || !reflect.DeepEqual(manual.Agents, generated.Agents) || !reflect.DeepEqual(manual.Capabilities, generated.Capabilities) {
		t.Fatal("manual and applied configuration differ semantically")
	}
}

func TestValidationCoversAccessAndSchemaTypes(t *testing.T) {
	cfg := validConfig()
	cfg.Agents["coder"].(map[string]any)["access"] = map[string]any{"type": "command", "command": "orc", "unknown": true}
	problems := strings.Join(Validate(cfg), "\n")
	if !strings.Contains(problems, "unsupported field") {
		t.Fatalf("expected access schema error, got %s", problems)
	}
}

func TestDiscoverHarnessesAndWriteLoad(t *testing.T) {
	harnesses, doc := DiscoverHarnesses("darwin")
	if len(harnesses) != 5 {
		t.Fatalf("expected 5 canonical harnesses, got %d", len(harnesses))
	}
	for _, expectedID := range []string{"agy", "claude", "codex", "kiro", "opencode"} {
		h, exists := harnesses[expectedID].(map[string]any)
		if !exists {
			t.Fatalf("missing expected harness %q", expectedID)
		}
		if _, ok := h["command"].(string); !ok {
			t.Fatalf("harness %q missing command", expectedID)
		}
		if _, ok := h["available"].(bool); !ok {
			t.Fatalf("harness %q missing available boolean", expectedID)
		}
		platforms, ok := h["platforms"].(map[string]any)
		if !ok || platforms["darwin"] == nil || platforms["linux"] == nil {
			t.Fatalf("harness %q missing darwin/linux platforms", expectedID)
		}
	}

	if !strings.Contains(doc, "# RAPcl Discovered Harnesses") || !strings.Contains(doc, "Canonical Invocations") {
		t.Fatalf("generated harnesses.md missing expected headers: %s", doc)
	}

	dir := t.TempDir()
	cfg := validConfig()
	cfg.Harnesses = harnesses
	cfg.HasHarnesses = true

	if problems := Validate(cfg); len(problems) > 0 {
		t.Fatalf("validation failed on discovered harnesses: %v", problems)
	}

	if err := Write(dir, cfg); err != nil {
		t.Fatalf("Write failed: %v", err)
	}

	jsonPath := filepath.Join(dir, HarnessesFile)
	if _, err := os.Stat(jsonPath); err != nil {
		t.Fatalf("harnesses.json not created: %v", err)
	}

	mdPath := filepath.Join(dir, HarnessesDocFile)
	if _, err := os.Stat(mdPath); err != nil {
		t.Fatalf("harnesses.md not created: %v", err)
	}

	loaded, err := Load(dir)
	if err != nil {
		t.Fatalf("Load failed: %v", err)
	}
	if !loaded.HasHarnesses || len(loaded.Harnesses) != 5 {
		t.Fatalf("loaded harnesses mismatch: HasHarnesses=%v len=%d", loaded.HasHarnesses, len(loaded.Harnesses))
	}

	// Test invalid harness validation
	badCfg := validConfig()
	badCfg.Harnesses["bad-harness"] = map[string]any{"available": true} // missing command
	problems := Validate(badCfg)
	if len(problems) == 0 {
		t.Fatal("expected validation error for harness missing command")
	}
}

// variantsConfig is a valid configuration whose Agent "todd" declares Agent
// variants over two providers.
func variantsConfig() Config {
	cfg := Empty()
	cfg.Providers["local-ollama"] = map[string]any{
		"type": "openai-compatible", "model": "qwen",
		"variants": map[string]any{"high": map[string]any{"model": "qwen-high"}, "big": map[string]any{"model": "qwen-big"}},
	}
	cfg.Providers["antigravity"] = map[string]any{
		"type": "google", "model": "gemini-neon",
		"variants": map[string]any{"high": map[string]any{"model": "gemini-neon-high"}},
	}
	cfg.Agents["todd"] = map[string]any{
		"provider": "local-ollama", "name": "Todd", "description": "Tests",
		"access": map[string]any{"type": "command", "command": "codex"},
		"variants": map[string]any{
			"agy-neon": map[string]any{
				"provider": "antigravity", "providerVariant": "high",
				"access": map[string]any{"type": "command", "command": "agy"},
			},
			"big-model": map[string]any{"providerVariant": "big"},
			"same":      map[string]any{},
		},
	}
	return cfg
}

func toddVariants(cfg Config) map[string]any {
	return cfg.Agents["todd"].(map[string]any)["variants"].(map[string]any)
}

func TestAgentVariantsValidate(t *testing.T) {
	if problems := Validate(variantsConfig()); len(problems) != 0 {
		t.Fatalf("valid Agent variants were rejected: %v", problems)
	}
}

func TestAgentVariantsSurviveWriteAndLoad(t *testing.T) {
	dir := t.TempDir()
	cfg := variantsConfig()
	if err := Write(dir, cfg); err != nil {
		t.Fatal(err)
	}
	loaded, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if problems := Validate(loaded); len(problems) != 0 {
		t.Fatalf("loaded Agent variants were rejected: %v", problems)
	}
	if !reflect.DeepEqual(toddVariants(cfg), toddVariants(loaded)) {
		t.Fatalf("Agent variants changed in a write/load cycle: %#v", toddVariants(loaded))
	}
}

func TestAgentVariantsRejectInvalidDeclarations(t *testing.T) {
	cases := map[string]struct {
		mutate func(cfg Config)
		want   string
	}{
		"variants not an object": {
			func(cfg Config) { cfg.Agents["todd"].(map[string]any)["variants"] = "agy-neon" },
			`Agent "todd" field "variants" must be an object`,
		},
		"variant id not kebab-case": {
			func(cfg Config) { toddVariants(cfg)["Agy_Neon"] = map[string]any{} },
			`Variant "Agy_Neon" on agent "todd" has an invalid identifier; expected kebab-case`,
		},
		"variant not an object": {
			func(cfg Config) { toddVariants(cfg)["flat"] = "antigravity" },
			`Variant "flat" on agent "todd" must be an object`,
		},
		"unknown key": {
			func(cfg Config) { toddVariants(cfg)["typo"] = map[string]any{"acess": map[string]any{}} },
			`Variant "typo" on agent "todd" has unsupported field "acess"`,
		},
		"persona field": {
			func(cfg Config) {
				toddVariants(cfg)["persona"] = map[string]any{"instructions": "Act as someone else."}
			},
			`Variant "persona" on agent "todd" has unsupported field "instructions"`,
		},
		"nested variants": {
			func(cfg Config) { toddVariants(cfg)["nested"] = map[string]any{"variants": map[string]any{}} },
			`Variant "nested" on agent "todd" illegally defines nested "variants"`,
		},
		"provider not a string": {
			func(cfg Config) { toddVariants(cfg)["bad"] = map[string]any{"provider": json.Number("1")} },
			`Variant "bad" on agent "todd" field "provider" must be a non-empty string`,
		},
		"provider not kebab-case": {
			func(cfg Config) { toddVariants(cfg)["bad"] = map[string]any{"provider": "Not Kebab"} },
			`Variant "bad" on agent "todd" field "provider" has an invalid identifier; expected kebab-case`,
		},
		"unknown provider": {
			func(cfg Config) { toddVariants(cfg)["bad"] = map[string]any{"provider": "missing"} },
			`Variant "bad" on agent "todd" references unknown Provider "missing"`,
		},
		"providerVariant not kebab-case": {
			func(cfg Config) { toddVariants(cfg)["bad"] = map[string]any{"providerVariant": "No Good"} },
			`Variant "bad" on agent "todd" field "providerVariant" has an invalid identifier; expected kebab-case`,
		},
		"providerVariant missing in the agent provider": {
			func(cfg Config) { toddVariants(cfg)["bad"] = map[string]any{"providerVariant": "ultra"} },
			`Variant "bad" on agent "todd" references unknown Variant "ultra" on provider "local-ollama"`,
		},
		"providerVariant looked up in the variant provider": {
			// "big" exists on the Agent's provider but not on the variant's own.
			func(cfg Config) {
				toddVariants(cfg)["bad"] = map[string]any{"provider": "antigravity", "providerVariant": "big"}
			},
			`Variant "bad" on agent "todd" references unknown Variant "big" on provider "antigravity"`,
		},
		"invalid access": {
			func(cfg Config) {
				toddVariants(cfg)["bad"] = map[string]any{"access": map[string]any{"type": "command"}}
			},
			`Variant "bad" on agent "todd" access is missing required non-empty string field "command"`,
		},
		"unsupported access field": {
			func(cfg Config) {
				toddVariants(cfg)["bad"] = map[string]any{"access": map[string]any{"type": "command", "command": "agy", "pid": json.Number("1")}}
			},
			`Variant "bad" on agent "todd" access has unsupported field "pid"`,
		},
	}
	for name, tc := range cases {
		cfg := variantsConfig()
		tc.mutate(cfg)
		problems := Validate(cfg)
		found := false
		for _, problem := range problems {
			if problem == tc.want {
				found = true
			}
		}
		if !found {
			t.Errorf("%s: want problem %q, got %v", name, tc.want, problems)
		}
		if len(problems) != 1 {
			t.Errorf("%s: want exactly one problem, got %v", name, problems)
		}
	}
}

func TestAgentVariantProviderVariantIsNotCheckedAgainstAnUnknownProvider(t *testing.T) {
	cfg := variantsConfig()
	toddVariants(cfg)["bad"] = map[string]any{"provider": "missing", "providerVariant": "high"}
	problems := Validate(cfg)
	if len(problems) != 1 || !strings.Contains(problems[0], `references unknown Provider "missing"`) {
		t.Fatalf("want only the unknown Provider problem, got %v", problems)
	}
}

func TestAgentStillCannotDefineExtends(t *testing.T) {
	cfg := variantsConfig()
	cfg.Agents["todd"].(map[string]any)["extends"] = "coder"
	problems := strings.Join(Validate(cfg), "\n")
	if !strings.Contains(problems, `Agent "todd" illegally defines "extends"`) {
		t.Fatalf("expected the extends problem, got %s", problems)
	}
}
