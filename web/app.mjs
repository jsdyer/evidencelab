import {bridgeCases,release,filename,supportingRows} from './cases.mjs';
import { getDocument, GlobalWorkerOptions } from './vendor/pdf.mjs';
import { analyzePage, collectFindings, evidenceBriefText, evidenceBriefMarkdown, excerpt, extractPageText, normalize, pageCitation } from './analysis.mjs';

const $ = (id) => document.getElementById(id);
const vendor = (path) => new URL(`./vendor/${path}`, import.meta.url).href;
GlobalWorkerOptions.workerSrc = vendor('pdf.worker.mjs');

const maximumBytes = 160 * 1024 * 1024;
const pageSize = 25;
const dateSize = 30;
let version = 0;
let task;
let pdf;
let originalUrl;
let documentName;
let metadata = {};
let pages = new Map();
let notes = new Map();
let pinned = new Map();
let pendingExcerpt = '';
let index;
let pageOffset = 0;
let dateCount = dateSize;
let selectedPage;
let detailTrigger;
let unlock;
let scanning = false;
let stopped = false;
let activeCase;
let caseKey = 'allain';

function canReplace() {
  return (!pinned.size && !notes.size) || confirm('Opening another PDF clears your pins and notes. Cancel to copy or download them first. Open another PDF?');
}

