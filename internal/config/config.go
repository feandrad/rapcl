package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
)

const (
	ProvidersFile    = "providers.json"
	AgentsFile       = "agents.json"
	CapabilitiesFile = "capabilities.json"
	ModelsFile       = "models.local.json"
	HarnessesFile    = "harnesses.json"
	HarnessesDocFile = "harnesses.md"
)

var idPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// Config is the in-memory form of RAPCL's canonical JSON maps. Values are
// intentionally untyped so extensions allowed by the canonical schemas survive
// a load/edit/write cycle unchanged.
type Config struct {
	Providers    map[string]any
	Agents       map[string]any
	Capabilities map[string]any
	Models       map[string]any
	Harnesses    map[string]any
	Schemas      map[string]string
	HasModels    bool
	HasHarnesses bool
}

type ApplyDocument struct {
	Providers    map[string]any
	Agents       map[string]any
	Capabilities map[string]any
	Models       map[string]any
	Harnesses    map[string]any
	Sections     map[string]bool
}

func Empty() Config {
	return Config{
		Providers: map[string]any{}, Agents: map[string]any{},
		Capabilities: map[string]any{}, Models: map[string]any{},
		Harnesses: map[string]any{},
		Schemas:   map[string]string{},
	}
}

func Exists(dir string) bool {
	for _, name := range []string{ProvidersFile, AgentsFile, CapabilitiesFile, ModelsFile, HarnessesFile} {
		if info, err := os.Stat(filepath.Join(dir, name)); err == nil && info.Mode().IsRegular() {
			return true
		}
	}
	return false
}

func Load(dir string) (Config, error) {
	cfg := Empty()
	files := []struct {
		name string
		key  string
		dest *map[string]any
	}{
		{ProvidersFile, "providers", &cfg.Providers},
		{AgentsFile, "agents", &cfg.Agents},
		{CapabilitiesFile, "capabilities", &cfg.Capabilities},
		{ModelsFile, "models", &cfg.Models},
		{HarnessesFile, "harnesses", &cfg.Harnesses},
	}
	for _, file := range files {
		path := filepath.Join(dir, file.name)
		data, err := os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return Config{}, fmt.Errorf("read %s: %w", path, err)
		}
		var doc map[string]any
		if err := decodeJSON(data, &doc); err != nil {
			return Config{}, fmt.Errorf("parse %s: %w", path, err)
		}
		for key := range doc {
			if key != file.key && key != "$schema" {
				return Config{}, fmt.Errorf("%s: unsupported top-level field %q", path, key)
			}
		}
		raw, ok := doc[file.key]
		if !ok {
			return Config{}, fmt.Errorf("%s: missing required top-level field %q", path, file.key)
		}
		items, ok := raw.(map[string]any)
		if !ok {
			return Config{}, fmt.Errorf("%s: field %q must be an object", path, file.key)
		}
		*file.dest = items
		if schema, ok := doc["$schema"]; ok {
			value, ok := schema.(string)
			if !ok {
				return Config{}, fmt.Errorf("%s: $schema must be a string", path)
			}
			cfg.Schemas[file.name] = value
		}
		if file.name == ModelsFile {
			cfg.HasModels = true
		}
		if file.name == HarnessesFile {
			cfg.HasHarnesses = true
		}
	}
	return cfg, nil
}

func ParseApply(r io.Reader) (ApplyDocument, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return ApplyDocument{}, err
	}
	var raw map[string]any
	if err := decodeJSON(data, &raw); err != nil {
		return ApplyDocument{}, err
	}
	doc := ApplyDocument{Sections: map[string]bool{}}
	fields := []struct {
		name string
		dest *map[string]any
	}{
		{"providers", &doc.Providers},
		{"agents", &doc.Agents},
		{"capabilities", &doc.Capabilities},
		{"models", &doc.Models},
		{"harnesses", &doc.Harnesses},
	}
	known := map[string]bool{}
	for _, field := range fields {
		known[field.name] = true
		value, ok := raw[field.name]
		if !ok {
			continue
		}
		items, ok := value.(map[string]any)
		if !ok {
			return ApplyDocument{}, fmt.Errorf("apply field %q must be an object", field.name)
		}
		*field.dest = items
		doc.Sections[field.name] = true
	}
	for key := range raw {
		if !known[key] {
			return ApplyDocument{}, fmt.Errorf("unsupported apply field %q", key)
		}
	}
	if len(doc.Sections) == 0 {
		return ApplyDocument{}, errors.New("apply document must define at least one of providers, agents, capabilities, models, or harnesses")
	}
	return doc, nil
}

