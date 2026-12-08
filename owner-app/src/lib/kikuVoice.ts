import type { WholesaleCustomer } from '@/lib/types';

export type KikuEntryType = 'debit_manual' | 'credit_payment';

export interface ParsedKikuCommand {
  amount: number;
  type: KikuEntryType;
  customerQuery: string;
}

function normalizeSpeech(value: string) {
  return value
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .replace(/[₹,]/g, ' ')
    .replace(/[^\p{L}\p{N}.\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SMALL_NUMBERS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, aik: 1, onee: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  che: 6, chhe: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, no: 9, das: 10,
  gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16,
  satrah: 17, atharah: 18, unnis: 19, bees: 20, tees: 30, chalis: 40, pachas: 50,
  sau: 100, hundred: 100, hazaar: 1000, hajar: 1000, thousand: 1000, lakh: 100000, lac: 100000,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6,
  'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'तेरह': 13,
  'चौदह': 14, 'पंद्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19,
  'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'सौ': 100, 'हज़ार': 1000, 'हजार': 1000,
  'लाख': 100000, don: 2, paach: 5, saha: 6, daha: 10, shambhar: 100,
};

function parseAmount(text: string): number | null {
  const numeric = text.match(/(?:^|\s)(\d+(?:\.\d+)?)(?:\s|$)/);
  if (numeric) {
    const amount = Number(numeric[1]);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  const tokens = text.split(' ');
  let current = 0;
  let total = 0;
  let found = false;
  for (const token of tokens) {
    const number = SMALL_NUMBERS[token];
    if (number === undefined) continue;
    found = true;
    if (number === 100 || number === 1000 || number === 100000) {
      total += (current || 1) * number;
      current = 0;
    } else if (number >= 20 && number < 100 && current > 0 && current < 20) {
      current += number;
    } else {
      current += number;
    }
  }
  const amount = total + current;
  return found && amount > 0 ? amount : null;
}

export function parseKikuCommand(transcript: string): ParsedKikuCommand | null {
  const normalized = normalizeSpeech(transcript).replace(/^(kiku|कीकू|किकू|किकु)\s*/, '').trim();
  const amount = parseAmount(normalized);
  if (!amount) return null;

  const paymentWords = /\b(jama|jamaa|jamaah|paid|payment|pay|received|receive|bhej|bheje|diye|diya|bhar|collection|deposit| जमा|जमा|भुगतान|पेड|दिया|दिए|भरे)\b/i;
  const debitWords = /\b(add|udhaar|udhar|credit|laga|likh|likhdo|kar|do|due|maal|खाते|खाता|उधार|लिख|जोड़|डाल)\b/i;
  const type: KikuEntryType = paymentWords.test(normalized) ? 'credit_payment' : 'debit_manual';
  if (!paymentWords.test(normalized) && !debitWords.test(normalized)) return null;

  const amountToken = normalized.match(/\d+(?:\.\d+)?/)?.[0];
  const withoutAmount = (amountToken ? normalized.replace(amountToken, ' ') : normalized)
    .split(' ')
    .filter((token) => SMALL_NUMBERS[token] === undefined)
    .join(' ');
  const customerQuery = withoutAmount
    .replace(/\b(kiku|ke|ki|ka|mein|me|ne|ko|khate|khata|account|ledger|balance|add|kar|do|dena|likh|udhaar|udhar|credit|jama|jamaa|paid|payment|pay|received|receive|bhej|bheje|diye|diya|bhar|hai|the|amount|rupees|rupaye|rs|inr|due|maal|खाते|खाता|में|मे|ने|को|जमा|उधार|लिख|जोड़|डाल|कर|दो|दिया|दिए|भुगतान)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return customerQuery ? { amount, type, customerQuery } : null;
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

export function matchKikuCustomer(query: string, customers: WholesaleCustomer[]): WholesaleCustomer | null {
  const cleanQuery = normalizeSpeech(query);
  const queryTokens = cleanQuery.split(' ').filter(Boolean);
  const scored = customers.map((customer) => {
    const names = [customer.name, customer.shop_name].map((name) => normalizeSpeech(name || '')).filter(Boolean);
    let score = 0;
    for (const name of names) {
      if (cleanQuery.includes(name)) score = Math.max(score, 1 + name.length / 1000);
      for (const nameToken of name.split(' ').filter((token) => token.length > 2)) {
        const best = Math.max(...queryTokens.map((token) => 1 - editDistance(nameToken, token) / Math.max(nameToken.length, token.length)));
        score = Math.max(score, best);
      }
    }
    return { customer, score };
  }).sort((a, b) => b.score - a.score);
  if (!scored[0] || scored[0].score < 0.72) return null;
  if (scored[1] && Math.abs(scored[0].score - scored[1].score) < 0.04) return null;
  return scored[0].customer;
}
