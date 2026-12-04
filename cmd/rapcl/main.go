package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"rapcl/internal/config"
)

const usage = `RAPCL administrative helper

Usage:
  rapcl config    [--global | --dir PATH]
  rapcl apply     [--global | --dir PATH] [--replace] FILE|-
  rapcl doctor    [--global | --dir PATH]
  rapcl harnesses [--global | --dir PATH] [--write]

The helper edits canonical RAPCL JSON files and discovers execution harnesses.
It is optional; manually created providers.json, agents.json, capabilities.json,
models.local.json, and harnesses.json remain valid.`

func main() { os.Exit(run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr)) }

func run(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	switch args[0] {
	case "help", "-h", "--help":
		fmt.Fprintln(stdout, usage)
		return 0
	case "config":
		return runConfig(args[1:], stdin, stdout, stderr)
	case "apply":
		return runApply(args[1:], stdin, stdout, stderr)
	case "doctor":
		return runDoctor(args[1:], stdout, stderr)
	case "harnesses":
		return runHarnesses(args[1:], stdout, stderr)
	default:
		fmt.Fprintf(stderr, "rapcl: unknown command %q\n\n%s\n", args[0], usage)
		return 2
	}
}

type scopeFlags struct {
	global bool
	dir    string
}

func addScopeFlags(set *flag.FlagSet, scope *scopeFlags) {
	set.BoolVar(&scope.global, "global", false, "use RAPCL_HOME or ~/.rapcl")
	set.StringVar(&scope.dir, "dir", "", "use an explicit RAPCL configuration directory")
}

func resolveDir(scope scopeFlags) (string, string, error) {
	if scope.global && strings.TrimSpace(scope.dir) != "" {
		return "", "", errors.New("--global and --dir are mutually exclusive")
	}
	if strings.TrimSpace(scope.dir) != "" {
		absolute, err := filepath.Abs(scope.dir)
		if err != nil {
			return "", "", err
		}
		return filepath.Clean(absolute), "explicit", nil
	}
	globalDir, err := globalDir()
	if err != nil {
		return "", "", err
	}
	if scope.global {
		return globalDir, "global", nil
	}
	cwd, err := os.Getwd()
	if err != nil {
		return "", "", err
	}
	if config.Exists(cwd) {
		return cwd, "project", nil
	}
	return globalDir, "global", nil
}

func globalDir() (string, error) {
	if value := strings.TrimSpace(os.Getenv("RAPCL_HOME")); value != "" {
		absolute, err := filepath.Abs(value)
		if err != nil {
			return "", err
		}
		return filepath.Clean(absolute), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve user home: %w", err)
	}
	return filepath.Join(home, ".rapcl"), nil
}

func loadCandidate(dir string) (config.Config, error) {
	candidate, err := config.Load(dir)
	if err != nil {
		return config.Config{}, fmt.Errorf("existing configuration is invalid: %w", err)
	}
	if problems := config.Validate(candidate); len(problems) != 0 {
		return config.Config{}, fmt.Errorf("existing configuration is invalid:\n  - %s", strings.Join(problems, "\n  - "))
	}
	return candidate, nil
}

func runApply(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	set := flag.NewFlagSet("apply", flag.ContinueOnError)
	set.SetOutput(stderr)
	var scope scopeFlags
	var replace bool
	addScopeFlags(set, &scope)
	set.BoolVar(&replace, "replace", false, "replace the complete configuration instead of reconciling it")
	if err := set.Parse(args); err != nil {
		return 2
	}
	if set.NArg() != 1 {
		fmt.Fprintln(stderr, "apply: expected one JSON file path or - for stdin")
		return 2
	}
	dir, _, err := resolveDir(scope)
	if err != nil {
		fmt.Fprintf(stderr, "apply: %v\n", err)
		return 2
	}
	current, err := loadCandidate(dir)
	if err != nil {
		fmt.Fprintf(stderr, "apply: %v; no files were changed\n", err)
		return 1
	}
	var input io.Reader = stdin
	if set.Arg(0) != "-" {
		file, openErr := os.Open(set.Arg(0))
		if openErr != nil {
			fmt.Fprintf(stderr, "apply: %v\n", openErr)
			return 1
		}
		defer file.Close()
		input = file
	}
	doc, err := config.ParseApply(input)
	if err != nil {
		fmt.Fprintf(stderr, "apply: invalid JSON input: %v; no files were changed\n", err)
		return 1
	}
	candidate := config.Reconcile(current, doc, replace)
	if problems := config.Validate(candidate); len(problems) != 0 {
		fmt.Fprintf(stderr, "apply: candidate configuration is invalid:\n  - %s\nNo files were changed.\n", strings.Join(problems, "\n  - "))
		return 1
	}
	if err := config.Write(dir, candidate); err != nil {
		fmt.Fprintf(stderr, "apply: persist configuration: %v\n", err)
		return 1
	}
	fmt.Fprintf(stdout, "RAPCL configuration applied to %s\n", dir)
	return 0
}