func Reconcile(current Config, doc ApplyDocument, replace bool) Config {
	next := cloneConfig(current)
	if replace {
		next = Empty()
	}
	sections := []struct {
		name string
		src  map[string]any
		dest *map[string]any
	}{
		{"providers", doc.Providers, &next.Providers},
		{"agents", doc.Agents, &next.Agents},
		{"capabilities", doc.Capabilities, &next.Capabilities},
		{"models", doc.Models, &next.Models},
		{"harnesses", doc.Harnesses, &next.Harnesses},
	}
	for _, section := range sections {
		if !doc.Sections[section.name] {
			continue
		}
		if replace {
			*section.dest = cloneMap(section.src)
		} else {
			*section.dest = deepMerge(*section.dest, section.src)
		}
		if section.name == "models" {
			next.HasModels = true
		}
		if section.name == "harnesses" {
			next.HasHarnesses = true
		}
	}
	return next
}

// MergeEntry updates one named definition using RAPCL's object merge rules.
// Existing extension fields are preserved; arrays and scalar values are replaced.
func MergeEntry(entries map[string]any, id string, definition map[string]any) {
	if current, ok := entries[id].(map[string]any); ok {
		entries[id] = deepMerge(current, definition)
		return
	}
	entries[id] = cloneMap(definition)
}