function formatNumber(value) {
  return value.toLocaleString('en-CA');
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function setStatus(id, message, error = false) {
  $(id).textContent = message;
  $(id).classList.toggle('error', error);
}

function hidePassword() {
  unlock = undefined;
  $('password-row').hidden = true;
  $('password').value = '';
}

async function openFile(filePromise, initialRange = null, example = null) {
  const active = ++version;
  activeCase = example;
  $('case-result').hidden = true;
  $('detail').close();
  $('workbench').hidden = true;
  $('results').hidden = true;
  hidePassword();
  if (originalUrl) URL.revokeObjectURL(originalUrl);
  if (task) task.destroy().catch(() => {});
  task = undefined;
  pdf = undefined;
  originalUrl = undefined;
  metadata = {};
  pages = new Map();
  notes = new Map();
  pinned = new Map();
  pendingExcerpt = '';
  index = undefined;
  pageOffset = 0;
  dateCount = dateSize;
  selectedPage = undefined;
  detailTrigger = undefined;
  scanning = false;
  stopped = false;
  $('metadata').open = false;
  $('search').value = example?.term || '';
  $('filter').value = 'all';
  renderBrief();
  for (const id of ['metadata-list','dates','sections','repeats','stats']) $(id).replaceChildren();
  $('document-name').textContent = '';
  $('citation').textContent = '';
  $('detail-text').textContent = '';
  $('note').value = '';
  $('pages').replaceChildren();
  setStatus('scan-status', '');
  setStatus('status', 'Opening PDF…');

  try {
    const file = await filePromise;
    if (!file.size) throw new Error('The PDF is empty.');
    if (file.size > maximumBytes) throw new Error('This PDF exceeds the 160 MB browser limit. Split it into smaller files and try again.');
    const data = new Uint8Array(await file.arrayBuffer());
    if (active !== version) return;

    task = getDocument({
      data,
      cMapUrl: vendor('cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: vendor('standard_fonts/'),
      useWasm: false,
      enableXfa: false,
    });
    task.onPassword = (update, reason) => {
      if (active !== version) return;
      unlock = update;
      $('password-row').hidden = false;
      $('password').focus();
      setStatus('status', reason === 2 ? 'That password did not unlock the PDF.' : 'This PDF requires a password.', reason === 2);
    };
    const opened = await task.promise;
    if (active !== version) return;
    pdf = opened;
    hidePassword();
    documentName = file.name;
    originalUrl = URL.createObjectURL(file);
    $('open-original').href = originalUrl;
    $('document-name').textContent = documentName;
    $('start').max = pdf.numPages;
    $('end').max = pdf.numPages;
    $('start').value = initialRange?.[0] ?? 1;
    $('end').value = Math.min(initialRange?.[1] ?? 25, pdf.numPages);
    syncScanControls();
    $('workbench').hidden = false;
    setStatus('status', `Opened ${formatNumber(pdf.numPages)} pages. Use the controls below to include more pages.`);
    if (!example) $('document').focus();
    await scan();
    if (active !== version) return;

    const attributes = await opened.getMetadata().catch(() => ({}));
    if (active !== version) return;
    for (const [key, label] of Object.entries({
      Title: 'Title', Author: 'Author', Subject: 'Subject', Creator: 'Creator', Producer: 'Producer',
      CreationDate: 'Creation date', ModDate: 'Modification date', PDFFormatVersion: 'PDF version',
    })) {
      const value = attributes.info?.[key];
      if (typeof value === 'string' && value.trim()) metadata[label] = value.trim();
    }
    $('metadata-list').replaceChildren(...Object.entries(metadata).flatMap(([label, value]) => [
      element('dt', label), element('dd', value),
    ]));
    if (!Object.keys(metadata).length) {
      $('metadata-list').append(element('dt', 'Fields'), element('dd', 'No document metadata was extracted.'));
    }
  } catch (error) {
    if (active !== version) return;
    hidePassword();
    setStatus('status', error.message || 'The browser could not read this file as a PDF.', true);
  }
}

function syncScanControls() {
  $('start').disabled = scanning;
  $('end').disabled = scanning;
  $('scan').disabled = scanning;
  $('stop').hidden = !scanning;
  $('progress').hidden = !scanning;
}

async function scan() {
  if (!pdf || scanning) return;
  const start = Number($('start').value);
  const end = Number($('end').value);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || start > end || end > pdf.numPages) {
    setStatus('scan-status', `Choose a start and end page between 1 and ${formatNumber(pdf.numPages)}.`, true);
    return;
  }

  const active = version;
  const source = pdf;
  const total = end - start + 1;
  const progress = $('progress');
  progress.max = total;
  progress.value = 0;
  scanning = true;
  stopped = false;
  syncScanControls();

  for (let number = start; number <= end; number++) {
    if (active !== version || stopped) break;
    if (!pages.has(number) || pages.get(number).error) {
      let page;
      try {
        page = await source.getPage(number);
        const { items } = await page.getTextContent();
        if (active !== version) return;
        pages.set(number, analyzePage(number, extractPageText(items)));
      } catch {
        if (active !== version) return;
        pages.set(number, analyzePage(number, '', 'Could not extract text from this page.'));
      } finally {
        page?.cleanup();
      }
    }
    progress.value = number - start + 1;
    if (number === start || number % 10 === 0) {
      setStatus('scan-status', `Analyzing page ${formatNumber(number)} of ${formatNumber(end)}…`);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (active !== version) return;
  const all = [...pages.values()].sort((a, b) => a.number - b.number);
  index = collectFindings(all);
  scanning = false;
  syncScanControls();
  const withText = all.filter(({ text }) => text).length;
  const failures = all.filter(({ error }) => error).length;
  const messages = [
    stopped ? 'Analysis stopped.' : 'Analysis complete.',
    `${formatNumber(all.length)} pages analyzed, ${formatNumber(withText)} with selectable text.`,
  ];
  if (failures) messages.push(`${formatNumber(failures)} pages could not be read.`);
  if (all.length && !withText) messages.push('Try a copy with a searchable text layer.');
  setStatus('scan-status', messages.join(' '), all.length > 0 && !withText);
  $('results').hidden = !all.length;
  renderStats(all);
  renderIndexes();
  renderPages(true);

}

function renderStats(all) {
  const counts = [
    [all.length, 'Analyzed pages'],
    [index.dates.length, 'Distinct dates'],
    [index.sections.reduce((total, { count }) => total + count, 0), 'Section mentions'],
    [index.repeats.length, 'Repeated page groups'],
  ];
  $('stats').replaceChildren(...counts.map(([count, label]) => {
    const card = element('div', '', 'stat');
    card.append(element('strong', formatNumber(count)), element('span', label));
    return card;
  }));
}

function renderIndex(container, entries, missing) {
  container.replaceChildren();
  if (!entries.length) {
    container.append(element('p', missing, 'muted'));
    return;
  }
  for (const { key, count, pages: pageNumbers } of entries) {
    const line = element('div', '', 'index-line');
    const links = element('div', '', 'row');
    const more = pageNumbers.length > 12;
    const visiblePages = more ? pageNumbers.slice(0, 12) : pageNumbers;
    const pageButton = (number) => button(`p. ${number}`, () => showPage(number));
    links.append(...visiblePages.map(pageButton));
    if (more) {
      const expand = button(`+${pageNumbers.length - 12} pages`, () => {
        expand.replaceWith(...pageNumbers.slice(12).map(pageButton));
      });
      links.append(expand);
    }
    line.append(element('strong', key), element('small', count ? `${count} mention${count === 1 ? '' : 's'}` : ''), links);
    container.append(line);
  }
}

function renderIndexes() {
  renderIndex($('dates'), index.dates.slice(0, dateCount), 'No dates were recognized in these pages.');
  $('more-dates').hidden = dateCount >= index.dates.length;
  renderIndex($('sections'), index.sections, 'No written section references were recognized.');
  renderIndex($('repeats'), index.repeats.map((pages) => ({ key: `${pages.length} matching pages`, pages })), 'No matching page text was found.');
}

function renderPages(reset = false) {
  if (!index) return;
  if (reset) pageOffset = 0;
  const query = normalize($('search').value).toLocaleLowerCase();
  const filter = $('filter').value;
  const repeats = new Set(index.repeats.flat());
  const filters = {
    sections: (page) => Object.keys(page.sections).length,
    dates: (page) => Object.keys(page.dates).length,
    repeats: (page) => repeats.has(page.number),
    empty: (page) => !page.text,
    saved: (page) => notes.has(page.number),
    pinned: (page) => pinned.has(page.number),
    all: () => true,
  };
  const matches = [...pages.values()]
    .filter((page) => filters[filter](page) && (!query || page.searchable.includes(query)))
    .sort((a, b) => a.number - b.number);
  if (pageOffset >= matches.length) pageOffset = Math.max(0, Math.floor((matches.length - 1) / pageSize) * pageSize);
  const visible = matches.slice(pageOffset, pageOffset + pageSize);
  $('pages').replaceChildren(...visible.map((page) => {
    const item = element('li');
    const heading = element('div', '', 'row');
    const number = page.number;
    const pin = button(pinned.has(number) ? 'Pinned' : 'Pin page', () => {
      updatePin(number, pinned.has(number) ? null : '');
      ($('pin-' + number) ?? $('filter')).focus({ preventScroll: true });
    });
    pin.id = 'pin-' + number;
    pin.setAttribute('aria-label', `Pin PDF page ${number}`);
    pin.setAttribute('aria-pressed', String(pinned.has(number)));
    const open = button(`Page ${number}`, () => showPage(number));
    open.id = 'show-page-' + number;
    heading.append(open, pin);
    if (repeats.has(page.number)) heading.append(element('span', 'Repeated text', 'chip'));
    if (notes.has(page.number)) heading.append(element('span', 'Saved note', 'chip'));
    item.append(heading, element('p', page.error || excerpt(page, query) || 'No selectable text on this page.', 'muted'));
    return item;
  }));
  setStatus('page-status', matches.length
    ? `Showing ${formatNumber(pageOffset + 1)}–${formatNumber(pageOffset + visible.length)} of ${formatNumber(matches.length)} matching pages.`
    : 'No pages match the current filters.');
  $('pager').hidden = matches.length <= pageSize;
  $('previous').disabled = !pageOffset;
  $('next').disabled = pageOffset + pageSize >= matches.length;
}

function showPage(number, preferredQuote = '') {
  const page = pages.get(number);
  if (!page) return;
  selectedPage = number;
  detailTrigger = document.activeElement;
  $('detail-title').textContent = `PDF page ${number}`;
  $('citation').textContent = pageCitation(documentName, number);
  $('open-page').href = `${originalUrl}#page=${number}`;
  $('detail-text').textContent = page.error || page.text || 'No selectable text on this page.';
  $('note').value = notes.get(number) || '';
  $('copy-status').textContent = '';
  $('note-status').textContent = '';
  pendingExcerpt = '';
  syncPinDetail();
  $('detail').showModal();
  $('detail').scrollTop = 0;
  const text = $('detail-text');
  text.scrollTop = 0;
  const quote = preferredQuote || pinned.get(number);
  const query = normalize($('search').value);
  let position = quote ? page.text.indexOf(quote) : -1;
  let length = quote?.length || 0;
  if (position < 0 && query && query.length <= 512) {
    // Locate ordinary matches in the original, retaining the PDF line breaks.
    const pattern = query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replaceAll(' ','\\s+');
    const match = new RegExp(pattern,'iu').exec(page.text);
    if (match) { position = match.index; length = match[0].length; }
  }
  if (position >= 0) {
    const mark = element('mark',page.text.slice(position,position+length));
    text.replaceChildren(page.text.slice(0,position),mark,page.text.slice(position+length));
    text.scrollTop = mark.getBoundingClientRect().top-text.getBoundingClientRect().top-20;
  }
}

function briefEntries() {
  return [...pinned.entries()].sort(([a], [b]) => a - b).map(([page, quote]) => ({
    page, quote, note: notes.get(page) ?? '',
  }));
}

function renderBrief() {
  const entries = briefEntries();
  $('brief-link').textContent = `Evidence brief (${formatNumber(entries.length)})`;
  const hasEntries = entries.length > 0;
  $('brief-empty').hidden = hasEntries;
  $('copy-text').disabled = !hasEntries;
  $('copy-brief').disabled = !hasEntries;
  $('export-brief').disabled = !hasEntries;
  setStatus('brief-status', '');
  $('brief-pages').replaceChildren(...entries.map(({ page, quote, note }) => {
    const item = element('li');
    const header = element('div', '', 'row between');
    const remove = button('Unpin', () => {
      updatePin(page, null);
      ($('brief-pages').querySelector('button') ?? $('brief-link')).focus({ preventScroll: true });
    });
    remove.setAttribute('aria-label', `Unpin PDF page ${page} from brief`);
    header.append(button(`Page ${page}`, () => showPage(page)), remove);
    item.append(header, element('p', pageCitation(documentName, page), 'meta'));
    if (quote) item.append(element('blockquote', quote, 'brief-excerpt'));
    if (note) item.append(element('p', note, 'brief-note'));
    return item;
  }));
}

function syncPinDetail() {
  const quote = pinned.get(selectedPage);
  $('pin-detail').setAttribute('aria-pressed', String(pinned.has(selectedPage)));
  $('pin-excerpt').textContent = quote ? 'Replace excerpt with selection' : 'Pin highlighted text';
  $('pin-excerpt').disabled = !pendingExcerpt;
  $('remove-excerpt').hidden = !quote;
  const messages = [];
  if (pendingExcerpt) messages.push(`${formatNumber(pendingExcerpt.length)} characters selected.`);
  if (quote) messages.push(`Excerpt in brief · ${formatNumber(quote.length)} characters.`);
  if (!messages.length) messages.push('Select text above to attach an excerpt to this page.');
  setStatus('excerpt-status', messages.join(' '));
}

function updatePin(page, quote) {
  if (!pages.has(page)) return;
  if (quote === null) pinned.delete(page);
  else pinned.set(page, quote);
  renderBrief();
  renderPages();
  if ($('detail').open && selectedPage === page) syncPinDetail();
}

function downloadReport(text, format, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: format }));
  const link = element('a');
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportFindings() {
  if (!index) return;
  const results = {
    file: documentName,
    totalPages: pdf.numPages,
    metadata,
    dates: index.dates,
    sectionReferences: index.sections,
    repeatedPageText: index.repeats,
    analyzedPages: [...pages.keys()].sort((a, b) => a - b),
    notes: [...notes.entries()].sort(([a], [b]) => a - b).map(([page, text]) => ({
      page, citation: pageCitation(documentName, page), text,
    })),
  };
  downloadReport(JSON.stringify(results, null, 2), 'application/json', 'evidence-findings.json');
}

$('choose').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  if (file && canReplace()) openFile(Promise.resolve(file));
  $('file').value = '';
});
function dateLabel(iso) {
  return new Date(iso+'T00:00:00Z').toLocaleDateString('en-CA',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
}

function selectExample(key) {
  caseKey = Object.hasOwn(bridgeCases,key) ? key : 'allain';
  const example = bridgeCases[caseKey];
  for (const choice of $('case-choice').children) choice.setAttribute('aria-pressed',String(choice.value === caseKey));
  $('example-link').href = '?example='+caseKey+'#example';
  const rows = element('div','','sample-rows');
  for (const [number,level,iso] of example.rows) {
    const line = element('div','','sample-row');
    const page = element('a','PDF page '+number+' ↗');
    page.href = './'+filename+'#page='+number;
    page.target = '_blank';
    page.rel = 'noopener noreferrer';
    page.setAttribute('aria-label','Open original PDF page '+number+' in another tab (3.8 MB)');
    line.append(element('span',level+' inspection'),element('strong',dateLabel(iso)),page);
    rows.append(line);
  }
  $('preview').replaceChildren(element('h3',example.question),
    element('p',example.term+' · '+example.id,'source'),rows,element('p',example.finding));
}

for (const [key,example] of Object.entries(bridgeCases)) {
  const choice = button(example.label,() => {
    selectExample(key);
    history.replaceState(null,'',$('example-link').href);
  });
  choice.value = key;
  $('case-choice').append(choice);
}
const readSelection = () => selectExample(new URLSearchParams(location.search).get('example'));
readSelection();
window.addEventListener('popstate',readSelection);

$('bridge-release').addEventListener('click', async () => {
  const example = bridgeCases[caseKey];
  if (scanning) {
    $('scan-status').scrollIntoView({block:'center'});
    return;
  }
  if (!activeCase && !canReplace()) return;
  for (const choice of $('case-choice').children) choice.disabled = true;
  $('bridge-release').disabled = true;
  $('bridge-release').textContent = 'Finding the two rows…';
  const expectedVersion = activeCase && pdf ? version : version+1;
  try {
    if (activeCase && pdf) {
      activeCase = example;
      $('case-result').hidden = true;
      $('search').value = example.term;
      $('filter').value = 'all';
      $('start').value = example.range[0];
      $('end').value = example.range[1];
      await scan();
    } else {
      await openFile(fetch('./'+filename).then(async response => {
        if (!response.ok) throw Error('Could not load the bridge release. Download it from the release record and open it here.');
        return new File([await response.blob()],filename,{type:'application/pdf'});
      }),example.range,example);
    }
    if (version !== expectedVersion) return;
    if (!pdf) {
      $('status').scrollIntoView({block:'center'});
      return;
    }
    const rows = supportingRows(example,pages);
    if (!rows) {
      setStatus('status','Could not verify both rows. Try the example again or inspect the PDF directly.',true);
      $('status').scrollIntoView({block:'center'});
      return;
    }
    const numbers = [...rows.keys()];
    let kept = false;
    for (const [number,quote] of rows) {
      if (pinned.get(number) && pinned.get(number) !== quote) kept = true;
      else pinned.set(number,quote);
    }
    renderBrief();
    renderPages(true);
    $('case-question').textContent = 'Check the two matching rows';
    $('case-finding').textContent = 'The search found both '+example.id+' inspection rows. Check the highlighted lines against the original table before quoting them. '+
      (kept ? 'Your existing excerpts on these pages were kept.' : 'The example starts with the lines and page numbers pinned. You can edit the brief below.');
    $('case-citation').textContent = numbers.map(n => pageCitation(documentName,n)).join(' · ');
    $('verify-case').textContent = 'Inspect PDF page '+numbers[0];
    $('verify-case').onclick = () => showPage(numbers[0],rows.get(numbers[0]));
    $('second-page').hidden = numbers.length < 2;
    if (numbers.length > 1) {
      $('second-page').textContent = 'Inspect PDF page '+numbers[1];
      $('second-page').onclick = () => showPage(numbers[1],rows.get(numbers[1]));
    }
    $('case-result').hidden = false;
    $('case-result').focus();
  } finally {
    for (const choice of $('case-choice').children) choice.disabled = false;
    $('bridge-release').disabled = false;
    $('bridge-release').textContent = 'Build my example brief';
  }
});
$('unlock').addEventListener('click', () => {
  if (!unlock) return;
  const submit = unlock;
  const value = $('password').value;
  hidePassword();
  submit(value);
});
$('password').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('unlock').click();
});

