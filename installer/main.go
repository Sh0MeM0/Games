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

// Only digests are retained. The previous patches are not bundled.
var previousVersion = map[string]string{
	"686c8c861fb338dd47a199b20538f481ee557764300b5a7b91941dd44ff8d714": "AGSE",
	"e43730a33b4dec5b294deeb86980833506a85715cc76d41bb27c3aa9893727ed": "AGFE",
	"d887a36c0c341bbe1abc21f894df41baf02ff58d5bb0a03bcc66db8e00f6d735": "BO5E",
	"6f6ab2d59b804a8df9ea3c52d5b91043d187cf8c7731d1dfec56af9d88bcb268": "BE8P",
	"cbf9d78c3db3e5e5f276c5fbb5f3d301dd8655b196e4f918427de693bf7cb9cf": "YFEP",
	"3aa973b7dd130b640ba9908c3033df9f3442c205fa2ba5aca561ad5cd159278b": "AFXP",
	"903f769110b815e3e01671364c8b76f15b23666757316bf626c580e5ccab3a4f": "AEHE",
	"055bc6a2da2af2d950ee8a0b08e6a148b7e9baa5f2198f10530a243528d6eb41": "YBSJ",
	"159a7b2b7ef6c786ac04e383f2bda40c0aa128f2f507c26fe32a1fe46203307a": "AGSE",
	"b963ff71138a15824821025a787da6c8a798c70aa409c2dc81adef0d002733d0": "AGFE",
	"e381773bd43dd3b4bc922c8e88dad7e0fae504e97ce0a58b92a2ad1685c51944": "BO5E",
	"1633fa2fbb7b35765afdbcae958258dd458b0d09b30963d4bbd4755a2619b476": "BE8P",
	"192a0a11a4a917d6bc5f264a82647e8a008d27f904295945b370044e7330af99": "YFEP",
	"d92b9ca4c423e01d2f755423747e75e8eb0451a9235a8a073606ada9003d79fa": "AFXP",
	"12c33d003a4419aa6df032801cfbd95ec2f253c4aa4d6c040094cfd354aaecae": "AEHE",
	"48bec4a366a6f209477a884763ba1f60fb6b549845abf0bb2ef2aa84b80fd350": "YBSJ",
	"7ec3cde925c721b47cf097845fba23789ce2357971062d012e7e5769c958bdb9": "AGSE",
	"3d45ef7f0f56496e904733e7e42a92fae2aa292ead8ccca0ae5a0a094b1ba101": "AGFE",
	"4a9cea374e443cdb0ade597d8f8fc9748a40b667057a8e9cdf7a7f66e0c7f017": "BO5E",
	"4adc9a9733f231a5e4c944c5d650bc67b20cb864e644f884bf569e1f20736c0d": "BE8P",
	"8364ddcad2470a75727cfcb9c154660e70fb6f3bba2bf85e4545f3a57712eefa": "YFEP",
	"56eb86ea44f9344715f9bf56988e3a20e049443f300f1fdf1c8faced00d5fbb8": "AFXP",
	"4d2faa75d4a8bda41e25c86b60f4cdc222f3a1f2204b9fecb6a607b10067b07e": "AEHE",
	"484aef82a51657da024d7afbbae719c0828415b6a269bbe91c52d4b423abd2cd": "YBSJ",
	"daad1d96ffc61bccce421812dc6d93d0d4288785698950e9fb054505026d2886": "AGSE",
	"7217807929ad4e3d6f8b0219dc29a9d7048896a73913b9bfa49de2cd0b3633c0": "AGFE",
	"5eca2337f49655742df0683c36022ee344824888f89ccf406fec0f5f3f29be80": "BO5E",
	"12ac5d85f0efb107089d63b5c9a588a68474eafd2f0ab002bd4ba25e186cb090": "BE8P",
	"d236ee0caab1d6eefd9e3fdc91b505b76aa3283e202710148982a31d7346d8a8": "YFEP",
	"12edf07bae7e5d1dab24185b85769490c505d7da97cac8aba8aa6324c195a2c9": "AFXP",
	"eec9cd05dd37a367a1b44bd7c534ca946f4985487aa9870ab09388cc53177c93": "AEHE",
	"e54170686f18d43a0aa0e0274fee3979f0b36453db081dcca02127607c0c9472": "YBSJ",
	"4c794944946eee2697dc8cd21f1a2b8962e08ce8da232204ff3393feb958c5ea": "AGSE",
	"9cb4f85809ac02b75440a82c4e1d3eb58fa74b938df91e17030ffc3850e49058": "AGFE",
	"ed57672c52f8a5a3366fc66c3a0e2408e8f12ce4c13361dfa111d7f59e74450a": "BO5E",
	"e68085a84260a65328424f2769e5adeacb1d95d17f81a2174064d0d334075d3e": "BE8P",
	"ea49f85b4194d20d0efdabda7f87122568f0cc4e009a418b06068ab624039b49": "YFEP",
	"d4796bd69643bd4c5d2d60b0ea3d592505f1d95186b1ec754ae20a0113462aeb": "AFXP",
	"cb7d20646a920097d2d65361a9b643272c2589b654ef19720bb423f4dd9c4b95": "AEHE",
	"6110f2845d89c9c1dbd82cd5eb4fba88734a41043f0a5d5ae3fd7eb12e0f6eaa": "YBSJ",
	"34f2cb66da1a2b19c5145fbd07e6eba247c53e92689ce02f1d6c676d7f02a1c1": "AGSE",
	"cd806f7c18b58c2470bb0a6730257a2d161397f824d7fbaa7f39a57ac81307b2": "AGFE",
	"131a91453bd11bbf007e6f5aa6cc5ea3e9045f83856cd3af91ae26debec250fd": "BO5E",
	"4fe9bc98a803d931ff9ea13cf0225317383959390f560ed0cc4878529f640c4a": "BE8P",
	"dbf0afb38834837cf7fde67dd007520b73f9265a10a042b5f34a9259e9ff3b69": "YFEP",
	"6a7db87773c91a98c04e72c86a2e86c0bdf8073ad2cda95c397d569d254d2a81": "AFXP",
	"00971645477c86c28b5a4c4383716ac88c0a5946e8eca1acaf063e558181dedd": "AEHE",
	"c1f99429ea422cc598c1f61c4044430def9dadbbd9b63667e02652ae336194c2": "YBSJ",
	"d931d02df7d3edbd566069597e8b3594593f9e26f6416b3acde969cef367d7e9": "AGSE",
	"c35c5b6c522a93c41055399c18c5aba3f177e4facfda015125c87366408d01fa": "AGFE",
	"cf95f1f1dd793f528b58ccdd53d5193baa6491e8d72ebb6c2219868896fa1242": "BO5E",
	"c0a66aa9e05a823a4ad71d38240b9d6f0b81d745382ac858622b4da4c7a774c8": "BE8P",
	"77bd4b3d3264d251e5de55710701b97ef6bf27ad4d61997fc7e2bae8be14d29f": "YFEP",
	"53b143100ba1700c128068660a963485a908027f2d6ee881a7a41d8497b3bc22": "AFXP",
	"ba6249d587dec198c2feb281cd2b6759cd3a731ef1aadd597e0a97c0fa550d43": "AEHE",
	"56e3b2ddf04f2cd1f91f0d538991de93db7d0d708b4f03e29635fa4183511e12": "YBSJ",
	"27f4cdc05de8ad833ac2dc55d3ee2bb66f9c9dd22adefec820040165bf174813": "AGSE",
	"699215684f87ebf25c4ee5826e9eee9c4876b2a4d7afe09a85d4b907d0aef489": "AGFE",
	"670a170573bee1033fb5d7dd0454659df661fd71cebc0bb8961b109a01a6781c": "BO5E",
	"3105de90f3c7357dc96bb69292ff76a566c09b2422ce34dc577fec086e990373": "BE8P",
	"8fd92e2963316a0957a186218aed8552f59148dca498abf2069eb1e8412daa86": "YFEP",
	"8538c8aabd4ba23967715a4949257f8debf35bf45c811dd5c53e4dcf5ec1eadb": "AFXP",
	"f704dd9d8a4bcbf45c741f61a8380806f221bc18c6495380f2d9ab559be1d978": "AEHE",
	"e58a76ba745c4e5c4926ef9e81d7dcb9e046dc33d1c316261c71f6da75c2c60f": "YBSJ",
	"34ee2cb0a3a17fa90bd86006c08eef15f5b29bba97446707e7bf8276ae1fe2dd": "AGSE",
	"17f4c4e0e0fa85e4b3a89645c1753521583c1f3fbbc953876450217fc0fc2cb8": "AGFE",
	"121a2135b57cb5e6a7fe42816be4bf354fbb78fc7b1c6e16a1316ec9cec2472c": "BO5E",
	"aa7ba008d56a9d88ba93e6b9eb821d66a96a3c3699b8de6dffac287c7d7dd71b": "BE8P",
	"7d16a888f77fedbf9f88d41831043743231a4a98b146e2678fc0f9668834cb61": "YFEP",
	"dd4fba48721d14b0f910d639f1a1ea078b1eeffc9c83ed267e738eaaaab0c7c3": "AFXP",
	"6ae85fc2cdc9d4e2dd807e03097ac347e812f66481e0f75bda9f2fb1af10e0f9": "AEHE",
	"0c6d2db24acd9fc264265452ab5f2c4d9f062ffe5cb1cad7adbe7e1ea8780e1b": "YBSJ",
}
var previous = errors.New("Это копия с переводом одной из версий 0.1–0.9. Для обновления выберите исходную игру без русификатора. Старая копия и сохранения останутся на месте.")

