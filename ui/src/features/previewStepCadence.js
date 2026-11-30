// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
const STEP_KEYS = new Set(['sample_every', 'sample_every_n_steps']);
const hasValue = value => value != null && value !== '';

export function normalizePreviewStepCadence(config) {
  const canonical = config.sample_every;
  const alias = config.sample_every_n_steps;
  if (!hasValue(canonical) && !hasValue(alias)) return config;
  // Old UI drafts always included canonical=0 beside the editable alias.
  const value = hasValue(alias) && (!hasValue(canonical) || Number(canonical) === 0)
    ? alias : canonical;
  return { ...config, sample_every: value, sample_every_n_steps: value };
}

/** @returns {Record<string, unknown>} */
export function previewStepCadenceEdit(key, value) {
  return STEP_KEYS.has(key)
    ? { sample_every: hasValue(value) ? value : 0, sample_every_n_steps: value }
    : { [key]: value };
}

export function applyPreviewStepCadence(payload) {
  const normalized = normalizePreviewStepCadence(payload);
  if (hasValue(normalized.sample_every)) payload.sample_every = Number(normalized.sample_every);
  delete payload.sample_every_n_steps;
}