for (const id of ['dragover', 'dragenter']) $('drop').addEventListener(id, (event) => {
  event.preventDefault();
  $('drop').classList.add('active');
});
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('active'));
$('drop').addEventListener('drop', (event) => {
  event.preventDefault();
  $('drop').classList.remove('active');
  const [file] = event.dataTransfer.files;
  if (file && canReplace()) openFile(Promise.resolve(file));
});

$('scan').addEventListener('click', scan);
$('stop').addEventListener('click', () => { stopped = true; });
$('search').addEventListener('input', () => renderPages(true));
$('filter').addEventListener('change', () => renderPages(true));
$('previous').addEventListener('click', () => { pageOffset -= pageSize; renderPages(); });
$('next').addEventListener('click', () => { pageOffset += pageSize; renderPages(); });
$('more-dates').addEventListener('click', () => { dateCount += dateSize; renderIndexes(); });
$('close-detail').addEventListener('click', () => $('detail').close());
$('detail').addEventListener('close', () => {
  if (detailTrigger && !detailTrigger.isConnected && !$('workbench').hidden) {
    ($('show-page-' + selectedPage) ?? $('brief-link')).focus({ preventScroll: true });
  }
});
$('copy-citation').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('citation').textContent);
    $('copy-status').textContent = 'Citation copied.';
  } catch {
    $('copy-status').textContent = 'Clipboard unavailable. Select and copy the citation above.';
  }
});
$('save-note').addEventListener('click', () => {
  const value = $('note').value.trim();
  if (value) notes.set(selectedPage, value);
  else notes.delete(selectedPage);
  $('note-status').textContent = value ? (pinned.has(selectedPage) ? 'Saved in the brief for this session.' : 'Saved for this session. Pin this page to include the note in your brief.') : 'Note cleared.';
  renderBrief();
  renderPages();
});
$('pin-detail').addEventListener('click', () => {
  pendingExcerpt = '';
  updatePin(selectedPage, pinned.has(selectedPage) ? null : '');
});
$('pin-excerpt').addEventListener('click', () => {
  if (pendingExcerpt) {
    const quote = pendingExcerpt;
    pendingExcerpt = '';
    updatePin(selectedPage, quote);
  }
});
$('remove-excerpt').addEventListener('click', () => {
  updatePin(selectedPage, '');
  $('pin-detail').focus({ preventScroll: true });
});
// Retain a selection from the extracted text while the user moves to its controls.
document.addEventListener('selectionchange', () => {
  if (!$('detail').open) return;
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const extracted = $('detail-text');
  pendingExcerpt = pages.get(selectedPage)?.text && extracted.contains(range.startContainer) && extracted.contains(range.endContainer)
    ? selection.toString().trim() : '';
  syncPinDetail();
});
$('detail-text').addEventListener('pointerdown', () => {
  pendingExcerpt = '';
  syncPinDetail();
});
$('export-brief').addEventListener('click', () => {
  if (pinned.size) downloadReport(evidenceBriefMarkdown(documentName, briefEntries(), activeCase ? release : undefined), 'text/markdown;charset=utf-8', 'evidence-brief.md');
});
for (const [id,format] of [['copy-brief',evidenceBriefMarkdown],['copy-text',evidenceBriefText]]) $(id).addEventListener('click', async () => {
  if (!pinned.size) return;
  const active = version;
  try {
    await navigator.clipboard.writeText(format(documentName, briefEntries(), activeCase ? release : undefined));
    if (active === version) setStatus('brief-status', 'Evidence brief copied.');
  } catch {
    if (active === version) setStatus('brief-status', 'Clipboard unavailable. Download the brief instead.', true);
  }
});
$('export').addEventListener('click', exportFindings);
