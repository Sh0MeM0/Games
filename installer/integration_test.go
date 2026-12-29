package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// Optional. Supply original files named BO5E.nds, YFEP.nds, AEHE.nds, YBSJ.nds,
// AGSE.gba, AGFE.gba, BE8P.gba and AFXP.gba in RU_TEST_INPUTS.
func TestLocalCopies(t *testing.T) {
	dir := os.Getenv("RU_TEST_INPUTS")
	if dir == "" {
		t.Skip("Set RU_TEST_INPUTS to test local images")
	}
	entries, err := list()
	if err != nil || len(entries) != 8 {
		t.Fatalf("Invalid index: %v", err)
	}
	for _, entry := range entries {
		t.Run(entry.ID, func(t *testing.T) {
			ext := ".nds"
			if entry.ID == "AGSE" || entry.ID == "AGFE" || entry.ID == "BE8P" || entry.ID == "AFXP" {
				ext = ".gba"
			}
			src := filepath.Join(dir, entry.ID+ext)
			job, err := prep(src)
			if err != nil {
				t.Fatal(err)
			}
			if job.game != entry || digest(job.result) != entry.Output {
				t.Fatal("Unexpected output digest")
			}
			job.dst = filepath.Join(t.TempDir(), "Проверка "+entry.ID+ext)
			if err = job.run(); err != nil {
				t.Fatal(err)
			}
			if err = job.run(); err == nil {
				t.Fatal("Overwrite allowed")
			}
			if _, err = prep(job.dst); !errors.Is(err, duplicate) {
				t.Fatalf("No duplicate protection: %v", err)
			}
			after, err := os.ReadFile(src)
			if err != nil || digest(after) != entry.Input {
				t.Fatal("Source changed")
			}
			t.Logf("Input unchanged, output SHA-256 %s, duplicate and overwrite rejected", entry.Output)
		})
	}
}
