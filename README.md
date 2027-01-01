# PDF Tear

Open a PDF as a spiral notebook, tear pages out, lay them on a desk and draw on them. Works by finger, stylus or mouse, right in the browser. The interface is in Hebrew.

- Swipe a page sideways to flip, pull it down to tear it out.
- Drag torn sheets around, side by side or overlapping.
- Pen, marker and eraser. Drawings stay on their sheet when it moves.
- Two fingers turning on a torn sheet rotate it.
- Put a sheet back in its own place, or before or after the page the notebook is open at.
- Everything is kept in the browser, and the menu saves the desk to a `.tear` file (the PDF and the drawings) and loads it back.
- Two fingers zoom and move the desk, a double tap zooms to a page.
- Hebrew and Arabic notebooks are bound on the right, others on the left. The menu switches sides.

The PDF never leaves the device: the page has no server and sends the file nowhere. The open file and the drawings are kept in the browser until the file is closed from the menu.

## Files

- `index.html`: the interface
- `app.js`: the desk, gestures, drawing and saving
- `sample.js`: the sample notebook

No build step: serve the folder as a static site.
After a change to `app.js` or `sample.js`, raise `?v=` in `index.html`, so that browsers fetch the new file.

## Third-party

- [pdf.js](https://github.com/mozilla/pdf.js) 3.11.174, Apache License 2.0 (`pdfjs-LICENSE.txt`)
- Playpen Sans Hebrew and Assistant fonts, SIL Open Font License (`fonts/`)
