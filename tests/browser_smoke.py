"""Exercise the shipped application against its built distribution in Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
origin = "https://coolcode.ca/evidencelab/"
assert [n.text for n in ElementTree.parse(root / "dist/sitemap.xml").findall(".//{*}loc")] == [origin, origin+"cite-a-pdf/"]

with ThreadingHTTPServer(("127.0.0.1",0), partial(SimpleHTTPRequestHandler,directory=root / "dist")) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        errors = []
        for width in (320, 1150):
            page = browser.new_page(viewport={"width":width,"height":844}, permissions=['clipboard-read','clipboard-write'])
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.goto(base + '/')
            assert page.locator('link[rel=canonical]').get_attribute('href') == origin
            assert 'April 20' in page.locator('#preview').inner_text()
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.locator('#bridge-release').click()
            page.locator('#verify-case').wait_for()
            assert 'PDF p. 2' in page.locator('#case-citation').inner_text()
            page.locator('#verify-case').click()
            assert 'Allain Creek' in page.locator('#detail-text mark').inner_text()
            page.locator('#note').fill('Check the printed page number')
            page.locator('#save-note').click()
            page.locator('#close-detail').click()
            page.locator('#case-choice button[value=tidal]').click()
            page.locator('#bridge-release').click()
            page.get_by_role('button',name='Inspect PDF page 3').click()
            assert 'Annapolis Tidal Gate' in page.locator('#detail-text mark').inner_text()
            page.locator('#close-detail').click()
            assert page.locator('#brief-pages li').count() == 2
            with page.expect_download() as download:
                page.locator('#export-brief').click()
            brief = Path(download.value.path()).read_text()
            assert 'openinformation.novascotia.ca' in brief and 'PDF p. 2' in brief and 'PDF p. 3' in brief
            assert 'Check the printed page number' in brief and '2017-09-13' in brief
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

            page.goto(base + '/?example=south#example')
            assert 'ANT068' in page.locator('#preview').inner_text()
            page.locator('#bridge-release').click()
            page.locator('#second-page').click()
            assert '2015-12-08' in page.locator('#detail-text mark').inner_text()
            page.locator('#close-detail').click()
            page.locator('#view-example-brief').click()
            page.locator('#copy-text').click()
            page.get_by_text('Evidence brief copied.').wait_for()
            text = page.evaluate('navigator.clipboard.readText()')
            assert 'PDF p. 19' in text and 'PDF p. 20' in text and 'Intended for Public Use' not in text
            assert '2019-07-26' in text and '2015-12-08' in text
            assert 'MacDONALD BRIDGE' in text and 'ANN001' not in text

            # Open a local file. Declining replacement must leave the old brief intact.
            path = root / 'dist/2020-00906-TIR_PublicPackage.pdf'
            local = dict(name='private-report.pdf', mimeType='application/pdf', buffer=path.read_bytes())
            page.once('dialog',lambda d:d.dismiss())
            page.locator('#file').set_input_files(local)
            assert page.locator('#brief-pages li').count() == 2
            requests = []
            page.on('request',lambda req:requests.append(req))
            page.once('dialog',lambda d:d.accept())
            page.locator('#file').set_input_files(local)
            page.locator('#results').wait_for()
            assert page.locator('#end').input_value() == '25'
            assert page.locator('#brief-pages li').count() == 0
            assert page.locator('#case-result').is_hidden()
            page.fill('#search','ANT068')
            page.locator('#show-page-20').click()
            assert page.locator('#detail-text mark').inner_text() == 'ANT068'
            page.locator('#detail-text').evaluate("""node=>{
              const r=document.createRange(), t=node.querySelector('mark').firstChild;
              r.setStart(t,0);r.setEnd(t,6);
              const s=getSelection();s.removeAllRanges();s.addRange(r);
            }""")
            page.locator('#pin-excerpt').click()
            page.locator('#close-detail').click()
            assert page.locator('#brief-pages blockquote').inner_text() == 'ANT068'
            assert 'private-report.pdf' in page.locator('#brief-pages').inner_text()
            assert all(req.method == 'GET' and req.url.startswith((base+'/vendor/','blob:')) for req in requests), requests
            assert 'private-report' not in page.url and 'ANT068' not in page.url
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.close()
        guide = browser.new_page(java_script_enabled=False,viewport={'width':320,'height':800})
        guide.goto(base+'/cite-a-pdf/')
        assert guide.locator('link[rel=canonical]').get_attribute('href') == origin+'cite-a-pdf/'
        assert 'PDF page 19' in guide.inner_text('blockquote')
        assert guide.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        assert not errors, errors
        browser.close()
    server.shutdown()