func Validate(cfg Config) []string {
	var problems []string
	for id, value := range cfg.Providers {
		prefix := fmt.Sprintf("Provider %q", id)
		validateID(id, prefix, &problems)
		obj, ok := object(value, prefix, &problems)
		if !ok {
			continue
		}
		requireString(obj, "type", prefix, &problems)
		requireString(obj, "model", prefix, &problems)
		optionalString(obj, "baseUrl", prefix, &problems)
		optionalString(obj, "apiKey", prefix, &problems)
		if raw, exists := obj["baseUrl"]; exists {
			if text, ok := raw.(string); ok {
				parsed, err := url.ParseRequestURI(text)
				if err != nil || parsed.Scheme == "" {
					problems = append(problems, prefix+` field "baseUrl" must be an absolute URI`)
				}
			}
		}
		optionalNonNegativeInt(obj, "timeout", prefix, &problems)
		optionalStringMap(obj, "headers", prefix, &problems)
		if value, exists := obj["variants"]; exists {
			variants, ok := value.(map[string]any)
			if !ok {
				problems = append(problems, prefix+` field "variants" must be an object`)
				continue
			}
			for variantID, variantValue := range variants {
				vp := fmt.Sprintf("Variant %q on provider %q", variantID, id)
				validateID(variantID, vp, &problems)
				variant, ok := object(variantValue, vp, &problems)
				if !ok {
					continue
				}
				if _, nested := variant["variants"]; nested {
					problems = append(problems, vp+` illegally defines nested "variants"`)
				}
				if raw, exists := variant["model"]; exists {
					if text, ok := raw.(string); !ok || strings.TrimSpace(text) == "" {
						problems = append(problems, vp+` field "model" must be a non-empty string`)
					}
				}
				optionalNonNegativeInt(variant, "timeout", vp, &problems)
				optionalStringMap(variant, "headers", vp, &problems)
			}
		}
	}
	for id, value := range cfg.Capabilities {
		prefix := fmt.Sprintf("Capability %q", id)
		validateID(id, prefix, &problems)
		obj, ok := object(value, prefix, &problems)
		if !ok {
			continue
		}
		requireString(obj, "name", prefix, &problems)
		requireString(obj, "description", prefix, &problems)
		for _, forbidden := range []string{"extends", "variants"} {
			if _, exists := obj[forbidden]; exists {
				problems = append(problems, fmt.Sprintf(`%s illegally defines %q`, prefix, forbidden))
			}
		}
	}
	for id, value := range cfg.Agents {
		prefix := fmt.Sprintf("Agent %q", id)
		validateID(id, prefix, &problems)
		obj, ok := object(value, prefix, &problems)
		if !ok {
			continue
		}
		provider, providerOK := requireString(obj, "provider", prefix, &problems)
		requireString(obj, "name", prefix, &problems)
		requireString(obj, "description", prefix, &problems)
		if providerOK {
			validateID(provider, prefix+` field "provider"`, &problems)
			if _, exists := cfg.Providers[provider]; !exists {
				problems = append(problems, fmt.Sprintf(`Agent %q references unknown Provider %q`, id, provider))
			}
		}
		if _, exists := obj["extends"]; exists {
			problems = append(problems, fmt.Sprintf(`%s illegally defines %q`, prefix, "extends"))
		}
		if variants, exists := obj["variants"]; exists {
			agentProvider := ""
			if providerOK {
				agentProvider = provider
			}
			validateAgentVariants(cfg, id, agentProvider, variants, &problems)
		}
		optionalString(obj, "instructions", prefix, &problems)
		for _, key := range []string{"tools", "skills"} {
			if raw, exists := obj[key]; exists {
				if _, ok := raw.([]any); !ok {
					problems = append(problems, fmt.Sprintf(`%s field %q must be an array`, prefix, key))
				}
			}
		}
		if raw, exists := obj["permissions"]; exists {
			if _, ok := raw.(map[string]any); !ok {
				problems = append(problems, prefix+` field "permissions" must be an object`)
			}
		}
		if caps, exists := obj["capabilities"]; exists {
			items, ok := caps.([]any)
			if !ok {
				problems = append(problems, prefix+` field "capabilities" must be an array`)
			} else {
				seen := map[string]bool{}
				for _, item := range items {
					capID, ok := item.(string)
					if !ok || !idPattern.MatchString(capID) {
						problems = append(problems, prefix+` has an invalid capability identifier`)
						continue
					}
					if seen[capID] {
						problems = append(problems, fmt.Sprintf(`%s repeats Capability %q`, prefix, capID))
					}
					seen[capID] = true
					if _, exists := cfg.Capabilities[capID]; !exists {
						problems = append(problems, fmt.Sprintf(`Agent %q references unknown Capability %q`, id, capID))
					}
				}
			}
		}
		if access, exists := obj["access"]; exists {
			validateAccess(fmt.Sprintf("Agent %q access", id), access, &problems)
		}
	}
	for id, value := range cfg.Models {
		prefix := fmt.Sprintf("Model %q", id)
		if strings.TrimSpace(id) == "" {
			problems = append(problems, "Model identifier must not be empty")
		}
		obj, ok := object(value, prefix, &problems)
		if !ok {
			continue
		}
		for _, key := range []string{"name", "doc"} {
			optionalString(obj, key, prefix, &problems)
		}
		for _, key := range []string{"reasoning", "tool_call", "attachment", "structured_output"} {
			if raw, exists := obj[key]; exists {
				if _, ok := raw.(bool); !ok {
					problems = append(problems, fmt.Sprintf(`%s field %q must be a boolean`, prefix, key))
				}
			}
		}
		for _, key := range []string{"contextWindow", "maxOutputTokens"} {
			optionalPositiveInt(obj, key, prefix, &problems)
		}
		if raw, exists := obj["doc"]; exists {
			if text, ok := raw.(string); ok {
				parsed, err := url.ParseRequestURI(text)
				if err != nil || parsed.Scheme == "" {
					problems = append(problems, prefix+` field "doc" must be an absolute URI`)
				}
			}
		}
	}
	for id, value := range cfg.Harnesses {
		prefix := fmt.Sprintf("Harness %q", id)
		validateID(id, prefix, &problems)
		obj, ok := object(value, prefix, &problems)
		if !ok {
			continue
		}
		requireString(obj, "command", prefix, &problems)
		optionalString(obj, "name", prefix, &problems)
		optionalString(obj, "description", prefix, &problems)
		optionalString(obj, "path", prefix, &problems)
		if raw, exists := obj["available"]; exists {
			if _, ok := raw.(bool); !ok {
				problems = append(problems, prefix+` field "available" must be a boolean`)
			}
		}
		if raw, exists := obj["platforms"]; exists {
			if _, ok := raw.(map[string]any); !ok {
				problems = append(problems, prefix+` field "platforms" must be an object`)
			}
		}
		if raw, exists := obj["call"]; exists {
			if _, ok := raw.(map[string]any); !ok {
				problems = append(problems, prefix+` field "call" must be an object`)
			}
		}
	}
	sort.Strings(problems)
	return problems
}

