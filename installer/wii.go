package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

func prepareWii(src string, p Entry) (Job, error) {
	// Dolphin resolves relative paths against the descriptor directory.
	opt := map[string]any{"option-id": "ru", "option-name": "Russian", "section-name": "Language", "choice": 1}
	patch := map[string]any{"xml": "R8PP.xml", "root": ".", "options": []any{opt}}
	config := map[string]any{"type": "dolphin-game-mod-descriptor", "version": 1, "display-name": "Super Paper Mario • RU 0.10 (альфа)", "base-file": "../" + filepath.Base(src), "riivolution": map[string]any{"patches": []any{patch}}}
	data, e := json.MarshalIndent(config, "", "  ")
	if e != nil {
		return Job{}, e
	}
	return Job{src, filepath.Join(filepath.Dir(src), "SPM-RU-0.10"), p, data}, nil
}

func (j Job) installWii() error {
	xml, e := resources.ReadFile("assets/R8PP.xml")
	if e != nil {
		return damaged
	}
	translation, e := resources.ReadFile("assets/ru.bin")
	if e != nil || digest(append(xml, translation...)) != j.game.Output || !json.Valid(j.result) {
		return damaged
	}
	if e = os.Mkdir(j.dst, 0755); e != nil {
		if os.IsExist(e) {
			return errors.New("Папка SPM-RU-0.10 уже существует. Её содержимое оставлено без изменений.")
		}
		return e
	}
	written := []string{}
	ok := false
	defer func() {
		if !ok {
			for _, f := range written {
				os.Remove(f)
			}
			os.Remove(j.dst)
		}
	}()
	for _, part := range []struct {
		name string
		data []byte
	}{{"R8PP.xml", xml}, {"ru.bin", translation}, {"SPM-RU.json", j.result}} {
		path := filepath.Join(j.dst, part.name)
		f, e := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if e != nil {
			return e
		}
		written = append(written, path)
		_, e = f.Write(part.data)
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
		verify, e := os.ReadFile(path)
		if e != nil {
			return e
		}
		if !bytes.Equal(verify, part.data) {
			return damaged
		}
	}
	ok = true
	return nil
}
