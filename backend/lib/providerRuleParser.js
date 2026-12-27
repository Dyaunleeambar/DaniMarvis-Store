const STOP_WORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'y', 'o', 'a', 'con', 'para', 'tipo',
  'hasta', 'partir', 'en', 'adelante', 'menos', 'q', 'que', 'valga', 'valgan', 'usd',
  'mn', 'cup', 'cuc',
]);

const TOKEN_ALIASES = new Map([
  ['microo', 'microondas'],
  ['microondas', 'microondas'],
  ['televisor', 'tv'],
  ['televisores', 'tv'],
  ['tvs', 'tv'],
  ['arrocera', 'arrocera'],
  ['arroceras', 'arrocera'],
  ['reina', 'reina'],
  ['reinas', 'reina'],
  ['licuadora', 'licuadora'],
  ['licuadoras', 'licuadora'],
  ['freidora', 'freidora'],
  ['freidoras', 'freidora'],
  ['turbina', 'turbina'],
  ['turbinas', 'turbina'],
  ['caldero', 'caldero'],
  ['calderos', 'caldero'],
  ['bocina', 'bocina'],
  ['bocinas', 'bocina'],
  ['lavadora', 'lavadora'],
  ['lavadoras', 'lavadora'],
  ['split', 'split'],
  ['splits', 'split'],
  ['freezer', 'freezer'],
  ['freezers', 'freezer'],
  ['refrigerador', 'refrigerador'],
  ['refrigeradores', 'refrigerador'],
  ['calentador', 'calentador'],
  ['calentadores', 'calentador'],
  ['dispensador', 'dispensador'],
  ['dispensadores', 'dispensador'],
  ['secadora', 'secadora'],
  ['secadoras', 'secadora'],
  ['sacado', 'secadora'],
  ['bicicleta', 'bicicleta'],
  ['bicicletas', 'bicicleta'],
  ['bicimoto', 'bicimoto'],
  ['bicimotos', 'bicimoto'],
  ['motorina', 'motorina'],
  ['motorinas', 'motorina'],
  ['fogon', 'fogon'],
  ['fogones', 'fogon'],
  ['olla', 'olla'],
  ['ollas', 'olla'],
  ['cafetera', 'cafetera'],
  ['cafeteras', 'cafetera'],
  ['cajita', 'cajita'],
  ['cajitas', 'cajita'],
  ['colchon', 'colchon'],
  ['colchones', 'colchon'],
  ['filtro', 'filtro'],
  ['filtros', 'filtro'],
  ['panel', 'panel'],
  ['paneles', 'panel'],
  ['estacion', 'estacion'],
  ['estaciones', 'estacion'],
  ['lampara', 'lampara'],
  ['lamparas', 'lampara'],
  ['aspiradora', 'aspiradora'],
  ['aspiradoras', 'aspiradora'],
  ['electrico', 'electrico'],
  ['electrica', 'electrico'],
  ['electricos', 'electrico'],
  ['electricas', 'electrico'],
  ['recargable', 'recargable'],
  ['recargables', 'recargable'],
  ['lts', 'litro'],
  ['lt', 'litro'],
  ['litro', 'litro'],
  ['litros', 'litro'],
  ['pie', 'pie'],
  ['pies', 'pie'],
  ['tonelada', 'tonelada'],
  ['toneladas', 'tonelada'],
  ['pulgada', 'pulgada'],
  ['pulgadas', 'pulgada'],
  ['1t', '1 tonelada'],
  ['2t', '2 tonelada'],
  ['28p', '28 pie'],
  ['ollitas', 'olla'],
]);

