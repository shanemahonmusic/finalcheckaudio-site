// Each phrase has one matched Dry. Timings and the native editor captures
// belong to this recording set, so reject mixed versions or missing takes.
const sources = {
  hit:  {bpm:124, label:'Short vocal', first:'throw', takes:['throw','roll','brake','combo','bounce','feedback']},
  held: {bpm:125, label:'Held vocal', first:'freeze', takes:['freeze','lift','drift','movement','low','medium','mix']},
  stab: {bpm:128, label:'Stab', first:'straight', takes:['straight','dotted','triplet']}
};

export function mappedBanks(banks) {
  const result = [];
  for (const [phrase, spec] of Object.entries(sources)) {
    const bank = banks.find(b => b?.phrase === phrase && b.approved === true &&
      b.version === '0.4.0' && b.bpm === spec.bpm);
    const keys = ['dry', ...spec.takes];
    if (!keys.every(key => bank?.files?.[key])) continue;
    const files = Object.fromEntries(keys.map(key => [key,bank.files[key]]));
    result.push({...bank, files, first:spec.first, label:spec.label, noun:phrase==='stab' ? 'stab' : 'vocal'});
  }
  return result;
}
