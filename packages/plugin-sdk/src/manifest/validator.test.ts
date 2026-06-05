import { describe, expect, it } from 'vitest';
import { manifestValidator, ManifestValidationError } from '../manifest/validator.js';
import { triggerWebhookManifest, actionTransformManifest } from '@flowforge/plugins';

describe('ManifestValidator', () => {
  it('validates built-in trigger manifest', () => {
    expect(() => manifestValidator.validateManifest(triggerWebhookManifest)).not.toThrow();
  });

  it('validates built-in action manifest', () => {
    expect(() => manifestValidator.validateManifest(actionTransformManifest)).not.toThrow();
  });

  it('rejects manifest missing required fields', () => {
    expect(manifestValidator.isValid({ id: 'bad' })).toBe(false);
  });

  it('rejects manifest without compatibleWorkflowSchema 1.0.0', () => {
    const bad = {
      ...triggerWebhookManifest,
      compatibleWorkflowSchema: ['2.0.0'],
    };
    expect(() => manifestValidator.validateManifest(bad)).toThrow(ManifestValidationError);
  });

  it('rejects invalid semver version', () => {
    const bad = { ...triggerWebhookManifest, version: 'not-semver' };
    expect(manifestValidator.isValid(bad)).toBe(false);
  });

  it('rejects invalid category', () => {
    const bad = { ...triggerWebhookManifest, category: 'invalid' };
    expect(manifestValidator.isValid(bad)).toBe(false);
  });
});
