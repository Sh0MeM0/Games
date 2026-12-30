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
			if languageHint(entry.ID) == "" || job.dst != src[:len(src)-len(ext)]+" [RU 0.10]"+ext {
				t.Fatal("No language hint or incorrect output path")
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
			job.result[len(job.result)/2] ^= 1
			reject := filepath.Join(t.TempDir(), "Повреждённая копия"+ext)
			job.dst = reject
			if e := job.run(); !errors.Is(e, damaged) {
				t.Fatalf("Changed byte passed verification: %v", e)
			}
			if _, e := os.Stat(reject); !errors.Is(e, os.ErrNotExist) {
				t.Fatal("Bad copy written to disk")
			}
			t.Log("Output changed by one byte rejected before writing")
			t.Logf("Input unchanged, output SHA-256 %s, duplicate and overwrite rejected", entry.Output)
		})
	}
}

// Optional. The file names follow the same convention as RU_TEST_INPUTS.
func TestPreviousRelease(t *testing.T) {
	for _, version := range []struct{ tag, env string }{{"0.1", "RU_TEST_PREVIOUS"}, {"0.2", "RU_TEST_PREVIOUS02"}, {"0.3", "RU_TEST_PREVIOUS03"}, {"0.4", "RU_TEST_PREVIOUS04"}, {"0.5", "RU_TEST_PREVIOUS05"}, {"0.6", "RU_TEST_PREVIOUS06"}, {"0.7", "RU_TEST_PREVIOUS07"}, {"0.8", "RU_TEST_PREVIOUS08"}, {"0.9", "RU_TEST_PREVIOUS09"}} {
		dir := os.Getenv(version.env)
		if dir == "" {
			t.Run(version.tag, func(t *testing.T) { t.Skipf("Set %s to verify upgrade protection", version.env) })
			continue
		}
		entries, err := list()
		if err != nil || len(entries) != 8 || len(previousVersion) != 9*len(entries) {
			t.Fatal("Invalid index")
		}
		for _, game := range entries {
			t.Run(version.tag+"/"+game.ID, func(t *testing.T) {
				if filepath.Ext(dir) == ".zip" {
					dirForImage := previousFromArchive(t, dir, game)
					if _, err := prep(dirForImage); !errors.Is(err, previous) {
						t.Fatalf("Expected previous version warning, got %v", err)
					}
					t.Logf("%s rejected before patching", version.tag)
					return
				}
				paths, e := filepath.Glob(filepath.Join(dir, game.ID+".*"))
				if e != nil || len(paths) != 1 {
					t.Fatalf("Expected previous copy for %s", game.ID)
				}
				if _, err := prep(paths[0]); !errors.Is(err, previous) {
					t.Fatalf("Expected previous version warning, got %v", err)
				}
				t.Logf("%s rejected before patching", version.tag)
			})
		}
	}
}