func prep(path string) (Job, error) {
	var none Job
	ext := strings.ToLower(filepath.Ext(path))
	if ext != ".gba" && ext != ".nds" {
		return none, errors.New("Распакуйте архив и выберите образ с расширением .nds или .gba.")
	}
	badInput := errors.New("Образ не совпадает с поддерживаемыми версиями. Проверьте регион и версию игры. Выберите исходный файл без русского патча.")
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
	if ext == ".gba" {
		offset = 172
	}
	h := digest(data)
	if _, ok := previousVersion[h]; ok {
		return none, previous
	}
	idx, e := list()
	if e != nil {
		return none, e
	}
	for _, p := range idx {
		if p.Output == h {
			return none, duplicate
		}
		if p.Input == h {
			if p.ID != string(data[offset:offset+4]) {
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
			dst := path[:len(path)-len(ext)] + " [RU 0.10]" + ext
			return Job{path, dst, p, result}, nil
		}
	}
	return none, fmt.Errorf("%w\n\nSHA-256 выбранного файла\n%s", badInput, h)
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

func languageHint(id string) string {
	switch id {
	case "AFXP":
		return "В меню выбора языка выберите «Русский»."
	case "YFEP":
		return "В настройках Nintendo DS и в меню выбора языка игры выберите English."
	case "BE8P":
		return "В меню выбора языка игры выберите «РУССКИЙ»."
	case "YBSJ", "AEHE", "BO5E":
		return "В настройках Nintendo DS выберите English."
	case "AGSE", "AGFE":
		return "Русский язык включён по умолчанию."
	}
	return ""
}
