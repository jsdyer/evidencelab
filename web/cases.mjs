export const release = 'https://openinformation.novascotia.ca/d/8psg-54u5';
export const filename = '2020-00906-TIR_PublicPackage.pdf';

// The dates and descriptions below are editorial. Only attach excerpts that
// match the actual extracted rows in the checksum-verified disclosure.
export const bridgeCases = {
  allain: {
    label: 'Allain Creek',
    question: 'When were the two Allain Creek inspections?',
    id: 'ANN001', term: 'Allain Creek', range: [2,4],
    rows: [[2,'Level 1','2020-04-20'], [2,'Level 2','2019-07-16']],
    finding: 'Both dates are on PDF page 2. The table calls this page 1 because the PDF starts with a cover letter.',
  },
  tidal: {
    label: 'Annapolis Tidal Gate',
    question: 'How far apart were the two Tidal Gate inspections?',
    id: 'ANN026', term: 'Annapolis Tidal Gate', range: [2,4],
    rows: [[3,'Level 1','2020-04-20'], [3,'Level 2','2017-09-13']],
    finding: 'The dates are more than two years apart. The matching structure number tells us both rows describe the same bridge.',
  },
  south: {
    label: 'MacDonald · two pages',
    question: 'Can you cite a record split across two pages?',
    id: 'ANT068', term: 'MacDonald Bridge (South River)', range: [19,20],
    rows: [[19,'Level 1','2019-07-26'], [20,'Level 2','2015-12-08']],
    finding: 'The same structure number appears at the bottom of page 19 and the top of page 20. It identifies the South River bridge. Halifax’s Angus L. Macdonald Bridge is a different crossing.',
  },
};

export function supportingRows(example, pages) {
  const result = new Map();
  for (const [number,level,date] of example.rows) {
    const text = pages.get(number)?.text || '';
    const lines = text.split('\n').filter(line => {
      const s = line.replace(/\s+/g, ' ').trim().toLowerCase();
      return s.startsWith(example.id.toLowerCase()+' ') &&
        s.includes(example.term.toLowerCase()) && s.includes(' '+level.toLowerCase()+' '+date+' ');
    });
    if (lines.length !== 1) return null;
    // A printed page number and footer can follow the last table row.
    const line = lines[0].replace(/\s+\d+\s+Intended for Public Use\s*$/i,'').trim();
    const previous = result.get(number);
    const quote = previous ? text.slice(text.indexOf(previous),text.indexOf(line)+line.length) : line;
    if (!quote.includes(line) || (previous && !quote.startsWith(previous))) return null;
    result.set(number, quote);
  }
  return result;
}
