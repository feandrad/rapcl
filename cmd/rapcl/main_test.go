package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func invoke(t *testing.T, input string, args ...string) (int, string, string) {
	t.Helper()
	var out, err bytes.Buffer
	code := run(args, strings.NewReader(input), &out, &err)
	return code, out.String(), err.String()
}

func applyValid(t *testing.T, dir string) {
	t.Helper()
	input := `{"providers":{"main":{"type":"openai","model":"gpt"},"spare":{"type":"ollama","model":"qwen"}},"capabilities":{"code":{"name":"Code","description":"Writes code"}},"agents":{"coder":{"provider":"main","name":"Coder","description":"Codes","capabilities":["code"]},"other":{"provider":"spare","name":"Other","description":"Other work"}}}`
	if code, _, err := invoke(t, input, "apply", "--dir", dir, "-"); code != 0 {
		t.Fatalf("apply failed (%d): %s", code, err)
	}
}

func TestFreshApplyDoctorAndIdempotency(t *testing.T) {
	dir := t.TempDir()
	applyValid(t, dir)
	first, err := os.ReadFile(filepath.Join(dir, "agents.json"))
	if err != nil {
		t.Fatal(err)
	}
	applyValid(t, dir)
	second, _ := os.ReadFile(filepath.Join(dir, "agents.json"))
	if !bytes.Equal(first, second) {
		t.Fatal("repeated apply changed serialized state")
	}
	code, out, stderr := invoke(t, "", "doctor", "--dir", dir)
	if code != 0 {
		t.Fatalf("doctor failed: %s", stderr)
	}
	if !strings.Contains(out, "valid explicit configuration") {
		t.Fatalf("unexpected doctor output: %s", out)
	}
}

func TestPartialApplyPreservesUnrelatedEntries(t *testing.T) {
	dir := t.TempDir()
	applyValid(t, dir)
	if code, _, err := invoke(t, `{"agents":{"coder":{"description":"Improved"}}}`, "apply", "--dir", dir, "-"); code != 0 {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(filepath.Join(dir, "agents.json"))
	text := string(data)
	for _, want := range []string{`"Improved"`, `"other"`, `"name": "Coder"`} {
		if !strings.Contains(text, want) {
			t.Fatalf("missing %s in %s", want, text)
		}
	}
}

func TestInvalidApplyAndInteractiveCancelPreserveFiles(t *testing.T) {
	dir := t.TempDir()
	applyValid(t, dir)
	path := filepath.Join(dir, "agents.json")
	before, _ := os.ReadFile(path)
	if code, _, _ := invoke(t, `{"agents":{"coder":{"provider":"missing"}}}`, "apply", "--dir", dir, "-"); code == 0 {
		t.Fatal("invalid apply succeeded")
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Fatal("invalid apply changed file")
	}
	if code, _, _ := invoke(t, `{"agents":`, "apply", "--dir", dir, "-"); code == 0 {
		t.Fatal("malformed apply succeeded")
	}
	after, _ = os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Fatal("malformed apply changed file")
	}
	input := "agent\ncoder\n{\"description\":\"temporary\"}\ncancel\n"
	if code, _, _ := invoke(t, input, "config", "--dir", dir); code == 0 {
		t.Fatal("cancel should return non-zero")
	}
	after, _ = os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Fatal("cancel changed file")
	}
}

func TestGlobalScopeUsesRapclHome(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("RAPCL_HOME", dir)
	input := `{"providers":{"main":{"type":"openai","model":"gpt"}},"capabilities":{},"agents":{}}`
	if code, _, stderr := invoke(t, input, "apply", "--global", "-"); code != 0 {
		t.Fatalf("global apply failed: %s", stderr)
	}
	for _, name := range []string{"providers.json", "agents.json", "capabilities.json"} {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Fatalf("global apply did not create %s: %v", name, err)
		}
	}
}

