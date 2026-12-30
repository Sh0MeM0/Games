package main

import (
	"archive/zip"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"testing"
)

// Reconstruct one historical output in a temporary directory, using the
// original supplied to the integration tests. No game files are embedded.
func previousFromArchive(t *testing.T, path string, game Entry) string {
	t.Helper()
	archive, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	read := func(name string) []byte {
		for _, file := range archive.File {
			if filepath.Base(file.Name) != name || filepath.Base(filepath.Dir(file.Name)) != "patches" {
				continue
			}
			f, err := file.Open()
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			data, err := io.ReadAll(io.LimitReader(f, 32<<20))
			if err != nil {
				t.Fatal(err)
			}
			return data
		}
		t.Fatalf("Missing file in archived patch set: %s", name)
		return nil
	}
	var rows []Entry
	if err = json.Unmarshal(read("index.json"), &rows); err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if row.ID != game.ID {
			continue
		}
		paths, err := filepath.Glob(filepath.Join(os.Getenv("RU_TEST_INPUTS"), row.ID+".*"))
		if err != nil || len(paths) != 1 {
			t.Fatalf("Need original for %s", row.ID)
		}
		input, err := os.ReadFile(paths[0])
		if err != nil || digest(input) != game.Input || game.Input != row.Input {
			t.Fatalf("Input mismatch for %s", row.ID)
		}
		output, err := apply(input, read(row.Patch))
		if err != nil || digest(output) != row.Output || previousVersion[row.Output] != row.ID {
			t.Fatalf("Archived patch mismatch for %s", row.ID)
		}
		dest := filepath.Join(t.TempDir(), filepath.Base(paths[0]))
		if err := os.WriteFile(dest, output, 0600); err != nil {
			t.Fatal(err)
		}
		return dest
	}
	t.Fatalf("Missing game %s", game.ID)
	return ""
}
