package main

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"testing"
)

func TestAllBPSCommands(t *testing.T) {
	source := bytes.Repeat([]byte("abcd0123456789ef"), 32)
	blob := []byte("BPS1")
	put := func(n int) {
		for n >= 128 {
			blob = append(blob, byte(n&127))
			n = (n >> 7) - 1
		}
		blob = append(blob, byte(n|128))
	}
	put(len(source))
	put(640)
	put(2)
	blob = append(blob, 'm', 'd')
	put((8 - 1) * 4)
	expected := append([]byte(nil), source[:8]...)
	put((3-1)*4 + 1)
	expected = append(expected, 'X', 'Y', 'Z')
	blob = append(blob, 'X', 'Y', 'Z')
	put((8-1)*4 + 2)
	put(20 * 2)
	expected = append(expected, source[20:28]...)
	put((8-1)*4 + 2)
	put((28-2)*2 + 1)
	expected = append(expected, source[2:10]...)
	put((200-1)*4 + 3)
	put(8 * 2)
	for i := 0; i < 200; i++ {
		expected = append(expected, expected[8+i])
	}
	put((413-1)*4 + 3)
	put((208-26)*2 + 1)
	for i := 0; i < 413; i++ {
		expected = append(expected, expected[26+i])
	}
	for _, data := range [][]byte{source, expected} {
		blob = binary.LittleEndian.AppendUint32(blob, crc32.ChecksumIEEE(data))
	}
	blob = binary.LittleEndian.AppendUint32(blob, crc32.ChecksumIEEE(blob))
	got, err := apply(source, blob)
	if err != nil || !bytes.Equal(got, expected) {
		t.Fatalf("incorrect BPS output %d %v", len(got), err)
	}
	for _, k := range []int{0, 4, len(blob) - 2} {
		blob[k] ^= 1
		if _, e := apply(source, blob); e == nil {
			t.Fatalf("invalid patch accepted %d", k)
		}
		blob[k] ^= 1
	}
	source[42] ^= 1
	if _, e := apply(source, blob); e == nil {
		t.Fatal("invalid source accepted")
	}
}