func Write(dir string, cfg Config) error {
	if problems := Validate(cfg); len(problems) != 0 {
		return errors.New(strings.Join(problems, "; "))
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create configuration directory: %w", err)
	}
	files := []struct {
		name, key string
		value     map[string]any
	}{
		{ProvidersFile, "providers", cfg.Providers}, {AgentsFile, "agents", cfg.Agents}, {CapabilitiesFile, "capabilities", cfg.Capabilities},
	}
	if cfg.HasModels || len(cfg.Models) > 0 {
		files = append(files, struct {
			name, key string
			value     map[string]any
		}{ModelsFile, "models", cfg.Models})
	}
	if cfg.HasHarnesses || len(cfg.Harnesses) > 0 {
		files = append(files, struct {
			name, key string
			value     map[string]any
		}{HarnessesFile, "harnesses", cfg.Harnesses})
	}
	staged := make([]stagedFile, 0, len(files))
	cleanup := func() {
		for _, file := range staged {
			_ = os.Remove(file.temp)
			_ = os.Remove(file.backup)
		}
	}
	for _, file := range files {
		doc := map[string]any{file.key: file.value}
		if schema := cfg.Schemas[file.name]; schema != "" {
			doc["$schema"] = schema
		}
		data, err := json.MarshalIndent(doc, "", "  ")
		if err != nil {
			cleanup()
			return fmt.Errorf("encode %s: %w", file.name, err)
		}
		data = append(data, '\n')
		tmp, err := os.CreateTemp(dir, "."+file.name+".*.tmp")
		if err != nil {
			cleanup()
			return fmt.Errorf("stage %s: %w", file.name, err)
		}
		tempName := tmp.Name()
		if err = tmp.Chmod(0o600); err == nil {
			_, err = tmp.Write(data)
		}
		if err == nil {
			err = tmp.Sync()
		}
		closeErr := tmp.Close()
		if err == nil {
			err = closeErr
		}
		if err != nil {
			_ = os.Remove(tempName)
			cleanup()
			return fmt.Errorf("stage %s: %w", file.name, err)
		}
		final := filepath.Join(dir, file.name)
		_, statErr := os.Stat(final)
		staged = append(staged, stagedFile{final: final, temp: tempName, backup: tempName + ".bak", hadOriginal: statErr == nil})
	}
	for i := range staged {
		file := &staged[i]
		if file.hadOriginal {
			if err := os.Rename(file.final, file.backup); err != nil {
				rollback(staged)
				return fmt.Errorf("prepare replacement of %s: %w", file.final, err)
			}
		}
		if err := os.Rename(file.temp, file.final); err != nil {
			rollback(staged)
			return fmt.Errorf("install %s: %w", file.final, err)
		}
		file.installed = true
	}
	cleanup()
	if handle, err := os.Open(dir); err == nil {
		_ = handle.Sync()
		_ = handle.Close()
	}
	if cfg.HasHarnesses || len(cfg.Harnesses) > 0 {
		doc := GenerateHarnessesDoc(cfg.Harnesses, runtime.GOOS)
		_ = os.WriteFile(filepath.Join(dir, HarnessesDocFile), []byte(doc), 0o644)
	}
	return nil
}

func rollback(files []stagedFile) {
	for i := len(files) - 1; i >= 0; i-- {
		file := files[i]
		if file.installed {
			_ = os.Remove(file.final)
		}
		if file.hadOriginal {
			_ = os.Rename(file.backup, file.final)
		}
		_ = os.Remove(file.temp)
	}
}

// stagedFile is repeated here as a package-level alias for rollback.
type stagedFile struct {
	final, temp, backup    string
	hadOriginal, installed bool
}

func decodeJSON(data []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("multiple JSON values are not allowed")
		}
		return err
	}
	return nil
}

