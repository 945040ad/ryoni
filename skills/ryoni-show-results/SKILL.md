---
name: ryoni-show-results
description: Use when a result is easier to see than to read, such as a chart, comparison, diagram, image, audio clip or finished file.
---

# Showing results in chat

`ryoni_show` puts a result in the conversation. Pass a short `title`, and `html` for something you build or `path` for a file that already exists. `height` is optional.

## What to show

- **Numbers over time, or several things compared:** a chart. A few numbers are fine as a sentence or a small Markdown table.
- **A layout, flow or design choice:** a small HTML page.
- **Audio, an image, a document or other finished file:** pass its full `path`. A path in your text shows nothing.

Make sure the file exists and opens before you show it.

## Building a chart or page

- Write one self-contained HTML page with inline CSS and SVG. Do not load scripts, fonts or data from the web, and do not start a server.
- Use the app's theme colours if the tool describes them. Otherwise set your own text and background colours, readable in light and dark.
- Start bars at zero. Label the axes with units, name the series directly, and use one colour unless colour carries meaning.
- Let it fit a narrow panel without scrolling sideways.

## Around it

Say the main finding in one sentence, and where the data came from. Do not repeat the chart in words. Show one thing per point you are making. If `ryoni_show` fails, give the numbers as a table and say why.
