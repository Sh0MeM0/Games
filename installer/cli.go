//go:build !windows

package main

import (
	"fmt"
	"os"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "Укажите путь к исходному файлу .nds или .wbfs.")
		os.Exit(2)
	}
	status := 0
	for _, f := range os.Args[1:] {
		j, err := prep(f)
		if err == nil {
			err = j.run()
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, f, err)
			status = 1
			continue
		}
		fmt.Println("Готово:", j.dst)
	}
	os.Exit(status)
}
