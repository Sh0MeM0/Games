package main

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"os"
	"path/filepath"
	"testing"
)

func numberForTest(i int) []byte {
	var v []byte
	for i >= 128 {
		v = append(v, byte(i&127))
		i = (i >> 7) - 1
	}
	return append(v, byte(i)|128)
}

func testData(before, after []byte, ops []byte) []byte {
	buf := []byte("BPS1")
	buf = append(buf, numberForTest(len(before))...)
	buf = append(buf, numberForTest(len(after))...)
	buf = append(buf, 128)
	buf = append(buf, ops...)
	for _, x := range [][]byte{before, after} {
		buf = binary.LittleEndian.AppendUint32(buf, crc32.ChecksumIEEE(x))
	}
	return binary.LittleEndian.AppendUint32(buf, crc32.ChecksumIEEE(buf))
}

func TestPatch(t *testing.T) {
	source := make([]byte, 1024)
	target := bytes.Clone(source)
	target[0] = 42
	ops := append([]byte{129, 42}, numberForTest((len(target)-2)*4)...)
	p := testData(source, target, ops)
	out, e := apply(source, p)
	if e != nil || !bytes.Equal(out, target) || source[0] != 0 {
		t.Fatal("valid BPS", e)
	}
	for i := range p {
		b := bytes.Clone(p)
		b[i] ^= 1
		if _, e := apply(source, b); e == nil {
			t.Fatalf("damaged patch byte %d accepted", i)
		}
		if _, e := apply(source, p[:i]); e == nil {
			t.Fatalf("truncated at %d", i)
		}
	}
	if _, e := apply(target, p); e == nil {
		t.Fatal("wrong original")
	}
	for _, bad := range [][]byte{
		testData(source, target[:900], ops),
		testData(source, source, ops),
		testData(source, target, []byte{129}),
		testData(source, target, []byte{131, 128}),
		testData(source, target, numberForTest(4*len(target))),
	} {
		if _, e := apply(source, bad); e == nil {
			t.Fatal("malformed patch")
		}
	}
}
func TestExclusiveOutput(t *testing.T) {
	path := filepath.Join(t.TempDir(), "Новая игра.nds")
	data := make([]byte, 1024)
	j := Job{dst: path, game: Entry{Output: digest(data)}, result: data}
	if e := j.run(); e != nil {
		t.Fatal(e)
	}
	j.result = bytes.Repeat([]byte{7}, 1024)
	j.game.Output = digest(j.result)
	if e := j.run(); e == nil {
		t.Fatal("overwritten")
	}
	b, e := os.ReadFile(path)
	if e != nil || !bytes.Equal(data, b) {
		t.Fatal("existing file changed")
	}
}

func TestPatches(t *testing.T) {
	entries, e := list()
	if e != nil || len(entries) != 6 {
		t.Fatal("catalog", e)
	}
	seen := map[string]bool{}
	for _, p := range entries {
		if seen[p.ID] || len(p.Input) != 64 || len(p.Output) != 64 {
			t.Fatal(p.ID)
		}
		seen[p.ID] = true
		if p.ID == "R8PP01" {
			j, e := prepareWii(filepath.Join(t.TempDir(), "Файл & 1.wbfs"), p)
			if e != nil || j.run() != nil || j.run() == nil {
				t.Fatal("overlay")
			}
			continue
		}
		blob, e := resources.ReadFile("assets/" + p.Patch)
		if e != nil || len(blob) < 20 || string(blob[:4]) != "BPS1" || binary.LittleEndian.Uint32(blob[len(blob)-4:]) != crc32.ChecksumIEEE(blob[:len(blob)-4]) {
			t.Fatal(p.ID)
		}
	}
}
