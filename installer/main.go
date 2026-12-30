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

//go:embed assets
var resources embed.FS

type Entry struct{ Name, ID, Input, Output, Patch string }

var damaged = errors.New("Не удалось проверить патч. Загрузите установщик заново.")
var duplicate = errors.New("В выбранной копии уже установлен актуальный перевод этой игры.")

func digest(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
func list() ([]Entry, error) {
	raw, e := resources.ReadFile("assets/index.json")
	if e != nil {
		return nil, damaged
	}
	var index []Entry
	if json.Unmarshal(raw, &index) != nil || len(index) == 0 {
		return nil, damaged
	}
	return index, nil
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
	if size != len(source) || size < 512 || size > 512<<20 {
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
	if ext != ".wbfs" && ext != ".nds" {
		return none, errors.New("Распакуйте архив и выберите образ с расширением .nds или .wbfs.")
	}
	badInput := errors.New("Образ не совпадает с поддерживаемыми версиями. Проверьте регион и версию игры.")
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
	offset := 12
	if ext == ".wbfs" {
		offset = 512
	}
	h := digest(data)
	idx, e := list()
	if e != nil {
		return none, e
	}
	for _, p := range idx {
		if p.Output == h {
			return none, duplicate
		}
		if p.Input == h {
			if p.ID == "R8PP01" {
				if ext != ".wbfs" || len(data) < 518 || string(data[512:518]) != p.ID {
					return none, badInput
				}
				return prepareWii(path, p)
			}
			if ext != ".nds" || p.ID != string(data[offset:offset+4]) {
				return none, badInput
			}
			blob, e := resources.ReadFile("assets/" + p.Patch)
			if e != nil {
				return none, damaged
			}
			result, e := apply(data, blob)
			if e != nil {
				return none, e
			}
			if digest(result) != p.Output || string(result[offset:offset+4]) != p.ID {
				return none, damaged
			}
			dst := path[:len(path)-len(ext)] + " [RU альфа 0.11]" + ext
			return Job{path, dst, p, result}, nil
		}
	}
	return none, fmt.Errorf("%w\n\nSHA-256 выбранного файла\n%s", badInput, h)
}
func (j Job) run() error {
	if j.game.ID == "R8PP01" {
		return j.installWii()
	}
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
