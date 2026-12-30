// Fixed-origin transport for the EcoVodProekt desktop app. The sole IPC
// channel is the parent's pipes. The worker has no local listening socket,
// file API, browser profile, invitation decoder or access to the database.
package main

import (
	"bufio"
	"encoding/json"
	"os"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const host = "ecovodproekt-link.ecovpwork.chatgpt.site"
const limit = 512 * 1024

type request struct {
	ID      uint64            `json:"id"`
	Action  string            `json:"action"`
	Engine  string            `json:"engine"`
	Headers map[string]string `json:"headers"`
	Body    []byte            `json:"body"`
}
type response struct {
	ID     uint64 `json:"id"`
	Status uint32 `json:"status"`
	Type   string `json:"type"`
	Last   bool   `json:"last"`
	Body   []byte `json:"body"`
}

var action = regexp.MustCompile("^(time|diagnostic|find|online|register|poll|take|send|result|put|done|hints)$")
var header = regexp.MustCompile("^(content-type|x-eco-(hub|secret|id|part|last|lookup|locator|time|auth|public|signature|session|check))$")
var value = regexp.MustCompile("^[a-zA-Z0-9,./-]*$")

func system(name string) *syscall.LazyDLL {
	var dir [512]uint16
	n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	if n == 0 || n >= uintptr(len(dir)) {
		os.Exit(1)
	}
	return syscall.NewLazyDLL(syscall.UTF16ToString(dir[:]) + "\\" + name)
}

type backend struct {
	user                                                      bool
	open, connect, request, options, send, read, query, close *syscall.LazyProc
	session                                                   uintptr
}

var win = system("winhttp.dll")
var inet = system("wininet.dll")
var machine = &backend{false, win.NewProc("WinHttpOpen"), win.NewProc("WinHttpConnect"), win.NewProc("WinHttpOpenRequest"), win.NewProc("WinHttpSetOption"), win.NewProc("WinHttpSendRequest"), win.NewProc("WinHttpReadData"), win.NewProc("WinHttpQueryHeaders"), win.NewProc("WinHttpCloseHandle"), 0}
var profile = &backend{true, inet.NewProc("InternetOpenW"), inet.NewProc("InternetConnectW"), inet.NewProc("HttpOpenRequestW"), inet.NewProc("InternetSetOptionW"), inet.NewProc("HttpSendRequestW"), inet.NewProc("InternetReadFile"), inet.NewProc("HttpQueryInfoW"), inet.NewProc("InternetCloseHandle"), 0}
var mu sync.Mutex

func wide(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }
func (b *backend) set(h, key uintptr, v uint32) bool {
	ok, _, _ := b.options.Call(h, key, uintptr(unsafe.Pointer(&v)), 4)
	return ok != 0
}
func (b *backend) start() uintptr {
	mu.Lock()
	defer mu.Unlock()
	if b.session != 0 {
		return b.session
	}
	// Use Windows automatic proxy resolution, or the interactive user's
	// configured connection. Never prompt for passwords or ignore TLS errors.
	var access uintptr = 4 // WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY
	if b.user {
		access = 0
	} // INTERNET_OPEN_TYPE_PRECONFIG
	h, _, _ := b.open.Call(uintptr(unsafe.Pointer(wide("EcoVodProekt/1.4.19"))), access, 0, 0, 0)
	if h == 0 {
		return 0
	}
	if b.user {
		b.set(h, 2, 4500)
		b.set(h, 5, 11000)
		b.set(h, 6, 15500)
	} else {
		win.NewProc("WinHttpSetTimeouts").Call(h, 4000, 4500, 11000, 15500)
	}
	b.session = h
	return h
}
func (b *backend) field(h, key uintptr, custom string) string {
	var buf [512]uint16
	var size uint32 = uint32(len(buf) * 2)
	var ok uintptr
	if b.user {
		if custom != "" {
			copy(buf[:], syscall.StringToUTF16(custom))
		}
		ok, _, _ = b.query.Call(h, key, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0)
	} else {
		var name *uint16
		if custom != "" {
			name = wide(custom)
		}
		ok, _, _ = b.query.Call(h, key, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)), 0)
	}
	if ok == 0 || size > uint32(len(buf)*2) {
		return ""
	}
	return syscall.UTF16ToString(buf[:size/2])
}
func (b *backend) fetch(r *request, out *response) {
	if !action.MatchString(r.Action) || len(r.Body) > limit || len(r.Headers) > 16 {
		return
	}
	if len(r.Body) > 0 && r.Action != "put" && r.Action != "send" && r.Action != "diagnostic" {
		return
	}
	headers := ""
	for k, v := range r.Headers {
		if !header.MatchString(k) || len(v) > 4160 || !value.MatchString(v) {
			return
		}
		headers += k + ": " + v + "\r\n"
	}
	if len(headers) > 8192 {
		return
	}
	session := b.start()
	if session == 0 {
		return
	}
	var connection uintptr
	if b.user {
		connection, _, _ = b.connect.Call(session, uintptr(unsafe.Pointer(wide(host))), 443, 0, 0, 3, 0, 0)
	} else {
		connection, _, _ = b.connect.Call(session, uintptr(unsafe.Pointer(wide(host))), 443, 0)
	}
	if connection == 0 {
		return
	}
	defer b.close.Call(connection)
	method := "POST"
	if r.Action == "time" {
		method = "GET"
	}
	var flags uintptr = 0x00800000 // SECURE
	if b.user {
		// RELOAD, NO_CACHE_WRITE, NO_AUTO_REDIRECT, NO_COOKIES, NO_AUTH,
		// NO_UI, PRAGMA_NOCACHE, KEEP_CONNECTION.
		flags |= 0x80000000 | 0x04000000 | 0x00200000 | 0x00080000 | 0x00040000 | 0x00000200 | 0x100 | 0x00400000
	} else {
		flags |= 0x100
	}
	h, _, _ := b.request.Call(connection, uintptr(unsafe.Pointer(wide(method))), uintptr(unsafe.Pointer(wide("/v1/"+r.Action))), 0, 0, 0, flags, 0)
	if h == 0 {
		return
	}
	defer b.close.Call(h)
	if !b.user && !b.set(h, 63, 1|2|4) {
		return
	} // disable cookies, redirects and automatic authorization
	var hp *uint16
	if headers != "" {
		hp = wide(headers)
	}
	var payload *byte
	if len(r.Body) != 0 {
		payload = &r.Body[0]
	}
	size := uintptr(len(r.Body))
	var ok uintptr
	if b.user {
		ok, _, _ = b.send.Call(h, uintptr(unsafe.Pointer(hp)), uintptr(len(headers)), uintptr(unsafe.Pointer(payload)), size)
	} else {
		ok, _, _ = b.send.Call(h, uintptr(unsafe.Pointer(hp)), uintptr(len(headers)), uintptr(unsafe.Pointer(payload)), size, size, 0)
		if ok != 0 {
			ok, _, _ = win.NewProc("WinHttpReceiveResponse").Call(h, 0)
		}
	}
	runtime.KeepAlive(r.Body)
	if ok == 0 {
		return
	}
	var status, sz uint32
	sz = 4
	if b.user {
		ok, _, _ = b.query.Call(h, 19|0x20000000, uintptr(unsafe.Pointer(&status)), uintptr(unsafe.Pointer(&sz)), 0)
	} else {
		ok, _, _ = b.query.Call(h, 19|0x20000000, 0, uintptr(unsafe.Pointer(&status)), uintptr(unsafe.Pointer(&sz)), 0)
	}
	if ok == 0 || status < 200 || status > 599 {
		return
	}
	kind := strings.ToLower(strings.TrimSpace(strings.SplitN(b.field(h, 1, ""), ";", 2)[0]))
	if kind != "application/json" && kind != "application/octet-stream" && kind != "text/html" {
		kind = "other"
	}
	out.Type = kind
	if status >= 300 || status == 204 || kind == "text/html" {
		out.Status = status
		return
	}
	out.Last = b.field(h, 65535, "x-eco-last") == "1"
	max := 16384
	if kind == "application/octet-stream" {
		max = limit
	}
	var block [16384]byte
	for {
		var n uint32
		ok, _, _ = b.read.Call(h, uintptr(unsafe.Pointer(&block[0])), uintptr(len(block)), uintptr(unsafe.Pointer(&n)))
		if ok == 0 || len(out.Body)+int(n) > max {
			return
		}
		if n == 0 {
			break
		}
		out.Body = append(out.Body, block[:n]...)
	}
	out.Status = status
}

func main() {
	runtime.GOMAXPROCS(2)
	input := bufio.NewScanner(os.Stdin)
	input.Buffer(make([]byte, 8192), 750000)
	output := json.NewEncoder(os.Stdout)
	var writer sync.Mutex
	slots := make(chan struct{}, 16)
	for input.Scan() {
		var r request
		if json.Unmarshal(input.Bytes(), &r) != nil || r.ID == 0 {
			return
		}
		slots <- struct{}{}
		go func(r request) {
			defer func() { <-slots }()
			out := response{ID: r.ID}
			if r.Engine == "windows" {
				machine.fetch(&r, &out)
			} else if r.Engine == "user" {
				profile.fetch(&r, &out)
			}
			writer.Lock()
			if output.Encode(out) != nil {
				os.Exit(1)
			}
			writer.Unlock()
		}(r)
	}
	// Parent exit or a closed pipe ends every request, including long polls.
}