func runDoctor(args []string, stdout, stderr io.Writer) int {
	set := flag.NewFlagSet("doctor", flag.ContinueOnError)
	set.SetOutput(stderr)
	var scope scopeFlags
	addScopeFlags(set, &scope)
	if err := set.Parse(args); err != nil {
		return 2
	}
	if set.NArg() != 0 {
		fmt.Fprintln(stderr, "doctor: unexpected positional arguments")
		return 2
	}
	dir, label, err := resolveDir(scope)
	if err != nil {
		fmt.Fprintf(stderr, "doctor: %v\n", err)
		return 2
	}
	missing := []string{}
	for _, name := range []string{config.ProvidersFile, config.AgentsFile, config.CapabilitiesFile} {
		info, statErr := os.Stat(filepath.Join(dir, name))
		if statErr != nil || !info.Mode().IsRegular() {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		fmt.Fprintf(stderr, "RAPCL doctor: invalid %s configuration at %s\nMissing canonical file(s): %s\n", label, dir, strings.Join(missing, ", "))
		return 1
	}
	candidate, err := config.Load(dir)
	if err != nil {
		fmt.Fprintf(stderr, "RAPCL doctor: invalid configuration at %s\n%s\n", dir, err)
		return 1
	}
	problems := config.Validate(candidate)
	if len(problems) > 0 {
		fmt.Fprintf(stderr, "RAPCL doctor: invalid configuration at %s\n  - %s\n", dir, strings.Join(problems, "\n  - "))
		return 1
	}
	fmt.Fprintf(stdout, "RAPCL doctor: valid %s configuration at %s\n", label, dir)
	fmt.Fprintf(stdout, "Providers: %d, Agents: %d, Capabilities: %d, Models: %d, Harnesses: %d\n", len(candidate.Providers), len(candidate.Agents), len(candidate.Capabilities), len(candidate.Models), len(candidate.Harnesses))
	return 0
}

func runHarnesses(args []string, stdout, stderr io.Writer) int {
	set := flag.NewFlagSet("harnesses", flag.ContinueOnError)
	set.SetOutput(stderr)
	var scope scopeFlags
	var write bool
	addScopeFlags(set, &scope)
	set.BoolVar(&write, "write", false, "write discovered harnesses to harnesses.json and harnesses.md")
	if err := set.Parse(args); err != nil {
		return 2
	}
	if set.NArg() != 0 {
		fmt.Fprintln(stderr, "harnesses: unexpected positional arguments")
		return 2
	}
	dir, label, err := resolveDir(scope)
	if err != nil {
		fmt.Fprintf(stderr, "harnesses: %v\n", err)
		return 2
	}

	discovered, doc := config.DiscoverHarnesses(runtime.GOOS)

	fmt.Fprintf(stdout, "RAPCL harness discovery (%s, %s)\nTarget: %s\n", label, runtime.GOOS, dir)
	keys := make([]string, 0, len(discovered))
	for k := range discovered {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, k := range keys {
		h, _ := discovered[k].(map[string]any)
		avail, _ := h["available"].(bool)
		path, _ := h["path"].(string)
		status := "missing"
		if avail {
			status = fmt.Sprintf("available (%s)", path)
		}
		fmt.Fprintf(stdout, "  - %-10s : %s\n", k, status)
	}

	if write {
		candidate, loadErr := config.Load(dir)
		if loadErr != nil {
			candidate = config.Empty()
		}
		candidate.Harnesses = discovered
		candidate.HasHarnesses = true

		if err := config.Write(dir, candidate); err != nil {
			fmt.Fprintf(stderr, "harnesses: persist configuration: %v\n", err)
			return 1
		}

		docPath := filepath.Join(dir, config.HarnessesDocFile)
		if err := os.WriteFile(docPath, []byte(doc), 0o644); err != nil {
			fmt.Fprintf(stderr, "harnesses: persist doc: %v\n", err)
			return 1
		}

		fmt.Fprintf(stdout, "RAPCL harnesses written to %s (%s, %s)\n", dir, config.HarnessesFile, config.HarnessesDocFile)
	}
	return 0
}

func runConfig(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	set := flag.NewFlagSet("config", flag.ContinueOnError)
	set.SetOutput(stderr)
	var scope scopeFlags
	addScopeFlags(set, &scope)
	if err := set.Parse(args); err != nil {
		return 2
	}
	if set.NArg() != 0 {
		fmt.Fprintln(stderr, "config: unexpected positional arguments")
		return 2
	}
	dir, label, err := resolveDir(scope)
	if err != nil {
		fmt.Fprintf(stderr, "config: %v\n", err)
		return 2
	}
	candidate, err := loadCandidate(dir)
	if err != nil {
		fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
		return 1
	}
	reader := bufio.NewReader(stdin)
	fmt.Fprintf(stdout, "RAPCL %s configuration\nTarget: %s\n", label, dir)
	fmt.Fprintln(stdout, "Edit canonical entries as JSON. Changes are held in memory until you choose save.")
	for {
		fmt.Fprint(stdout, "Action [provider/agent/capability/model/harness/list/save/cancel]: ")
		action, readErr := readLine(reader)
		if readErr != nil && action == "" {
			fmt.Fprintln(stderr, "config: input ended; no files were changed")
			return 1
		}
		switch strings.ToLower(action) {
		case "provider":
			if err = editEntry(reader, stdout, "Provider", candidate.Providers); err != nil {
				fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
				return 1
			}
		case "agent":
			if err = editEntry(reader, stdout, "Agent", candidate.Agents); err != nil {
				fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
				return 1
			}
		case "capability":
			if err = editEntry(reader, stdout, "Capability", candidate.Capabilities); err != nil {
				fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
				return 1
			}
		case "model":
			candidate.HasModels = true
			if err = editEntry(reader, stdout, "Model", candidate.Models); err != nil {
				fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
				return 1
			}
		case "harness":
			candidate.HasHarnesses = true
			if err = editEntry(reader, stdout, "Harness", candidate.Harnesses); err != nil {
				fmt.Fprintf(stderr, "config: %v; no files were changed\n", err)
				return 1
			}
		case "list":
			printEntries(stdout, candidate)
		case "save":
			if problems := config.Validate(candidate); len(problems) > 0 {
				fmt.Fprintf(stdout, "Configuration is invalid:\n  - %s\nContinue editing or cancel; nothing has been written.\n", strings.Join(problems, "\n  - "))
				continue
			}
			if err = config.Write(dir, candidate); err != nil {
				fmt.Fprintf(stderr, "config: persist configuration: %v\n", err)
				return 1
			}
			fmt.Fprintf(stdout, "RAPCL configuration written to %s\n", dir)
			return 0
		case "cancel", "quit", "q":
			fmt.Fprintln(stdout, "Configuration cancelled; no files were changed.")
			return 1
		default:
			fmt.Fprintln(stdout, "Unknown action. Choose provider, agent, capability, model, harness, list, save, or cancel.")
		}
	}
}

func editEntry(reader *bufio.Reader, output io.Writer, kind string, entries map[string]any) error {
	fmt.Fprintf(output, "%s ID: ", kind)
	id, err := readLine(reader)
	if err != nil && id == "" {
		return io.ErrUnexpectedEOF
	}
	if id == "" {
		return errors.New("identifier must not be empty")
	}
	if existing, ok := entries[id]; ok {
		data, _ := json.Marshal(existing)
		fmt.Fprintf(output, "Current: %s\n", data)
	}
	fmt.Fprint(output, "Definition JSON (or 'delete'): ")
	line, err := readLine(reader)
	if err != nil && line == "" {
		return io.ErrUnexpectedEOF
	}
	if strings.EqualFold(line, "delete") {
		delete(entries, id)
		return nil
	}
	var value any
	decoder := json.NewDecoder(strings.NewReader(line))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return fmt.Errorf("invalid %s JSON: %w", strings.ToLower(kind), err)
	}
	definition, ok := value.(map[string]any)
	if !ok {
		return fmt.Errorf("%s definition must be a JSON object", strings.ToLower(kind))
	}
	config.MergeEntry(entries, id, definition)
	return nil
}

func readLine(reader *bufio.Reader) (string, error) {
	line, err := reader.ReadString('\n')
	return strings.TrimSpace(line), err
}
func printEntries(output io.Writer, candidate config.Config) {
	sections := []struct {
		name   string
		values map[string]any
	}{
		{"Providers", candidate.Providers},
		{"Agents", candidate.Agents},
		{"Capabilities", candidate.Capabilities},
		{"Models", candidate.Models},
		{"Harnesses", candidate.Harnesses},
	}
	for _, section := range sections {
		ids := make([]string, 0, len(section.values))
		for id := range section.values {
			ids = append(ids, id)
		}
		sort.Strings(ids)
		fmt.Fprintf(output, "%s: %s\n", section.name, strings.Join(ids, ", "))
	}
}
