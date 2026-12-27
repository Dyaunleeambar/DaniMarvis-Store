import {
  canonicalRuleKey,
  isComboProductName,
  matchProviderRule,
  normalizeRuleText,
} from './providerRuleParser.js';

export { canonicalRuleKey };

function parseHeader(line) {
  const normalized = normalizeRuleText(line);
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(usd|mn|cup|cuc)$/);
  if (!match) return null;
  return {
    commission_value: Number(match[1]),
    commission_currency: match[2].toUpperCase(),
  };
}

function stripGenericParentheses(article) {
  return String(article || '').replace(/\(\s*(?:todas?|todos?|ecloflow\s*,\s*bluetti\s*,\s*etc|calabazas|grandes)\s*\)/gi, ' ');
}

function stripPriceCondition(article) {
  return String(article || '')
    .replace(/\(\s*(?:que\s+)?(?:valga|valgan)\s+(?:menos\s+de|a\s+partir\s+de)\s+\d+(?:[.,]\d+)?\s*(?:usd|mn|cup|cuc)?\s*\)/gi, ' ')
    .replace(/\b(?:q\s+)?(?:valga|valgan)\s+(?:menos\s+de|a\s+partir\s+de)\s+\d+(?:[.,]\d+)?\s*(?:usd|mn|cup|cuc)?/gi, ' ')
    .replace(/\ba\s+partir\s+de\s+\d+(?:[.,]\d+)?\s*(?:usd|mn|cup|cuc)?(?:\s+en\s+adelante)?/gi, ' ')
    .replace(/\bde\s+\d+(?:[.,]\d+)?\s*(?:usd|mn|cup|cuc)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCommissionArticle(rawLine, header) {
  const cleaned = String(rawLine || '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ').trim();
  let article = stripGenericParentheses(cleaned);
  article = stripPriceCondition(article).trim();
  if (!article) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'artículo no reconocido' }];
  }
  if (isComboProductName(article)) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'combo omitido' }];
  }
  const keywordKey = canonicalRuleKey(article);
  if (!keywordKey) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'artículo no reconocido' }];
  }
  return [{
    raw_line: rawLine,
    keyword: article,
    keyword_key: keywordKey,
    commission_value: header.commission_value,
    commission_currency: header.commission_currency,
    status: 'recognized',
  }];
}

export function parseCommissionList(text) {
  let header = null;
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parsedHeader = parseHeader(line);
    if (parsedHeader) {
      header = parsedHeader;
      continue;
    }
    if (!header) {
      rows.push({ raw_line: line, status: 'unrecognized', reason: 'encabezado no reconocido' });
      continue;
    }
    rows.push(...parseCommissionArticle(line, header));
  }

  const grouped = new Map();
  const unrecognized = [];
  for (const row of rows) {
    if (row.status !== 'recognized') {
      unrecognized.push(row);
      continue;
    }
    if (!grouped.has(row.keyword_key)) grouped.set(row.keyword_key, []);
    grouped.get(row.keyword_key).push(row);
  }

  const output = [];
  for (const [key, entries] of grouped) {
    const choices = [];
    for (const entry of entries) {
      const exists = choices.some(choice =>
        choice.commission_value === entry.commission_value
        && choice.commission_currency === entry.commission_currency
      );
      if (!exists) {
        choices.push({
          commission_value: entry.commission_value,
          commission_currency: entry.commission_currency,
        });
      }
    }
    if (choices.length > 1) {
      output.push({
        status: 'choice_required',
        keyword: entries[0].keyword,
        keyword_key: key,
        choices,
        raw_lines: entries.map(entry => entry.raw_line),
      });
    } else {
      output.push({
        ...entries[0],
        status: 'recognized',
      });
    }
  }
  return [...output, ...unrecognized];
}

export function buildCommissionPreview(text, existingRules = []) {
  const parsed = parseCommissionList(text);
  const existingByKey = new Map();
  for (const rule of existingRules) {
    existingByKey.set(canonicalRuleKey(rule.keyword), rule);
  }

  const presentKeys = new Set();
  const rows = [];
  for (const row of parsed) {
    if (row.status === 'choice_required' || row.status === 'unrecognized') {
      rows.push(row);
      continue;
    }
    presentKeys.add(row.keyword_key);
    const existing = existingByKey.get(row.keyword_key);
    if (!existing) {
      rows.push({ ...row, status: 'new' });
    } else {
      const unchanged = existing.commission_value === row.commission_value
        && String(existing.commission_currency || 'USD').toUpperCase() === row.commission_currency;
      rows.push({
        ...row,
        status: unchanged ? 'unchanged' : 'changed',
        existing_id: existing.id,
      });
    }
  }

  for (const rule of existingRules) {
    const key = canonicalRuleKey(rule.keyword);
    if (presentKeys.has(key)) continue;
    rows.push({
      status: 'absent',
      keyword: rule.keyword,
      keyword_key: key,
      commission_value: rule.commission_value,
      commission_currency: rule.commission_currency || 'USD',
      existing_id: rule.id,
    });
  }

  const summary = rows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  return { rows, summary };
}

export function matchCommissionRule(productName, rules = []) {
  const match = matchProviderRule(
    productName,
    rules.map(rule => ({
      keyword: rule.keyword,
      warranty_text: `${rule.commission_value}|${String(rule.commission_currency || 'USD').toUpperCase()}`,
    })),
  );
  if (!match.matched || match.ambiguous) {
    return {
      matched: false,
      ambiguous: match.ambiguous,
      commission_value: null,
      commission_currency: null,
      reason: match.reason,
    };
  }
  const [value, currency] = String(match.warranty_text || '').split('|');
  return {
    matched: true,
    ambiguous: false,
    commission_value: Number(value),
    commission_currency: currency || 'USD',
    reason: match.reason,
  };
}
