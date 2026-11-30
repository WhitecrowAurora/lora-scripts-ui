// SPDX-License-Identifier: LicenseRef-PolyFormNoncommercial-1.0.0
import { withOptimizerTrainingEnhancements } from './optimizerTrainingEnhancements.js';
import { withDatasetSamplingEnhancements } from './datasetSamplingEnhancements.js';
import { withHardwareParallelEnhancements } from './hardwareParallelEnhancements.js';
import { withFamilySpecificEnhancements } from './familySpecificEnhancements.js';

export { applyTrainingEnhancementArgs } from './enhancementHelpers.js';

export function withTrainingEnhancements(sections, typeId) {
  return withFamilySpecificEnhancements(
    withHardwareParallelEnhancements(
      withDatasetSamplingEnhancements(
        withOptimizerTrainingEnhancements(sections, typeId),
        typeId,
      ),
      typeId,
    ),
    typeId,
  );
}
