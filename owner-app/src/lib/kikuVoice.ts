import type { WholesaleCustomer } from '@/lib/types';

export type KikuEntryType = 'debit_manual' | 'credit_payment';

export interface ParsedKikuCommand {
  amount: number;
  type: KikuEntryType;
  customerQuery: string;
}

export interface ParsedKikuDetail {
  amount: number | null;
  type: KikuEntryType | null;
  ambiguousAction: boolean;
  customerQuery: string;
  rawCustomerDisplay: string;
}

export interface KikuMatchResult {
  customer: WholesaleCustomer | null;
  ambiguous: WholesaleCustomer[];
  score: number;
}

const DEVA_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'am', 'अः': 'ah',
};

const DEVA_MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॉ': 'o',
};

const DEVA_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f',
};

export function transliterateDevanagariToLatin(input: string): string {
  if (!/[\u0900-\u097F]/.test(input)) return input;
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1] ?? '';

    if (DEVA_VOWELS[ch]) {
      out += DEVA_VOWELS[ch];
      continue;
    }

    const combined = ch + next;
    if (DEVA_CONSONANTS[combined]) {
      i += 1;
      const after = input[i + 1] ?? '';
      if (after === '्') {
        out += DEVA_CONSONANTS[combined];
        i += 1;
      } else if (DEVA_MATRAS[after]) {
        out += DEVA_CONSONANTS[combined] + DEVA_MATRAS[after];
        i += 1;
      } else {
        out += DEVA_CONSONANTS[combined] + (after && !/\s/.test(after) ? 'a' : '');
      }
      continue;
    }

    if (DEVA_CONSONANTS[ch]) {
      if (next === '्') {
        out += DEVA_CONSONANTS[ch];
        i += 1;
      } else if (DEVA_MATRAS[next]) {
        out += DEVA_CONSONSONANTS[ch] + DEVA_MATRAS[next];
        i += 1;
      } else {
        const hasMore = /[\u0900-\u097F]/.test(next);
        out += DEVA_CONSONANTS[ch] + (hasMore ? 'a' : '');
      }
      continue;
    }

    if (ch === 'ं' || ch === 'ँ') {
      out += 'n';
      continue;
    }
    if (ch === 'ः') {
      out += 'h';
      continue;
    }
    if (ch === '्' || ch === '़') continue;
    out += ch;
  }
  return out;
}

export function normalizeSpeech(value: string): string {
  return value
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(?:₹|rs\.?|inr)\s*(\d)/gi, ' $1')
    .replace(/\/-/g, ' ')
    .replace(/[^\p{L}\p{N}\p{M}.\s]/gu, ' ')
    .replace(/(^|\s)\.(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SMALL_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, aik: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, paach: 5,
  che: 6, chhe: 6, saha: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, nav: 9, das: 10, daha: 10,
  gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16,
  satrah: 17, atharah: 18, unnis: 19, bees: 20, tees: 30, chalis: 40, pachas: 50, pannaas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90, navvad: 90,
  sau: 100, so: 100, hundred: 100, shambhar: 100, donashe: 200, paachshe: 500,
  hazaar: 1000, hazar: 1000, hajar: 1000, thousand: 1000, k: 1000,
  lakh: 100000, lac: 100000,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'दोन': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5,
  'छह': 6, 'सहा': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'दहा': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'सोलह': 16, 'सत्रह': 17,
  'अठारह': 18, 'उन्नीस': 19, 'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'पन्नास': 50,
  'सौ': 100, 'शंभर': 100, 'हज़ार': 1000, 'हजार': 1000, 'लाख': 100000,
};

function parseAmount(text: string): { amount: number | null; matchedTokens: Set<string> } {
  const matchedTokens = new Set<string>();
  const tokens = text.split(' ').filter(Boolean);

  // Support digit amounts including optional multiplier like "5 hazaar" or "2 lakh"
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      let val = Number(tok);
      if (!Number.isFinite(val) || val <= 0) continue;
      matchedTokens.add(tok);
      const nextWord = tokens[i + 1];
      if (nextWord && (SMALL_NUMBERS[nextWord] === 100 || SMALL_NUMBERS[nextWord] === 1000 || SMALL_NUMBERS[nextWord] === 100000)) {
        val *= SMALL_NUMBERS[nextWord];
        matchedTokens.add(nextWord);
      }
      return { amount: val, matchedTokens };
    }
    const kMatch = tok.match(/^(\d+(?:\.\d+)?)k$/i);
    if (kMatch) {
      const val = Number(kMatch[1]) * 1000;
      if (Number.isFinite(val) && val > 0) {
        matchedTokens.add(tok);
        return { amount: val, matchedTokens };
      }
    }
  }

  let current = 0;
  let total = 0;
  let found = false;
  for (const token of tokens) {
    const num = SMALL_NUMBERS[token];
    if (num === undefined) continue;
    found = true;
    matchedTokens.add(token);
    if (num === 100 || num === 1000 || num === 100000) {
      total += (current || 1) * num;
      current = 0;
    } else if (num >= 20 && num < 100 && current > 0 && current < 20) {
      current += num;
    } else {
      current += num;
    }
  }
  const amount = total + current;
  return {
    amount: found && amount > 0 ? amount : null,
    matchedTokens: found ? matchedTokens : new Set<string>(),
  };
}

