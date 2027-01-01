package main

import (
	"crypto/sha256"
	"embed"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"strings"
)

//go:embed assets/index.json assets/*.bps
var resources embed.FS

type Entry struct{ Name, ID, Input, Output, Patch string }

const (
	packageVersion = "0.3"
	gameCount      = 6
)

func (e Entry) version() string { return packageVersion }
func (e Entry) previous() string {
	if e.ID == "YBUE" && strings.Contains(e.Patch, "-RU-0.2.1-to-") {
		return "0.2.1"
	}
	return "0.2"
}

func (e Entry) destination(path string) string {
	stem := strings.TrimSuffix(path, filepath.Ext(path))
	// Installing an update over a copy made by the previous installer
	// should replace its version suffix without changing the source path.
	stem = strings.TrimSuffix(stem, " [RU "+e.previous()+"]")
	return stem + " [RU " + e.version() + "].nds"
}

var badInput = errors.New("Образ не совпадает с поддерживаемыми версиями. Выберите исходный образ USA или русскую копию предыдущей версии.")
var damaged = errors.New("Не удалось проверить патч. Загрузите установщик заново.")
var duplicate = errors.New("В выбранной копии уже установлен актуальный перевод этой игры.")

func digest(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func list() ([]Entry, error) {
	raw, e := resources.ReadFile("assets/index.json")
	if e != nil {
		return nil, damaged
	}
	var index []Entry
	if json.Unmarshal(raw, &index) != nil || !validIndex(index) {
		return nil, damaged
	}
	return index, nil
}

// Each title has USA and RU 0.2 inputs. Blue Dragon also accepts 0.2.1.
// Entries do not need to be adjacent. Only a full SHA-256 match selects a patch.
func validIndex(entries []Entry) bool {
	if len(entries) != gameCount*2+1 {
		return false
	}
	counts := make(map[string]int)
	outputs := make(map[string]string)
	inputs := make(map[string]bool)
	for _, e := range entries {
		if len(e.ID) != 4 || e.Name == "" || e.Patch == "" || strings.ContainsAny(e.Patch, "/\\") || !strings.HasSuffix(e.Patch, ".bps") {
			return false
		}
		for _, h := range []string{e.Input, e.Output} {
			if _, err := hex.DecodeString(h); err != nil || len(h) != sha256.Size*2 || h != strings.ToLower(h) {
				return false
			}
		}
		limit := 2
		if e.ID == "YBUE" {
			limit = 3
		}
		if inputs[e.Input] || counts[e.ID] >= limit || (counts[e.ID] > 0 && outputs[e.ID] != e.Output) {
			return false
		}
		counts[e.ID]++
		outputs[e.ID] = e.Output
		inputs[e.Input] = true
	}
	if len(counts) != gameCount {
		return false
	}
	for _, h := range outputs {
		if inputs[h] {
			return false
		}
	}
	return true
}

// Show each game exactly once in the Windows dialog.
func titles(entries []Entry) []Entry {
	seen := make(map[string]bool)
	var games []Entry
	for _, e := range entries {
		if !seen[e.ID] {
			games = append(games, e)
			seen[e.ID] = true
		}
	}
	return games
}

func selectPatch(entries []Entry, id, hash string) (Entry, error) {
	for _, e := range entries {
		if hash == e.Output {
			return Entry{}, duplicate
		}
		if hash == e.Input && id == e.ID {
			return e, nil
		}
	}
	return Entry{}, fmt.Errorf("%w\n\nSHA-256 выбранного файла\n%s", badInput, hash)
}

func apply(source, blob []byte) ([]byte, error) {
	end := len(blob) - 12
	if end < 7 || string(blob[:4]) != "BPS1" {
		return nil, damaged
	}
	checksum := binary.LittleEndian.Uint32
	if crc32.ChecksumIEEE(blob[:end+8]) != checksum(blob[end+8:]) || crc32.ChecksumIEEE(source) != checksum(blob[end:]) {
		return nil, damaged
	}
	pos := 4
	number := func() int {
		v := 0
		for i := 0; i < 8 && pos < end; i++ {
			b := blob[pos]
			pos++
			v += int(b&127) << (i * 7)
			if b >= 128 {
				return v
			}
			v += 1 << ((i + 1) * 7)
		}
		return -1
	}
	if number() != len(source) {
		return nil, damaged
	}
	size := number()
	if size < 512 || size > 512<<20 {
		return nil, damaged
	}
	meta := number()
	if meta < 0 || meta > end-pos {
		return nil, damaged
	}
	pos += meta
	target := make([]byte, size)
	out, ref, back := 0, 0, 0
	for pos < end {
		op := number()
		n := 1 + (op >> 2)
		if op < 0 || n > size-out {
			return nil, damaged
		}
		switch op & 3 {
		case 0:
			if out > len(source)-n {
				return nil, damaged
			}
			copy(target[out:out+n], source[out:out+n])
		case 1:
			if n > end-pos {
				return nil, damaged
			}
			copy(target[out:out+n], blob[pos:pos+n])
			pos += n
		case 2, 3:
			d := number()
			if d < 0 {
				return nil, damaged
			}
			offset := d >> 1
			if d&1 == 1 {
				offset = -offset
			}
			if op&3 == 2 {
				ref += offset
				if ref < 0 || ref > len(source)-n {
					return nil, damaged
				}
				copy(target[out:out+n], source[ref:ref+n])
				ref += n
			} else {
				back += offset
				if back < 0 || back >= out {
					return nil, damaged
				}
				for i := 0; i < n; i++ {
					target[out+i] = target[back+i]
				}
				back += n
			}
		}
		out += n
	}
	if out != size || crc32.ChecksumIEEE(target) != checksum(blob[end+4:]) {
		return nil, damaged
	}
	return target, nil
}

type Job struct {
	src, dst string
	game     Entry
	result   []byte
}

func prep(path string) (Job, error) {
	var none Job
	ext := strings.ToLower(filepath.Ext(path))
	if ext != ".nds" {
		return none, errors.New("Распакуйте архив и выберите образ с расширением .nds.")
	}
	f, e := os.Open(path)
	if e != nil {
		return none, e
	}
	defer f.Close()
	st, e := f.Stat()
	if e != nil {
		return none, e
	}
	if !st.Mode().IsRegular() || st.Size() < 512 || st.Size() > 512<<20 {
		return none, badInput
	}
	data := make([]byte, st.Size())
	if _, e = io.ReadFull(f, data); e != nil {
		return none, e
	}
	idx, e := list()
	if e != nil {
		return none, e
	}
	p, e := selectPatch(idx, string(data[12:16]), digest(data))
	if e != nil {
		return none, e
	}
	blob, e := resources.ReadFile("assets/" + p.Patch)
	if e != nil {
		return none, damaged
	}
	result, e := apply(data, blob)
	if e != nil {
		return none, e
	}
	if digest(result) != p.Output || string(result[12:16]) != p.ID {
		return none, damaged
	}
	return Job{path, p.destination(path), p, result}, nil
}

func (j Job) run() error {
	if len(j.result) < 512 || digest(j.result) != j.game.Output {
		return damaged
	}
	f, e := os.OpenFile(j.dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
	if errors.Is(e, os.ErrExist) {
		return errors.New("Такой файл уже существует. Переместите существующую копию в другую папку перед повторной установкой.\n\n" + j.dst)
	}
	if e != nil {
		return e
	}
	ok := false
	defer func() {
		if !ok {
			os.Remove(j.dst)
		}
	}()
	_, e = f.Write(j.result)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	f, e = os.Open(j.dst)
	if e != nil {
		return e
	}
	h := sha256.New()
	_, e = io.Copy(h, f)
	ce = f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	if hex.EncodeToString(h.Sum(nil)) != j.game.Output {
		return errors.New("Не удалось проверить записанный файл.")
	}
	ok = true
	return nil
}