func cloneConfig(cfg Config) Config {
	return Config{
		Providers:    cloneMap(cfg.Providers),
		Agents:       cloneMap(cfg.Agents),
		Capabilities: cloneMap(cfg.Capabilities),
		Models:       cloneMap(cfg.Models),
		Harnesses:    cloneMap(cfg.Harnesses),
		Schemas:      cloneStringMap(cfg.Schemas),
		HasModels:    cfg.HasModels,
		HasHarnesses: cfg.HasHarnesses,
	}
}

type HarnessSpec struct {
	ID          string
	Name        string
	Description string
	Command     string
	AltCommands []string
	Platforms   map[string]map[string]any
}

func CanonicalHarnessSpecs() []HarnessSpec {
	return []HarnessSpec{
		{
			ID:          "agy",
			Name:        "Antigravity CLI",
			Description: "Google Antigravity CLI agent harness",
			Command:     "agy",
			Platforms: map[string]map[string]any{
				"darwin": {
					"command": "caffeinate",
					"args": []any{
						"-i", "agy", "--dangerously-skip-permissions", "--effort", "high",
						"--print-timeout", "30m", "-p", "/$SKILL \"$PROMPT_FILE\"",
					},
					"template": `caffeinate -i agy --dangerously-skip-permissions --effort high --print-timeout 30m -p "/$SKILL \"$PROMPT_FILE\""`,
				},
				"linux": {
					"command": "agy",
					"args": []any{
						"--dangerously-skip-permissions", "--effort", "high",
						"--print-timeout", "30m", "-p", "/$SKILL \"$PROMPT_FILE\"",
					},
					"template": `agy --dangerously-skip-permissions --effort high --print-timeout 30m -p "/$SKILL \"$PROMPT_FILE\""`,
				},
			},
		},
		{
			ID:          "claude",
			Name:        "Claude Code CLI",
			Description: "Anthropic Claude Code CLI harness",
			Command:     "claude",
			Platforms: map[string]map[string]any{
				"darwin": {
					"command": "caffeinate",
					"args": []any{
						"-i", "claude", "--dangerously-skip-permissions", "--effort", "high",
						"-p", "/$SKILL \"$PROMPT_FILE\"",
					},
					"template": `caffeinate -i claude --dangerously-skip-permissions --effort high -p "/$SKILL \"$PROMPT_FILE\""`,
				},
				"linux": {
					"command": "claude",
					"args": []any{
						"--dangerously-skip-permissions", "--effort", "high",
						"-p", "/$SKILL \"$PROMPT_FILE\"",
					},
					"template": `claude --dangerously-skip-permissions --effort high -p "/$SKILL \"$PROMPT_FILE\""`,
				},
			},
		},
		{
			ID:          "codex",
			Name:        "Codex CLI",
			Description: "OpenAI Codex CLI harness",
			Command:     "codex",
			Platforms: map[string]map[string]any{
				"darwin": {
					"command": "caffeinate",
					"args": []any{
						"-i", "codex", "--dangerously-bypass-approvals-and-sandbox", "--no-daemon",
						"exec", `\$$SKILL "$PROMPT_FILE"`,
					},
					"template": `caffeinate -i codex --dangerously-bypass-approvals-and-sandbox --no-daemon exec "\$$SKILL \"$PROMPT_FILE\""`,
				},
				"linux": {
					"command": "codex",
					"args": []any{
						"--dangerously-bypass-approvals-and-sandbox", "--no-daemon",
						"exec", `\$$SKILL "$PROMPT_FILE"`,
					},
					"template": `codex --dangerously-bypass-approvals-and-sandbox --no-daemon exec "\$$SKILL \"$PROMPT_FILE\""`,
				},
			},
		},
		{
			ID:          "kiro",
			Name:        "Kiro CLI",
			Description: "AWS Kiro CLI agent chat harness",
			Command:     "kiro-cli",
			AltCommands: []string{"kiro"},
			Platforms: map[string]map[string]any{
				"darwin": {
					"command": "caffeinate",
					"args": []any{
						"-i", "kiro-cli", "chat", "--trust-all-tools", "--no-interactive",
						"--effort", "high", `/$SKILL "$PROMPT_FILE"`,
					},
					"template": `caffeinate -i kiro-cli chat --trust-all-tools --no-interactive --effort high "/$SKILL \"$PROMPT_FILE\""`,
				},
				"linux": {
					"command": "kiro-cli",
					"args": []any{
						"chat", "--trust-all-tools", "--no-interactive",
						"--effort", "high", `/$SKILL "$PROMPT_FILE"`,
					},
					"template": `kiro-cli chat --trust-all-tools --no-interactive --effort high "/$SKILL \"$PROMPT_FILE\""`,
				},
			},
		},
		{
			ID:          "opencode",
			Name:        "OpenCode CLI",
			Description: "OpenCode autonomous agent execution harness",
			Command:     "opencode",
			Platforms: map[string]map[string]any{
				"darwin": {
					"command": "caffeinate",
					"args": []any{
						"-i", "opencode", "run", "--auto", "--variant", "high",
						"--command", "$SKILL", "$PROMPT_FILE",
					},
					"template": `caffeinate -i opencode run --auto --variant high --command "$SKILL" "$PROMPT_FILE"`,
				},
				"linux": {
					"command": "opencode",
					"args": []any{
						"run", "--auto", "--variant", "high",
						"--command", "$SKILL", "$PROMPT_FILE",
					},
					"template": `opencode run --auto --variant high --command "$SKILL" "$PROMPT_FILE"`,
				},
			},
		},
	}
}