const PAYMENT_KEYWORDS = new Set([
  'jama', 'jamaa', 'jamaah', 'paid', 'pay', 'payment', 'received', 'receive', 'recieved',
  'deposit', 'deposited', 'settled', 'clear', 'cleared', 'collection', 'collect', 'vasool', 'vasuli',
  'bhar', 'bhara', 'bhare', 'bharla', 'bharle', 'bharli', 'bheja', 'bheje',
  'mila', 'mile', 'mili', 'milale', 'milala', 'aaya', 'aaye', 'aale', 'liya', 'liye', 'wapasi', 'wapas', 'return',
  'जमा', 'भुगतान', 'पेमेंट', 'पेड', 'प्राप्त', 'मिले', 'मिला', 'मिळाले', 'मिळाला', 'भर', 'भरे', 'भरले', 'भरला', 'वसूल', 'वसूली',
]);

const DEBIT_KEYWORDS = new Set([
  'add', 'plus', 'udhaar', 'udhar', 'udhari', 'debit', 'credit', 'give', 'given',
  'baki', 'baaki', 'bakiye', 'due', 'bill', 'maal', 'saman', 'samaan', 'kharch', 'kharcha',
  'chadh', 'chadha', 'chadhado', 'chadao', 'jod', 'jodo', 'joddo', 'daal', 'dal', 'daaldo', 'daldo',
  'likh', 'likho', 'likhdo', 'laga', 'lagao', 'liha', 'lihava', 'taka', 'dedo',
  'उधार', 'उधारी', 'जोड़', 'जोड़ो', 'लिख', 'लिखो', 'लिखवा', 'डाल', 'डालो', 'चढ़ा', 'चढ़ाओ', 'बाकी', 'लिहा', 'टाका',
]);

