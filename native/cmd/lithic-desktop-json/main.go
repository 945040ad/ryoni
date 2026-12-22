// lithic-desktop-json exports the desktop's resolved look for native web renderers.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"image/color"
	"os"
	"reflect"
	"regexp"
	"strings"
	"time"

	"github.com/ryoku-dev/ryoku/docs/lithic/library/go/design"
	"github.com/ryoku-dev/ryoku/docs/lithic/library/go/palette"
	"github.com/ryoku-dev/ryoku/docs/lithic/library/go/tokens"
)

var capital = regexp.MustCompile("([A-Z])")

// each calls put with the name and value of every field of one group of a style file, under
// the name the web library gives it: Corner.MenuItem is --lithic-corner-menu-item.
func each(group string, fields any, put func(name string, value any)) {
	v := reflect.ValueOf(fields)
	for i := range v.NumField() {
		name := strings.ToLower(capital.ReplaceAllString(v.Type().Field(i).Name, "-$1"))
		put("--lithic-"+group+name, v.Field(i).Interface())
	}
}

func hex(c color.NRGBA) string { return fmt.Sprintf("#%02x%02x%02x%02x", c.R, c.G, c.B, c.A) }

func main() {
	watch := flag.Bool("watch", false, "write the initial look and subsequent changes as JSON lines")
	flag.Parse()
	encoder := json.NewEncoder(os.Stdout)
	write := func(desktop palette.Desktop) {
		if err := encodeLook(encoder, desktop); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	}
	if *watch {
		if err := palette.WatchDesktop(context.Background(), write, palette.WithInitialReading()); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	write(palette.ReadDesktop())
}

func encodeLook(encoder *json.Encoder, desktop palette.Desktop) error {
	roles := desktop.Roles
	planes := roles.Planes(desktop.Design)
	style := design.For(desktop.Design)
	// a style that sets its planes apart by tone rules them off with the fainter line
	edge := roles.Edge
	if style.Look.Layer {
		edge = roles.Vein
	}
	// a chosen row takes the style's own navigation paint; Lithic's is the solid sun, so its
	// rows take the selected-row wash instead (lithic/components.md, RowList and Rail)
	selection := roles.Container
	if on := style.Paint.NavOn; on != "sel" {
		selection = roles.Paint(on)
	}
	pal := map[string]color.NRGBA{
		"paper": planes.Pane, "rail": roles.Ground, "sidebar": planes.Side, "surface": planes.Card,
		"raised": roles.Stone3, "field": roles.Field, "hover": roles.Stone4, "nav-hover": roles.Stone4,
		"selection": selection, "ink": roles.Fg, "muted": roles.Fg2, "subtle": roles.Fg3,
		"line": roles.Vein, "edge": edge, "action": roles.Sel, "on-action": roles.OnSel,
		"focus": roles.Sel, "signal": roles.Sel, "signal-wash": roles.Container, "signal-quiet": roles.Fg3,
		"success": roles.Jade, "danger": roles.Jasper, "danger-fill": roles.Jasper, "warning": roles.Amber, "scrim": roles.Scrim,
		"native-pane-stroke": planes.PaneStroke, "native-card-stroke": planes.CardStroke,
	}
	variables := make(map[string]string, len(pal)+3)
	for name, c := range pal {
		variables["--"+name] = hex(c)
	}
	px := func(name string, value any) {
		if n, ok := value.(float32); ok {
			variables[name] = fmt.Sprintf("%gpx", n)
		}
	}
	each("corner", style.Corner, px)
	each("size", style.Size, px)
	each("alpha", style.Alpha, func(name string, value any) { variables[name] = fmt.Sprintf("%.3g%%", value.(float32)*100) })
	each("paint", style.Paint, func(name string, value any) { variables[name] = hex(roles.Paint(value.(string))) })
	each("motion", style.Motion, func(name string, value any) {
		switch v := value.(type) {
		case time.Duration:
			variables[name] = fmt.Sprintf("%dms", v.Milliseconds())
		case [4]float32:
			variables[name] = fmt.Sprintf("cubic-bezier(%g, %g, %g, %g)", v[0], v[1], v[2], v[3])
		}
	})
	snackbar := style.Shadow.Snackbar
	px("--lithic-shadow-snackbar-drop", snackbar.Drop)
	px("--lithic-shadow-snackbar-blur", snackbar.Blur)
	variables["--lithic-shadow-snackbar-alpha"] = fmt.Sprintf("%.3g%%", snackbar.Alpha*100)
	variables["--control-radius"] = fmt.Sprintf("%gpx", desktop.Design.Corner(tokens.CutSegment, 90, 28))
	variables["--native-panel-radius"] = fmt.Sprintf("%gpx", desktop.Design.Corner(tokens.CutLarge, 600, 440))

	output := struct {
		Design       string            `json:"design"`
		Dark         bool              `json:"dark"`
		ReduceMotion bool              `json:"reduceMotion"`
		Variables    map[string]string `json:"variables"`
	}{desktop.Design.String(), roles.Dark, desktop.ReduceMotion, variables}
	return encoder.Encode(output)
}
