package main

import (
	"encoding/binary"
	"errors"
	"hash/crc32"
	"os"
	"path/filepath"
	"testing"
)

// The first entry for a title applies to USA, the second to the prior RU build.
// The menu only needs the first row. Both input hashes must remain selectable.
func TestEmbeddedCatalog(t *testing.T) {
	entries, err := list()
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{"CFRE": true, "COZE": true, "YSLE": true, "C6CE": true, "YBUE": true, "BRJE": true, "ANIE": true}
	menu := titles(entries)
	if len(menu) != len(ids) {
		t.Fatalf("expected seven titles, got %d", len(menu))
	}
	for _, e := range menu {
		if !ids[e.ID] {
			t.Fatalf("unexpected or repeated title %q", e.ID)
		}
		delete(ids, e.ID)
	}
	for _, e := range entries {
		got, err := selectPatch(entries, e.ID, e.Input)
		if err != nil || got != e {
			t.Fatalf("%s not selectable: %v", e.Patch, err)
		}
		if _, err := selectPatch(entries, e.ID, e.Output); !errors.Is(err, duplicate) {
			t.Fatalf("%s: duplicate not detected", e.ID)
		}
		if _, err := selectPatch(entries, "XXXX", e.Input); !errors.Is(err, badInput) {
			t.Fatalf("%s: wrong ID accepted", e.ID)
		}
		if _, err := selectPatch(entries, e.ID, ""); !errors.Is(err, badInput) {
			t.Fatalf("%s: missing hash accepted", e.ID)
		}
		patch, err := resources.ReadFile("assets/" + e.Patch)
		if err != nil || len(patch) < 19 || string(patch[:4]) != "BPS1" {
			t.Fatalf("%s: missing or invalid BPS", e.Patch)
		}
		n := len(patch) - 4
		if crc32.ChecksumIEEE(patch[:n]) != binary.LittleEndian.Uint32(patch[n:]) {
			t.Fatalf("%s: wrong patch CRC", e.Patch)
		}
	}
	// A malformed index must not silently direct an image to a different target.
	if validIndex(entries[1:]) {
		t.Fatal("missing input accepted")
	}
	for i := 1; i < len(entries); i++ {
		if entries[i].ID != entries[0].ID {
			continue
		}
		bad := append([]Entry(nil), entries...)
		bad[i].Output = digest([]byte("other"))
		if validIndex(bad) {
			t.Fatal("mismatched target accepted")
		}
		bad[i] = entries[0]
		if validIndex(bad) {
			t.Fatal("duplicate input accepted")
		}
		break
	}
}

func TestOutputNames(t *testing.T) {
	for _, tc := range []struct{ id, src, dst string }{
		{"ANIE", "Луч.nds", "Луч [RU 0.6.1].nds"},
		{"ANIE", "Луч [RU 0.6].NDS", "Луч [RU 0.6.1].nds"},
		{"C6CE", "Космос.nds", "Космос [RU 0.2].nds"},
		{"BRJE", "Хроники [RU 0.1a].nds", "Хроники [RU 0.2].nds"},
	} {
		if got := (Entry{ID: tc.id}).destination(tc.src); got != tc.dst {
			t.Errorf("%s: got %q, want %q", tc.id, got, tc.dst)
		}
	}
}

// RU_TEST_INPUTS contains one previous Russian .nds per ID (0.6 for ANIE,
// 0.1a for the other six). Original USA copies are not required for this test.
func TestLocalCopies(t *testing.T) {
	dir := os.Getenv("RU_TEST_INPUTS")
	if dir == "" {
		t.Skip("Set RU_TEST_INPUTS to test updates of local Russian copies")
	}
	entries, err := list()
	if err != nil {
		t.Fatal(err)
	}
	seen := make(map[string]bool)
	for _, entry := range entries {
		if !seen[entry.ID] {
			seen[entry.ID] = true
			continue
		}
		t.Run(entry.ID, func(t *testing.T) {
			src := filepath.Join(dir, entry.ID+".nds")
			job, err := prep(src)
			if err != nil {
				t.Fatal(err)
			}
			if job.game != entry || digest(job.result) != entry.Output {
				t.Fatal("Unexpected output digest or patch")
			}
			if job.dst != filepath.Join(dir, entry.ID+" [RU "+entry.version()+"].nds") {
				t.Fatalf("Unexpected destination %q", job.dst)
			}
			job.dst = filepath.Join(t.TempDir(), "Проверка "+entry.ID+".nds")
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
			t.Logf("RU %s to %s, input unchanged, output SHA-256 %s, duplicate and overwrite rejected", entry.previous(), entry.version(), entry.Output)
		})
	}
}
