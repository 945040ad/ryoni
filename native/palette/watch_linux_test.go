//go:build linux

package palette

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestWatchDesktopGroupsChangesAndStops(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "ryoku", "shell.json")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	replace := func(style string) {
		t.Helper()
		if err := os.WriteFile(path+".new", []byte(`{"theme":{"design":"`+style+`"}}`), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(path+".new", path); err != nil {
			t.Fatal(err)
		}
	}
	replace("lithic")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	looks, done := make(chan Desktop, 8), make(chan error, 1)
	go func() {
		done <- WatchDesktop(ctx, func(d Desktop) { looks <- d }, WithDirs(dir, dir, ""), WithEnv(false), WithInitialReading())
	}()
	next := func(want string) {
		t.Helper()
		select {
		case got := <-looks:
			if got.Design.String() != want {
				t.Fatalf("design = %s, want %s", got.Design, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("no reading for %s", want)
		}
	}
	next("lithic")
	replace("adwaita")
	replace("material")
	next("material")
	replace("material")
	select {
	case got := <-looks:
		t.Fatalf("same look was published again: %s", got.Design)
	case <-time.After(2 * settle):
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the watcher did not stop")
	}
}