func DiscoverHarnesses(goos string) (map[string]any, string) {
	if goos == "" {
		goos = runtime.GOOS
	}
	specs := CanonicalHarnessSpecs()
	harnesses := make(map[string]any, len(specs))

	for _, spec := range specs {
		cmdToUse := spec.Command
		resolvedPath, err := exec.LookPath(cmdToUse)
		available := (err == nil)
		if !available {
			for _, alt := range spec.AltCommands {
				if altPath, altErr := exec.LookPath(alt); altErr == nil {
					cmdToUse = alt
					resolvedPath = altPath
					available = true
					break
				}
			}
		}

		platforms := make(map[string]any, len(spec.Platforms))
		for pName, pCall := range spec.Platforms {
			platforms[pName] = cloneMap(pCall)
		}

		entry := map[string]any{
			"name":        spec.Name,
			"description": spec.Description,
			"command":     cmdToUse,
			"available":   available,
			"platforms":   platforms,
		}
		if available && resolvedPath != "" {
			entry["path"] = resolvedPath
		}

		targetPlatform := "linux"
		if goos == "darwin" {
			targetPlatform = "darwin"
		}
		if call, ok := spec.Platforms[targetPlatform]; ok {
			entry["call"] = cloneMap(call)
		}

		harnesses[spec.ID] = entry
	}

	doc := GenerateHarnessesDoc(harnesses, goos)
	return harnesses, doc
}

func GenerateHarnessesDoc(harnesses map[string]any, goos string) string {
	if goos == "" {
		goos = runtime.GOOS
	}
	var sb strings.Builder
	sb.WriteString("# RAPcl Discovered Harnesses\n\n")
	sb.WriteString("This file documents the AI execution harnesses registered for this environment.\n")
	sb.WriteString("Consuming applications (such as ORC, Hive Worker, or custom scripts) can discover available harnesses from `harnesses.json` or this document.\n\n")
	fmt.Fprintf(&sb, "## Status on Current Host (`%s`)\n\n", goos)
	sb.WriteString("| Harness | Command | Status | Path |\n")
	sb.WriteString("|---|---|---|---|\n")

	keys := make([]string, 0, len(harnesses))
	for k := range harnesses {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, k := range keys {
		h, ok := harnesses[k].(map[string]any)
		if !ok {
			continue
		}
		cmd, _ := h["command"].(string)
		status := "Missing"
		if av, _ := h["available"].(bool); av {
			status = "Available"
		}
		p, _ := h["path"].(string)
		if p == "" {
			p = "*(not found on PATH)*"
		}
		fmt.Fprintf(&sb, "| `%s` | `%s` | %s | `%s` |\n", k, cmd, status, p)
	}

	sb.WriteString("\n## Canonical Invocations\n\n")
	specs := CanonicalHarnessSpecs()
	for i, spec := range specs {
		fmt.Fprintf(&sb, "### %d. `%s`\n", i+1, spec.ID)
		if darwinCall, ok := spec.Platforms["darwin"]; ok {
			sb.WriteString("- **MAC**:\n  ```bash\n  ")
			sb.WriteString(darwinCall["template"].(string))
			sb.WriteString("\n  ```\n")
		}
		if linuxCall, ok := spec.Platforms["linux"]; ok {
			sb.WriteString("- **Linux**:\n  ```bash\n  ")
			sb.WriteString(linuxCall["template"].(string))
			sb.WriteString("\n  ```\n\n")
		}
	}

	return sb.String()
}
func cloneStringMap(in map[string]string) map[string]string {
	out := map[string]string{}
	for k, v := range in {
		out[k] = v
	}
	return out
}
func cloneMap(in map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range in {
		out[k] = clone(v)
	}
	return out
}
func clone(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		return cloneMap(typed)
	case []any:
		out := make([]any, len(typed))
		for i, v := range typed {
			out[i] = clone(v)
		}
		return out
	default:
		return value
	}
}
func deepMerge(target, source map[string]any) map[string]any {
	out := cloneMap(target)
	for key, value := range source {
		if sm, ok := value.(map[string]any); ok {
			if tm, ok := out[key].(map[string]any); ok {
				out[key] = deepMerge(tm, sm)
				continue
			}
		}
		out[key] = clone(value)
	}
	return out
}

