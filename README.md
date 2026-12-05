# Evidence Lab

[Open Evidence Lab](https://coolcode.ca/evidencelab/) to investigate selectable text in a local PDF. The built-in case opens the full, unaltered [Nova Scotia release 2020-00906-TIR](https://openinformation.novascotia.ca/d/8psg-54u5), a public response about the latest provincial bridge inspections as of June 1, 2020. The source document is © Crown copyright, Province of Nova Scotia. [Original PDF](https://openinformation.novascotia.ca/api/views/8psg-54u5/files/d1162ffb-acd0-4911-8983-5074ef4c8bd9?download=true&filename=2020-00906-TIR_PublicPackage.pdf) · [Reproduction terms](https://www.novascotia.ca/copyright).

<!-- coolcode:guide -->
Try the South River example. A bridge inspection record starts on PDF page 19 and continues on page 20. Build the example brief to collect both passages, inspect the highlighted lines and copy the citations for an email. Use your own searchable PDF to do the same with a complaint, report or meeting record.
<!-- /coolcode:guide -->

[See a finished note and the steps to make one](https://coolcode.ca/evidencelab/cite-a-pdf/). The [two-page example](https://coolcode.ca/evidencelab/?example=south#example) uses ANT068 at South River. Select a different example to see the Allain Creek record on PDF page 2 or Annapolis Tidal Gate on page 3. The preview uses reviewed dates. Building a brief extracts and checks the matching lines against the actual disclosure. It adds the excerpts without replacing a different excerpt you already saved.

For a parliamentary example, follow the question about tugboat contract litigation to the department’s written reply. Download the reply and open physical page 2 in Evidence Lab to pin the French passage giving the legal costs. [Open the exchange in Committee Receipt](https://coolcode.ca/committeereceipt/#tugboat-legal-costs).

Choose or drop a PDF, to analyze the first 25 physical pages automatically. Extend the range as needed. Search for phrases or names, open cited pages in the browser PDF viewer, and keep notes alongside the extracted text.

Pin pages from the search results or the page detail. Select text in the detail and choose **Pin highlighted text** to attach an excerpt. A page can hold one pinned excerpt, which you can replace or remove. Open the **Evidence brief** to review pinned citations, excerpts and saved notes, then copy plain text for an email, copy Markdown or download a Markdown file. Unpinning clears the excerpt and keeps the saved research note. The separate JSON download continues to include metadata, page numbers, dates, reference counts and notes without PDF text.

The PDF, password and analysis stay in the current browser tab. Pins and notes last for that tab session and clear when another PDF is opened. Very large PDFs can be split into files of 160 MB or less and scanned in smaller page ranges. Image-only pages need a searchable text layer created separately. Section counts refer to written mentions, and date recognition covers ISO and common English spellings. Repeated text can reflect a duplicate page or a standardized form, so check the cited pages.

## Build locally

Run `python3 scripts/build.py` and `python3 -m http.server 8000 --directory dist`. Open [localhost:8000](http://localhost:8000/) in a current browser. Run `node --test tests/analysis.test.mjs` to check the analysis functions.

The build validates and copies the pinned [Mozilla PDF.js](https://github.com/mozilla/pdf.js) distribution, licensed under Apache 2.0. The generated site includes the PDF.js notice, its bundled font notices, and the 230-page original release. The build verifies the SHA-256 of the PDF against the reviewed copy. Each example scans a short range. Set another page range to inspect the rest. All other application code runs via relative paths. The deployment workflow publishes the generated directory to GitHub Pages.

Run `python3 tests/browser_smoke.py` with Playwright and Chromium installed after building. Set `CHROMIUM_PATH` to use a local browser binary. Push to main for the existing Pages workflow. Verify the tool, the worked guide and `sitemap.xml` after deployment.

## Expand the examples

Edit `web/cases.mjs` to add a reviewed structure ID, name, search range, two dated inspection rows and a short explanation. Use physical page numbers. Keep the rows together when they share a page, since the excerpt spans both lines. Check the original table and the PDF.js text, then test the example link, pinning and export. If replacing the release, review its reuse terms and update the source URL, checksum, filename, examples, credits, guide and tests together. There is no scheduled collection.
