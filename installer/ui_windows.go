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

const title = "Nintendo DS и Wii   •   Русская альфа 0.10"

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
	filter := append(syscall.StringToUTF16("Игры Nintendo DS и Wii (*.nds, *.wbfs)"), syscall.StringToUTF16("*.nds;*.wbfs")...)
	filter = append(filter, 0)
	var d picker
	d.Size = uint32(unsafe.Sizeof(d))
	d.Filter = &filter[0]
	d.File = &f[0]
	d.MaxFile = uint32(len(f))
	d.Index = 1
	d.Title = u("Выберите распакованную игру")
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
		intro := "Выберите распакованный образ .nds или .wbfs одной из этих игр.\n"
		index, e := list()
		if e != nil {
			return e
		}
		for _, p := range index {
			intro += "\n•  " + p.Name + "    " + p.ID
		}
		if box(intro+"\n\nЗакройте эмулятор и сделайте резервную копию сохранения. Перевод частичный. Есть машинные реплики, надписи на исходном языке и непроверенные сцены. В 7th Dragon переведены часть вступления и несколько боевых сообщений.", 0x41) != 1 {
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
	if j.game.ID == "R8PP01" {
		if box("Super Paper Mario (PAL)\n\nСоздать папку с патчем для Dolphin?\n"+j.dst+"\n\nИсходный WBFS останется на месте. Для запуска понадобится английский язык Wii.", 0x24) != 6 {
			return nil
		}
		if e = j.run(); e != nil {
			return e
		}
		box("Готово. В Dolphin откройте файл\n"+j.dst+"\\SPM-RU.json\n\nВыберите английский язык консоли. Храните папку рядом с исходным WBFS.", 0x40)
		return nil
	}
	if box(fmt.Sprintf("%s  •  %s\n%s\n\nСоздать копию с частичным переводом?\n%s\n\nДля записи нужно %d МиБ. Исходная игра и сохранения останутся без изменений.", j.game.Name, j.game.ID, j.src, j.dst, (len(j.result)+(1<<20)-1)>>20), 0x24) != 6 {
		return nil
	}
	if e = j.run(); e != nil {
		return e
	}
	box("Готово. Записанная копия проверена.\n\n"+j.dst+"\n\nОткройте новую игру без восстановления мгновенного состояния старой версии. Для переноса прогресса сделайте копию обычного сохранения с именем нового образа, сохранив расширение .sav или .dsv.", 0x40)
	return nil
}
func main() {
	runtime.LockOSThread()
	if e := run(); e != nil {
		box("Установка не завершена.\n\n"+e.Error(), 0x10)
	}
}