const CATEGORY_TOKENS = new Set([
  'arrocera', 'reina', 'licuadora', 'ventilador', 'freidora', 'turbina',
  'caldero', 'bocina', 'hidrolavadora', 'olla', 'cafetera', 'cajita',
  'microondas', 'colchon', 'filtro', 'fogon', 'sandwichera', 'merenguera',
  'aspiradora', 'horno', 'bicicleta', 'bicimoto', 'motorina', 'lavadora',
  'split', 'freezer', 'refrigerador', 'calentador', 'dispensador', 'secadora',
  'panel', 'lampara', 'estacion', 'kit', 'plancha', 'pesa', 'contadora',
  'minibar', 'gato', 'tv', 'soporte', 'juego', 'maquina', 'nevera', 'cable',
  'moledora', 'juguera', 'batidora',
]);

function stripEmoji(text) {
  return String(text || '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ');
}

export function normalizeRuleText(text) {
  return stripEmoji(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function canonicalTokens(text) {
  return normalizeRuleText(text)
    .split(' ')
    .filter(Boolean)
    .map(token => TOKEN_ALIASES.get(token) || token)
    .filter(token => !STOP_WORDS.has(token));
}

export function canonicalRuleKey(text) {
  return canonicalTokens(text).join(' ');
}

function parseDuration(raw) {
  const normalized = normalizeRuleText(raw);
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(mes(?:es)?|anos?|dias?|semanas?)$/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2];
  if (/^mes(?:es)?$/.test(unit)) {
    return { warranty_text: `${value} ${value === 1 ? 'mes' : 'meses'}`, warranty_kind: 'duration', months: value };
  }
  if (/^anos?$/.test(unit)) {
    return { warranty_text: `${value} ${value === 1 ? 'año' : 'años'}`, warranty_kind: 'duration', years: value };
  }
  if (/^dias?$/.test(unit)) {
    return { warranty_text: `${value} ${value === 1 ? 'día' : 'días'}`, warranty_kind: 'duration', days: value };
  }
  return { warranty_text: `${value} ${value === 1 ? 'semana' : 'semanas'}`, warranty_kind: 'duration', days: value * 7 };
}

export function parseWarrantyValue(raw) {
  const normalized = normalizeRuleText(raw);
  if (normalized === 'no tiene' || normalized === 'no tiene garantia') {
    return { warranty_text: 'No tiene', warranty_kind: 'none' };
  }
  if (normalized === 'sin informacion') {
    return { warranty_text: 'Sin información', warranty_kind: 'unknown' };
  }
  return parseDuration(normalized);
}

function splitCommaOutsideParentheses(text) {
  const parts = [];
  let current = '';
  let depth = 0;
  for (const char of String(text || '')) {
    if (char === '(') depth++;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseGuaranteeLine(rawLine) {
  const cleaned = stripEmoji(rawLine).trim();
  const match = cleaned.match(/^(.*)\s*[-–—]\s*(.+)$/);
  if (!match) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'formato no reconocido' }];
  }

  const articleRaw = match[1].trim();
  const warrantyRaw = match[2].trim();
  if (/[-–—]/.test(articleRaw)) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'combo omitido' }];
  }

  const warranty = parseWarrantyValue(warrantyRaw);
  if (!warranty) {
    return [{ raw_line: rawLine, status: 'unrecognized', reason: 'garantía no reconocida' }];
  }

  const rows = [];
  for (const article of splitCommaOutsideParentheses(articleRaw)) {
    const keywordKey = canonicalRuleKey(article);
    if (!keywordKey) {
      rows.push({ raw_line: rawLine, status: 'unrecognized', reason: 'artículo no reconocido' });
      continue;
    }
    rows.push({
      raw_line: rawLine,
      keyword: article,
      keyword_key: keywordKey,
      warranty_text: warranty.warranty_text,
      warranty_kind: warranty.warranty_kind,
      status: 'recognized',
    });
  }
  return rows;
}

export function parseGuaranteeList(text) {
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    rows.push(...parseGuaranteeLine(line));
  }
  return rows;
}

export function warrantyTextsEqual(left, right) {
  const leftParsed = parseWarrantyValue(left);
  const rightParsed = parseWarrantyValue(right);
  if (leftParsed && rightParsed) {
    return leftParsed.warranty_kind === rightParsed.warranty_kind
      && leftParsed.warranty_text === rightParsed.warranty_text;
  }
  return normalizeRuleText(left) === normalizeRuleText(right);
}

