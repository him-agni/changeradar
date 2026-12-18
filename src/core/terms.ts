/**
 * Turns text into comparable terms. Deterministic and dependency-free so it runs the same in Forge,
 * in demo mode and in tests.
 *
 * Phrases with the same meaning collapse to one term (sign in / log in / login -> "login"),
 * so a page saying "signing in" matches a change about "login".
 */

const PHRASES: [RegExp, string][] = [
  [/\bsingle[\s-]sign[\s-]on\b/g, ' sso '],
  [/\bidentity[\s-]providers?\b/g, ' idp '],
  [/\b(?:sign|signs|signed|signing|log|logs|logged|logging)[\s-]?(?:in|on)\b/g, ' login '],
  [/\blog[\s-]?ins?\b/g, ' login '],
  [/\bsign[\s-]?ins?\b/g, ' login '],
  [/\be-?mails?\b/g, ' email '],
  [/\bpass[\s-]?words?\b/g, ' password '],
  [/\b(?:two|2)[\s-]factor\b/g, ' mfa '],
];

const STOPWORDS = new Set(
  (
    'a an and are as at be been being but by can could did do does for from had has have how if in into is it its ' +
    'may might more most must no nor not of on once only or other our out over own per same should so some such ' +
    'than that the their them then there these they this those through to too under until up us via was we were ' +
    'what when where which while who whom why will with would you your about after again all also any because ' +
    'before both each few first further here just less many much new old one two three very way ways able ' +
    'add adds added adding allow allows use uses used using make makes need needs needed get gets set sets ' +
    'customer customers user users people company whole system app apps page pages issue issues team teams work ' +
    'require requires required time times day days every always never yes etc'
  ).split(' '),
);

/** Very light stemming: plural "s" only, so admins -> admin and events -> event. */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) {
    return word.slice(0, -1);
  }
  return word;
}

/** Terms in order of first appearance, without duplicates. */
export function terms(text: string): string[] {
  let t = ` ${text.toLowerCase()} `;
  for (const [pattern, replacement] of PHRASES) t = t.replace(pattern, replacement);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of t.match(/[a-z][a-z0-9]+/g) ?? []) {
    if (STOPWORDS.has(raw) || raw.length < 3) continue;
    const word = stem(raw);
    if (STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

export interface ChangeTerms {
  /** Every term in the new version of the change. */
  all: string[];
  /** Terms the new version introduces that the old version did not have. */
  added: string[];
  /** Terms in the new title, which describe the change most directly. */
  title: string[];
}

export function changeTerms(after: { title: string; text: string }, before?: { title: string; text: string }): ChangeTerms {
  const title = terms(after.title);
  const all = terms(`${after.title}\n${after.text}`);
  if (!before) return { all, added: [], title };
  const old = new Set(terms(`${before.title}\n${before.text}`));
  return { all, added: all.filter((t) => !old.has(t)), title };
}

/** Terms to search for: what the change introduces first, then its title terms, then the rest. */
export function queryTerms(ct: ChangeTerms, max = 6): string[] {
  const ordered = [...ct.added, ...ct.title, ...ct.all];
  return [...new Set(ordered)].slice(0, max);
}

/**
 * The JQL and CQL text search words for a term. Normalized terms like "login" stand for several
 * phrasings, so search for the common written forms.
 */
export function searchPhrases(term: string): string[] {
  switch (term) {
    case 'login':
      return ['login', 'sign in', 'log in'];
    case 'sso':
      return ['SSO', 'single sign-on'];
    case 'idp':
      return ['identity provider'];
    default:
      return [term];
  }
}