const STOP_WORDS = new Set([
  'kiku', 'hey', 'ok', 'hi', 'hello', 'please', 'pls', 'bro', 'bhai', 'ji', 'sahab', 'sir',
  'ke', 'ki', 'ka', 'mein', 'me', 'mai', 'ne', 'ko', 'se', 'par', 'pe', 'kaun', 'kya',
  'khate', 'khata', 'khatemein', 'khatyat', 'khatay', 'account', 'ledger', 'balance', 'hisab', 'hisaab',
  'add', 'kar', 'karo', 'kardo', 'karna', 'karni', 'do', 'de', 'dena', 'dedo', 'dijiye', 'dije',
  'diye', 'diya', 'dile', 'dila', 'kiye', 'kiya', 'kela', 'kele',
  'likh', 'likho', 'likhdo', 'daal', 'dal', 'daaldo', 'daldo', 'jod', 'jodo', 'joddo', 'chadha', 'chadhado', 'chadao', 'laga', 'lagao', 'liha', 'taka',
  'udhaar', 'udhar', 'udhari', 'credit', 'debit', 'give', 'given', 'plus',
  'jama', 'jamaa', 'jamaah', 'paid', 'pay', 'payment', 'received', 'receive', 'recieved',
  'deposit', 'deposited', 'settled', 'clear', 'cleared', 'collection', 'collect', 'vasool', 'vasuli',
  'bhar', 'bhara', 'bhare', 'bharla', 'bharle', 'bhej', 'bheja', 'bheje', 'mila', 'mile', 'mili', 'milale', 'milala', 'aaya', 'aaye', 'aale', 'liya', 'liye', 'wapas', 'wapasi',
  'hai', 'ho', 'h', 'the', 'a', 'an', 'to', 'for', 'of', 'in', 'into', 'on', 'from', 'by', 'via', 'with',
  'amount', 'rupees', 'rupaye', 'rupaiye', 'rupay', 'rupaiya', 'rupee', 'rs', 'inr', 'only',
  'due', 'baki', 'baaki', 'maal', 'saman', 'samaan', 'bill', 'entry', 'record', 'save', 'put',
  // Devanagari equivalents (matched safely via Set instead of ASCII \b)
  'कीकू', 'किकू', 'किकु', 'जी', 'भाई',
  'के', 'की', 'का', 'में', 'मे', 'ने', 'को', 'से', 'पर', 'पे', 'या', 'हैं', 'है', 'हूँ', 'हो',
  'खाते', 'खाता', 'खात्यात', 'लेजर', 'बैलेंस', 'रुपये', 'रुपए', 'रुपया', 'अमाउंट', 'एंट्री',
  'उधार', 'उधारी', 'जमा', 'जोड़', 'जोड़ो', 'लिख', 'लिखो', 'लिखवा', 'डाल', 'डालो', 'चढ़ा', 'चढ़ाओ', 'बाकी',
  'कर', 'करो', 'करें', 'दो', 'दें', 'दे', 'दीजिए', 'दिया', 'दिए', 'दिले', 'दिला', 'किए', 'किया', 'केले', 'केला',
  'भुगतान', 'पेमेंट', 'पेड', 'प्राप्त', 'मिले', 'मिला', 'मिळाले', 'मिळाला', 'भर', 'भरे', 'भरले', 'भरला', 'वसूल', 'लिहा', 'टाका',
]);

function stripHindiMarathiTokenSuffix(token: string): string {
  const latinSuffixes = ['chya', 'cha', 'chi', 'che', 'kade', 'kadun', 'la', 'ne'];
  for (const sfx of latinSuffixes) {
    if (token.length > sfx.length + 2 && token.endsWith(sfx)) {
      return token.slice(0, -sfx.length);
    }
  }
  const devaSuffixes = ['च्या', 'चा', 'ची', 'चे', 'कडे', 'कडून', 'ला', 'ने'];
  for (const sfx of devaSuffixes) {
    if (token.length > sfx.length + 1 && token.endsWith(sfx)) {
      return token.slice(0, -sfx.length);
    }
  }
  return token;
}

export function parseKikuCommandDetail(transcript: string): ParsedKikuDetail {
  const normalized = normalizeSpeech(transcript)
    .replace(/^(?:hey|ok|hi|hello)?\s*(?:kiku|कीकू|किकू|किकु)\s*/i, '')
    .trim();

  const { amount, matchedTokens } = parseAmount(normalized);
  const tokens = normalized.split(' ').filter(Boolean);

  const hasPayment = tokens.some((t) => PAYMENT_KEYWORDS.has(t));
  const hasDebit = tokens.some((t) => DEBIT_KEYWORDS.has(t));
  const hasNe = tokens.includes('ne') || tokens.includes('ने');
  const hasKo = tokens.includes('ko') || tokens.includes('को');
  const hasDiya = tokens.some((t) => t === 'diya' || t === 'diye' || t === 'dile' || t === 'दिया' || t === 'दिए' || t === 'दिले');

  let type: KikuEntryType | null = null;
  let ambiguousAction = false;

  if (hasPayment) {
    type = 'credit_payment';
  } else if (hasDiya && hasNe && !hasKo && !hasDebit) {
    // e.g. "Ramesh ne 2000 diye"
    type = 'credit_payment';
  } else if (hasDebit || (hasDiya && hasKo)) {
    type = 'debit_manual';
  } else if (tokens.some((t) => t === 'khate' || t === 'khata' || t === 'khatyat' || t === 'खाते' || t === 'खाता' || t === 'खात्यात' || t === 'ledger')) {
    type = 'debit_manual';
  } else if (amount) {
    ambiguousAction = true;
  }

  const rawCustomerTokens = tokens.filter((t) => !matchedTokens.has(t) && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
  const cleanedCustomerTokens = rawCustomerTokens.map(stripHindiMarathiTokenSuffix).filter(Boolean);

  const rawCustomerDisplay = rawCustomerTokens
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1))
    .join(' ')
    .trim();

  return {
    amount,
    type,
    ambiguousAction,
    customerQuery: cleanedCustomerTokens.join(' ').trim(),
    rawCustomerDisplay,
  };
}