func validateID(id, prefix string, problems *[]string) {
	if !idPattern.MatchString(id) {
		*problems = append(*problems, prefix+" has an invalid identifier; expected kebab-case")
	}
}
func object(value any, prefix string, problems *[]string) (map[string]any, bool) {
	obj, ok := value.(map[string]any)
	if !ok {
		*problems = append(*problems, prefix+" must be an object")
	}
	return obj, ok
}
func requireString(obj map[string]any, key, prefix string, problems *[]string) (string, bool) {
	raw, exists := obj[key]
	value, ok := raw.(string)
	if !exists || !ok || strings.TrimSpace(value) == "" {
		*problems = append(*problems, fmt.Sprintf(`%s is missing required non-empty string field %q`, prefix, key))
		return "", false
	}
	return value, true
}
func optionalString(obj map[string]any, key, prefix string, problems *[]string) {
	if raw, exists := obj[key]; exists {
		if _, ok := raw.(string); !ok {
			*problems = append(*problems, fmt.Sprintf(`%s field %q must be a string`, prefix, key))
		}
	}
}
func integer(raw any) (int64, bool) {
	number, ok := raw.(json.Number)
	if !ok {
		return 0, false
	}
	value, err := number.Int64()
	return value, err == nil
}
func optionalNonNegativeInt(obj map[string]any, key, prefix string, problems *[]string) {
	if raw, exists := obj[key]; exists {
		value, ok := integer(raw)
		if !ok || value < 0 {
			*problems = append(*problems, fmt.Sprintf(`%s field %q must be a non-negative integer`, prefix, key))
		}
	}
}
func optionalPositiveInt(obj map[string]any, key, prefix string, problems *[]string) {
	if raw, exists := obj[key]; exists {
		value, ok := integer(raw)
		if !ok || value < 1 {
			*problems = append(*problems, fmt.Sprintf(`%s field %q must be a positive integer`, prefix, key))
		}
	}
}
func optionalStringMap(obj map[string]any, key, prefix string, problems *[]string) {
	if raw, exists := obj[key]; exists {
		values, ok := raw.(map[string]any)
		if !ok {
			*problems = append(*problems, fmt.Sprintf(`%s field %q must be an object`, prefix, key))
			return
		}
		for _, value := range values {
			if _, ok := value.(string); !ok {
				*problems = append(*problems, fmt.Sprintf(`%s field %q values must be strings`, prefix, key))
				return
			}
		}
	}
}

// agentVariantFields are the only fields an Agent variant may define. An Agent
// variant swaps the engine (provider, provider variant, and access, hence the
// harness); the persona is always inherited from the Agent.
var agentVariantFields = map[string]bool{"provider": true, "providerVariant": true, "access": true}

