// Only typography and whitespace are equivalent. Never remove negation,
// punctuation, words or numbers to manufacture source support.
function mapped(text) {
    let normalized = '', positions = [];
    for (let index = 0; index < text.length; index++) {
        const original = text[index];
        const char = /\s/.test(original) ? ' ' : /[“”„]/.test(original) ? '"' : /[‘’]/.test(original) ? "'" : original;
        if (char === ' ' && normalized.endsWith(' ')) continue;
        normalized += char; positions.push(index);
    }
    return {normalized, positions};
}
export function sourceEvidence(source, quote) {
    source = String(source ?? ''); quote = String(quote ?? '').trim();
    if (!quote) return {status: 'unverified', evidence: ''};
    const direct = source.indexOf(quote);
    if (direct >= 0) return {status: 'exact', evidence: source.slice(direct, direct + quote.length)};
    const hay = mapped(source), needle = mapped(quote).normalized.trim();
    const offset = needle ? hay.normalized.indexOf(needle) : -1;
    if (offset < 0) return {status: 'unverified', evidence: ''};
    return {status: 'normalized', evidence: source.slice(hay.positions[offset], hay.positions[offset + needle.length - 1] + 1)};
}