export function parseKikuCommand(transcript: string): ParsedKikuCommand | null {
  const detail = parseKikuCommandDetail(transcript);
  if (!detail.amount || !detail.type || !detail.customerQuery) return null;
  return {
    amount: detail.amount,
    type: detail.type,
    customerQuery: detail.customerQuery,
  };
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const previous = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = previous;
    }
  }
  return row[b.length];
}

function phoneticNormalize(value: string): string {
  const norm = normalizeSpeech(value);
  return transliterateDevanagariToLatin(norm)
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchKikuCustomerDetailed(query: string, customers: WholesaleCustomer[]): KikuMatchResult {
  const cleanQuery = normalizeSpeech(query);
  const latinQuery = phoneticNormalize(query);
  if (!cleanQuery && !latinQuery) return { customer: null, ambiguous: [], score: 0 };

  const queryForms = Array.from(new Set([cleanQuery, latinQuery].filter(Boolean)));
  const scored = customers.map((customer) => {
    const rawNames = [customer.name, customer.shop_name]
      .filter((n): n is string => Boolean(n && n.trim()));
    let score = 0;

    for (const rawName of rawNames) {
      const normName = normalizeSpeech(rawName);
      const latinName = phoneticNormalize(rawName);
      const nameForms = Array.from(new Set([normName, latinName].filter(Boolean)));

      for (const name of nameForms) {
        for (const qForm of queryForms) {
          if (qForm === name) {
            score = Math.max(score, 2 + name.length / 1000);
            continue;
          }
          if (qForm.length >= 3 && (qForm.includes(name) || name.includes(qForm))) {
            const overlap = Math.min(qForm.length, name.length) / Math.max(qForm.length, name.length);
            score = Math.max(score, 1.15 + overlap * 0.4);
          }
          const nameTokens = name.split(' ').filter((token) => token.length >= 2);
          const qTokens = qForm.split(' ').filter((token) => token.length >= 2);
          if (nameTokens.length && qTokens.length) {
            let matchedCount = 0;
            let bestTokenScore = 0;
            for (const nt of nameTokens) {
              const bestForNt = Math.max(
                ...qTokens.map((qt) => {
                  const sim = 1 - editDistance(nt, qt) / Math.max(nt.length, qt.length);
                  return nt.startsWith(qt) && qt.length >= 3 ? Math.max(sim, 0.86) : sim;
                })
              );
              if (bestForNt >= 0.78) matchedCount += 1;
              bestTokenScore = Math.max(bestTokenScore, bestForNt);
            }
            const combined = matchedCount > 1
              ? Math.min(1.5, bestTokenScore + matchedCount * 0.15)
              : bestTokenScore;
            score = Math.max(score, combined);
          }
        }
      }
    }

    return { customer, score };
  }).sort((a, b) => b.score - a.score);

  if (!scored[0] || scored[0].score < 0.74) {
    return { customer: null, ambiguous: [], score: scored[0]?.score ?? 0 };
  }

  const closeMatches = scored.filter((item) => Math.abs(scored[0].score - item.score) < 0.04 && item.score >= 0.74);
  if (closeMatches.length > 1) {
    return {
      customer: null,
      ambiguous: closeMatches.map((item) => item.customer).slice(0, 4),
      score: scored[0].score,
    };
  }

  return { customer: scored[0].customer, ambiguous: [], score: scored[0].score };
}

export function matchKikuCustomer(query: string, customers: WholesaleCustomer[]): WholesaleCustomer | null {
  return matchKikuCustomerDetailed(query, customers).customer;
}
