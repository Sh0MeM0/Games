package main

import (
	"fmt"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	user32    = syscall.NewLazyDLL("user32.dll")
	message   = user32.NewProc("MessageBoxW")
	dlg       = syscall.NewLazyDLL("comdlg32.dll")
	choose    = dlg.NewProc("GetOpenFileNameW")
	errorCode = dlg.NewProc("CommDlgExtendedError")
)

const title = "Nintendo DS   •   Шесть RPG   •   Русификатор " + packageVersion

func u(s string) *uint16 { v, _ := syscall.UTF16PtrFromString(s); return v }
func box(s string, flags uintptr) uintptr {
	ret, _, _ := message.Call(0, uintptr(unsafe.Pointer(u(s))), uintptr(unsafe.Pointer(u(title))), flags|0x10000)
	return ret
}

type picker struct {
	Size                           uint32
	Owner, Instance                uintptr
	Filter, Custom                 *uint16
	Max, Index                     uint32
	File                           *uint16
	MaxFile                        uint32
	Filename                       *uint16
	MaxName                        uint32
	Dir, Title                     *uint16
	Flags                          uint32
	Offset, Ext                    uint16
	Default                        *uint16
	Data, Hook, Template, Reserved uintptr
	Reserve, FlagsEx               uint32
}

func pick() (string, error) {
	var f [32768]uint16
	filter := append(syscall.StringToUTF16("Игры Nintendo DS (*.nds)"), syscall.StringToUTF16("*.nds")...)
	filter = append(filter, 0)
	var d picker
	d.Size = uint32(unsafe.Sizeof(d))
	d.Filter = &filter[0]
	d.File = &f[0]
	d.MaxFile = uint32(len(f))
	d.Index = 1
	d.Title = u("Выберите исходный образ USA или русскую копию предыдущей версии")
	d.Flags = 0x80000 | 0x1800 | 0x08 | 4
	result, _, _ := choose.Call(uintptr(unsafe.Pointer(&d)))
	runtime.KeepAlive(&d)
	if result == 0 {
		v, _, _ := errorCode.Call()
		if v != 0 {
			return "", fmt.Errorf("Не удалось открыть окно выбора файла. Код 0x%X.", v)
		}
		return "", nil
	}
	return syscall.UTF16ToString(f[:]), nil
}
func run() error {
	var path string
	if len(os.Args) == 2 {
		path = os.Args[1]
	} else {
		intro := "Выберите распакованный образ .nds одной из шести игр.\n"
		index, e := list()
		if e != nil {
			return e
		}
		for _, p := range titles(index) {
			intro += "\n•  " + p.Name + "   (RU " + p.version() + ")"
		}
		if box(intro+"\n\nПодойдёт исходная версия USA или предыдущий перевод RU 0.2. Для Blue Dragon также подходит RU 0.2.1. Установщик сам выберет патч по контрольной сумме.\n\nЗакройте эмулятор и сделайте резервную копию сохранения. Переводы частичные. В играх остались английские надписи и диалоги, возможны ошибки.", 0x41) != 1 {
			return nil
		}
		path, e = pick()
		if e != nil || path == "" {
			return e
		}
	}
	j, e := prep(path)
	if e != nil {
		return e
	}
	if box(fmt.Sprintf("%s  •  %s\n%s\n\nСоздать копию с переводом RU %s?\n%s\n\nДля записи нужно %d МиБ. Исходная игра и сохранения останутся без изменений.", j.game.Name, j.game.ID, j.src, j.game.version(), j.dst, (len(j.result)+(1<<20)-1)>>20), 0x24) != 6 {
		return nil
	}
	if e = j.run(); e != nil {
		return e
	}
	box("Готово. Записанная копия проверена.\n\n"+j.dst+"\n\nОткройте новый образ без загрузки быстрого сохранения старой версии. Для переноса прогресса сделайте копию обычного сохранения с именем нового образа, сохранив расширение .sav или .dsv.", 0x40)
	return nil
}
func main() {
	runtime.LockOSThread()
	if e := run(); e != nil {
		box("Установка не завершена.\n\n"+e.Error(), 0x10)
	}
}
