import { BazaarItem } from '../types';

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeBengaliDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

/**
 * Deterministic local parser for standard mess bazaar notes in English, Banglish, or বাংলা:
 * - "Chicken: 1.75 kg, 250 taka"
 * - "রুই মাছ ২ কেজি ৪৮০ টাকা"
 * - "Potato 3kg 120 tk"
 * - "Dim 2 dozen = 280"
 * - "Oil 2 L - ৳340"
 */
export function parseBazaarNoteLocally(rawText: string): BazaarItem[] {
  const lines = rawText
    .split(/\r?\n|;/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean);

  const results: BazaarItem[] = [];

  for (const rawLine of lines.slice(0, 40)) {
    const line = normalizeBengaliDigits(rawLine);

    // Match explicit currency price (suffix like "250 taka", "480 টাকা", "280/-" or prefix like "৳250")
    const suffixCurrencyMatch = line.match(
      /(\d+(?:\.\d+)?)\s*(?:taka|tk\.?|bdt|rs\.?|inr|টাকা|৳|\/-)(?=\s|$|[,:;\-–=.)])/i,
    );
    const prefixCurrencyMatch = line.match(
      /(?:৳|tk\.?|bdt)\s*(\d+(?:\.\d+)?)(?=\s|$|[,:;\-–=.)])/i,
    );
    const trailingNumberMatch = line.match(/(?:^|[\s,:=\-–])(\d+(?:\.\d+)?)\s*$/);

    const priceStr =
      suffixCurrencyMatch?.[1] ?? prefixCurrencyMatch?.[1] ?? trailingNumberMatch?.[1];
    if (!priceStr) continue;

    const price = Math.round(Number(priceStr) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0) continue;

    // Strip the matched price token from the line to isolate item name + weight/quantity
    let withoutPrice = line;
    if (suffixCurrencyMatch) {
      withoutPrice = line.replace(suffixCurrencyMatch[0], '');
    } else if (prefixCurrencyMatch) {
      withoutPrice = line.replace(prefixCurrencyMatch[0], '');
    } else {
      const idx = line.lastIndexOf(priceStr);
      withoutPrice = line.slice(0, idx) + line.slice(idx + priceStr.length);
    }

    withoutPrice = withoutPrice.replace(/[:,\-–=]+$/g, '').trim();

    // Extract quantity/weight (handles both ASCII and Bengali units without \b bugs)
    const qtyWithUnitMatch = withoutPrice.match(
      /(\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|gram|grams|l|ltr|liter|litre|ml|pc|pcs|piece|pieces|dozen|doz|pack|packet|packets|pata|hali|box|bottle|কেজি|গ্রাম|লিটার|মিলি|পিস|ডজন|হালি|প্যাকেট|টা|টি))(?=\s|$|[,:;\-–=.)])/i,
    );
    const bareQtyMatch = !qtyWithUnitMatch
      ? withoutPrice.match(/(?:^|[\s,:=\-–])(\d+(?:\.\d+)?)(?=\s|$|[,:;\-–=.)])/)
      : null;

    let quantity = '1 unit';
    let name = withoutPrice;

    if (qtyWithUnitMatch && qtyWithUnitMatch[1]) {
      quantity = qtyWithUnitMatch[1].trim();
      name = withoutPrice
        .replace(qtyWithUnitMatch[0], ' ')
        .replace(/[:,\-–=]+/g, ' ')
        .trim();
    } else if (bareQtyMatch && bareQtyMatch[1]) {
      quantity = bareQtyMatch[1].trim();
      name = withoutPrice
        .replace(bareQtyMatch[0], ' ')
        .replace(/[:,\-–=]+/g, ' ')
        .trim();
    } else {
      name = withoutPrice.replace(/[:,\-–=]+/g, ' ').trim();
    }

    name = name.replace(/\s+/g, ' ').slice(0, 80);
    if (!name) continue;

    results.push({
      name,
      quantity: quantity.slice(0, 40),
      price,
    });
  }

  return results;
}