func TestInteractiveFreshAndExistingEdit(t *testing.T) {
	dir := t.TempDir()
	input := "provider\nmain\n{\"type\":\"openai\",\"model\":\"gpt\"}\ncapability\ncode\n{\"name\":\"Code\",\"description\":\"Writes code\"}\nagent\ncoder\n{\"provider\":\"main\",\"name\":\"Coder\",\"description\":\"Codes\",\"capabilities\":[\"code\"]}\nsave\n"
	if code, _, err := invoke(t, input, "config", "--dir", dir); code != 0 {
		t.Fatalf("fresh config failed: %s", err)
	}
	input = "agent\ncoder\n{\"description\":\"Improved\"}\nsave\n"
	if code, _, err := invoke(t, input, "config", "--dir", dir); code != 0 {
		t.Fatalf("edit failed: %s", err)
	}
	data, _ := os.ReadFile(filepath.Join(dir, "agents.json"))
	if !strings.Contains(string(data), `"name": "Coder"`) || !strings.Contains(string(data), `"Improved"`) {
		t.Fatalf("edit did not preserve fields: %s", data)
	}
}

func TestInteractiveInvalidEditDoesNotReplaceKnownGoodState(t *testing.T) {
	dir := t.TempDir()
	applyValid(t, dir)
	path := filepath.Join(dir, "agents.json")
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	input := "agent\ncoder\n{\"provider\":\"missing\"}\nsave\ncancel\n"
	code, output, _ := invoke(t, input, "config", "--dir", dir)
	if code == 0 || !strings.Contains(output, "Configuration is invalid") {
		t.Fatalf("invalid edit was not rejected: code=%d output=%s", code, output)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("invalid interactive edit changed persistent state")
	}
}

func TestDoctorRejectsMalformedManualFile(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"providers.json", "agents.json", "capabilities.json"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(`{}`), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if code, _, err := invoke(t, "", "doctor", "--dir", dir); code == 0 || !strings.Contains(err, "missing required") {
		t.Fatalf("doctor should explain invalid files: %s", err)
	}
}

func TestHarnessesDiscoveryAndWrite(t *testing.T) {
	dir := t.TempDir()
	applyValid(t, dir)

	// Test read-only discovery (does not write files)
	code, out, stderr := invoke(t, "", "harnesses", "--dir", dir)
	if code != 0 {
		t.Fatalf("harnesses discovery failed (%d): %s", code, stderr)
	}
	if !strings.Contains(out, "RAPCL harness discovery") || !strings.Contains(out, "agy") {
		t.Fatalf("unexpected discovery output: %s", out)
	}
	harnessPath := filepath.Join(dir, "harnesses.json")
	if _, err := os.Stat(harnessPath); !os.IsNotExist(err) {
		t.Fatal("harnesses.json should not exist before --write")
	}

	// Test discovery with --write
	code, out, stderr = invoke(t, "", "harnesses", "--dir", dir, "--write")
	if code != 0 {
		t.Fatalf("harnesses write failed (%d): %s", code, stderr)
	}
	if !strings.Contains(out, "RAPCL harnesses written to") {
		t.Fatalf("unexpected write output: %s", out)
	}
	if _, err := os.Stat(harnessPath); err != nil {
		t.Fatalf("harnesses.json should exist after --write: %v", err)
	}
	docPath := filepath.Join(dir, "harnesses.md")
	if _, err := os.Stat(docPath); err != nil {
		t.Fatalf("harnesses.md should exist after --write: %v", err)
	}

	// Test doctor now reports harnesses
	code, out, stderr = invoke(t, "", "doctor", "--dir", dir)
	if code != 0 {
		t.Fatalf("doctor failed: %s", stderr)
	}
	if !strings.Contains(out, "Harnesses: 5") {
		t.Fatalf("expected doctor output to report Harnesses: 5, got: %s", out)
	}

	// Test rejection of positional arguments
	code, _, stderr = invoke(t, "", "harnesses", "--dir", dir, "extra")
	if code != 2 || !strings.Contains(stderr, "unexpected positional arguments") {
		t.Fatalf("expected code 2 on extra arg, got %d (%s)", code, stderr)
	}
}