// validateAgentVariants checks the "variants" map of one Agent. agentProvider
// is the Agent's own provider ID, or "" when that field is itself invalid.
func validateAgentVariants(cfg Config, agentID, agentProvider string, value any, problems *[]string) {
	variants, ok := value.(map[string]any)
	if !ok {
		*problems = append(*problems, fmt.Sprintf(`Agent %q field "variants" must be an object`, agentID))
		return
	}
	for variantID, variantValue := range variants {
		vp := fmt.Sprintf("Variant %q on agent %q", variantID, agentID)
		validateID(variantID, vp, problems)
		variant, ok := object(variantValue, vp, problems)
		if !ok {
			continue
		}
		for key := range variant {
			switch {
			case key == "variants":
				*problems = append(*problems, vp+` illegally defines nested "variants"`)
			case !agentVariantFields[key]:
				*problems = append(*problems, fmt.Sprintf(`%s has unsupported field %q`, vp, key))
			}
		}
		// The provider variant is looked up in the provider this Agent variant
		// resolves to: its own "provider", else the Agent's.
		engineProvider := agentProvider
		if raw, exists := variant["provider"]; exists {
			engineProvider = ""
			if text, ok := kebabField(raw, "provider", vp, problems); ok {
				if _, known := cfg.Providers[text]; known {
					engineProvider = text
				} else {
					*problems = append(*problems, fmt.Sprintf(`%s references unknown Provider %q`, vp, text))
				}
			}
		}
		if raw, exists := variant["providerVariant"]; exists {
			if text, ok := kebabField(raw, "providerVariant", vp, problems); ok && engineProvider != "" {
				if !providerHasVariant(cfg.Providers[engineProvider], text) {
					*problems = append(*problems, fmt.Sprintf(`%s references unknown Variant %q on provider %q`, vp, text, engineProvider))
				}
			}
		}
		if access, exists := variant["access"]; exists {
			validateAccess(vp+" access", access, problems)
		}
	}
}

// kebabField reports whether an Agent variant field holds a kebab-case
// identifier, recording a problem when it does not.
func kebabField(raw any, key, prefix string, problems *[]string) (string, bool) {
	text, ok := raw.(string)
	if !ok || strings.TrimSpace(text) == "" {
		*problems = append(*problems, fmt.Sprintf(`%s field %q must be a non-empty string`, prefix, key))
		return "", false
	}
	if !idPattern.MatchString(text) {
		*problems = append(*problems, fmt.Sprintf(`%s field %q has an invalid identifier; expected kebab-case`, prefix, key))
		return "", false
	}
	return text, true
}

func providerHasVariant(provider any, variantID string) bool {
	obj, ok := provider.(map[string]any)
	if !ok {
		return false
	}
	variants, ok := obj["variants"].(map[string]any)
	if !ok {
		return false
	}
	_, exists := variants[variantID]
	return exists
}

// validateAccess checks one access definition. prefix names its owner, such as
// `Agent "x" access` or `Variant "v" on agent "x" access`.
func validateAccess(prefix string, value any, problems *[]string) {
	access, ok := object(value, prefix, problems)
	if !ok {
		return
	}
	kind, ok := requireString(access, "type", prefix, problems)
	if !ok {
		return
	}
	allowed := map[string]map[string]bool{
		"command": {"type": true, "command": true, "args": true}, "http": {"type": true, "endpoint": true},
		"socket": {"type": true, "path": true}, "custom": {"type": true, "adapter": true, "config": true},
	}
	fields, valid := allowed[kind]
	if !valid {
		*problems = append(*problems, prefix+` field "type" must be one of command, http, socket, custom`)
		return
	}
	for key := range access {
		if !fields[key] {
			*problems = append(*problems, fmt.Sprintf(`%s has unsupported field %q`, prefix, key))
		}
	}
	switch kind {
	case "command":
		requireString(access, "command", prefix, problems)
		if raw, exists := access["args"]; exists {
			values, ok := raw.([]any)
			if !ok {
				*problems = append(*problems, prefix+` field "args" must be an array of strings`)
			} else {
				for _, v := range values {
					if _, ok := v.(string); !ok {
						*problems = append(*problems, prefix+` field "args" must be an array of strings`)
						break
					}
				}
			}
		}
	case "http":
		requireString(access, "endpoint", prefix, problems)
	case "socket":
		requireString(access, "path", prefix, problems)
	case "custom":
		requireString(access, "adapter", prefix, problems)
		if raw, exists := access["config"]; exists {
			if _, ok := raw.(map[string]any); !ok {
				*problems = append(*problems, prefix+` field "config" must be an object`)
			}
		}
	}
}