export function buildWarrantyPreview(text, existingRules = []) {
  const parsed = parseGuaranteeList(text);
  const existingByKey = new Map();
  for (const rule of existingRules) {
    existingByKey.set(canonicalRuleKey(rule.keyword), rule);
  }

  const presentKeys = new Set();
  const rows = [];
  for (const row of parsed) {
    if (row.status !== 'recognized') {
      rows.push(row);
      continue;
    }
    presentKeys.add(row.keyword_key);
    const existing = existingByKey.get(row.keyword_key);
    if (!existing) {
      rows.push({ ...row, status: 'new' });
    } else {
      rows.push({
        ...row,
        status: warrantyTextsEqual(row.warranty_text, existing.warranty_text) ? 'unchanged' : 'changed',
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
      warranty_text: rule.warranty_text,
      existing_id: rule.id,
    });
  }

  const summary = rows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  return { rows, summary };
}

function ruleVariants(keyword) {
  const raw = String(keyword || '').trim();
  const parentheses = raw.match(/\(([^)]*)\)/);
  if (!parentheses) return [canonicalRuleKey(raw)];
  const base = raw.replace(/\([^)]*\)/, '').trim();
  const alternatives = parentheses[1]
    .split(/\s+y\s+|,/)
    .map(value => value.trim())
    .filter(Boolean);
  return alternatives
    .map(value => canonicalRuleKey(`${base} ${value}`))
    .filter(Boolean);
}

function categoryOf(tokens) {
  return tokens.find(token => CATEGORY_TOKENS.has(token)) || null;
}

export function isComboProductName(productName) {
  const normalized = normalizeRuleText(productName);
  if (/\bcombo\b/.test(normalized)) return true;
  if (/[\+&]/.test(String(productName || ''))) return true;
  if (/\bcon\b/.test(normalized)) {
    const categories = canonicalTokens(productName).filter(token => CATEGORY_TOKENS.has(token));
    if (new Set(categories).size > 1) return true;
  }
  if (/[-–—]/.test(String(productName || ''))) {
    const categories = canonicalTokens(productName).filter(token => CATEGORY_TOKENS.has(token));
    return new Set(categories).size > 1;
  }
  return false;
}

export function matchProviderRule(productName, rules = []) {
  const productTokens = canonicalTokens(productName);
  const productCategory = categoryOf(productTokens);
  if (!productTokens.length || !productCategory || isComboProductName(productName)) {
    return { matched: false, ambiguous: false, warranty_text: null, reason: 'sin regla específica' };
  }

  const candidates = [];
  for (const rule of rules) {
    for (const variant of ruleVariants(rule.keyword)) {
      const variantTokens = variant.split(' ').filter(Boolean);
      if (!variantTokens.length || categoryOf(variantTokens) !== productCategory) continue;
      if (!variantTokens.every(token => productTokens.includes(token))) continue;
      candidates.push({
        rule,
        score: variantTokens.length,
        warranty_text: rule.warranty_text,
      });
    }
  }

  if (!candidates.length) {
    return { matched: false, ambiguous: false, warranty_text: null, reason: 'sin regla específica' };
  }
  const bestScore = Math.max(...candidates.map(candidate => candidate.score));
  const best = candidates.filter(candidate => candidate.score === bestScore);
  const warranties = new Set(best.map(candidate => normalizeRuleText(candidate.warranty_text)));
  if (best.length > 1 && warranties.size > 1) {
    return {
      matched: false,
      ambiguous: true,
      warranty_text: null,
      reason: 'reglas específicas con garantías distintas',
      candidates: best.map(candidate => candidate.warranty_text),
    };
  }
  return {
    matched: true,
    ambiguous: false,
    warranty_text: best[0].warranty_text,
    reason: 'regla específica',
    candidates: best.map(candidate => candidate.warranty_text),
  };
}
