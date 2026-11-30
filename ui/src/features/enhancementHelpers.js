// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
// Shared decorator & submission helpers for exposing verified A-layer runtime features
// across Lulynx-evolution-V2-ui, Lulynx-evolution-ui, and lora-scripts-ui-main.

export function createSectionDecorator(applyFn) {
  const cache = new WeakMap();
  return function decorateSections(sections, typeId) {
    if (!Array.isArray(sections) || sections.length === 0) return sections;
    let byType = cache.get(sections);
    if (!byType) {
      byType = new Map();
      cache.set(sections, byType);
    }
    const cacheKey = typeId || '__default__';
    if (byType.has(cacheKey)) return byType.get(cacheKey);
    const result = applyFn(sections, typeId);
    byType.set(cacheKey, result);
    return result;
  };
}

export function createSectionAppendContext(sections) {
  const existingKeys = new Set();
  for (const s of sections) {
    for (const f of s.fields || []) {
      if (f && f.key) existingKeys.add(f.key);
    }
  }
  const additions = new Map();
  const extraSections = [];

  const appendToAnchor = (anchors, fields) => {
    const anchorList = Array.isArray(anchors) ? anchors : [anchors];
    let target = null;
    for (const anchor of anchorList) {
      target = sections.find((s) => (s.fields || []).some((f) => f.key === anchor));
      if (target) break;
    }
    if (!target) return false;
    const fresh = fields.filter((f) => f && f.key && !existingKeys.has(f.key));
    if (!fresh.length) return true;
    fresh.forEach((f) => existingKeys.add(f.key));
    additions.set(target, [...(additions.get(target) || []), ...fresh]);
    return true;
  };

  const appendToSectionId = (sectionIds, fields) => {
    const idList = Array.isArray(sectionIds) ? sectionIds : [sectionIds];
    let target = null;
    for (const sid of idList) {
      target = sections.find((s) => s.id === sid);
      if (target) break;
    }
    if (!target) return false;
    const fresh = fields.filter((f) => f && f.key && !existingKeys.has(f.key));
    if (!fresh.length) return true;
    fresh.forEach((f) => existingKeys.add(f.key));
    additions.set(target, [...(additions.get(target) || []), ...fresh]);
    return true;
  };

  const addSection = (sectionDef) => {
    const fresh = (sectionDef.fields || []).filter((f) => f && f.key && !existingKeys.has(f.key));
    if (!fresh.length) return;
    fresh.forEach((f) => existingKeys.add(f.key));
    extraSections.push({ ...sectionDef, fields: fresh });
  };

  const finalize = () => [
    ...sections.map((s) => (additions.has(s) ? { ...s, fields: [...s.fields, ...additions.get(s)] } : s)),
    ...extraSections,
  ];

  return { existingKeys, appendToAnchor, appendToSectionId, addSection, finalize };
}

function parseFloatList(raw) {
  if (Array.isArray(raw)) {
    const nums = raw.map(Number).filter((n) => Number.isFinite(n));
    return nums.length ? nums : undefined;
  }
  const text = String(raw ?? '').trim();
  if (!text) return undefined;
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        const nums = parsed.map(Number).filter((n) => Number.isFinite(n));
        return nums.length ? nums : undefined;
      }
    } catch (_err) {
      return undefined;
    }
  }
  const nums = text.split(/[\s,;]+/).map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n) && Number.isFinite(n));
  return nums.length ? nums : undefined;
}

const VALID_SWAP_STAGES = new Set(['down', 'mid', 'up']);

export function applyTrainingEnhancementArgs(payload) {
  if (!payload || typeof payload !== 'object') return payload;

  if ('block_swap_stage_mask' in payload) {
    const raw = payload.block_swap_stage_mask;
    const list = Array.isArray(raw)
      ? raw
      : String(raw || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const cleaned = list.filter((s) => VALID_SWAP_STAGES.has(s));
    if (cleaned.length) payload.block_swap_stage_mask = cleaned;
    else delete payload.block_swap_stage_mask;
  }

  for (const floatListKey of ['step_expert_boundaries', 'timestep_quantile_eval_quantiles']) {
    if (floatListKey in payload) {
      const parsed = parseFloatList(payload[floatListKey]);
      if (parsed) payload[floatListKey] = parsed;
      else delete payload[floatListKey];
    }
  }

  if ('validation_sample_groups' in payload && typeof payload.validation_sample_groups === 'string') {
    const text = payload.validation_sample_groups.trim();
    if (!text) {
      delete payload.validation_sample_groups;
    } else {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && parsed.length > 0) payload.validation_sample_groups = parsed;
        else delete payload.validation_sample_groups;
      } catch (_err) {
        delete payload.validation_sample_groups;
      }
    }
  }

  return payload;
}
