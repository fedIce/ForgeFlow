import _Ajv from 'ajv';
import type { ErrorObject, ValidateFunction } from 'ajv';
import _addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginManifest } from '../types.js';

const Ajv = _Ajv as unknown as new (options?: object) => {
  compile(schema: object): ValidateFunction;
};
const addFormats = _addFormats as unknown as (ajv: InstanceType<typeof Ajv>) => void;

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadSchema(): object {
  const schemaPath = join(__dirname, '..', '..', 'schemas', 'plugin-manifest.schema.json');
  return JSON.parse(readFileSync(schemaPath, 'utf-8')) as object;
}

export class ManifestValidationError extends Error {
  constructor(
    message: string,
    public readonly errors: ErrorObject[] | null | undefined
  ) {
    super(message);
    this.name = 'ManifestValidationError';
  }
}

export class ManifestValidator {
  private readonly validate: ValidateFunction;

  constructor() {
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    this.validate = ajv.compile(loadSchema());
  }

  validateManifest(manifest: unknown): asserts manifest is PluginManifest {
    const valid = this.validate(manifest);
    if (!valid) {
      throw new ManifestValidationError(
        'Plugin manifest failed schema validation',
        this.validate.errors
      );
    }
    validateManifestSemantics(manifest as PluginManifest);
  }

  isValid(manifest: unknown): manifest is PluginManifest {
    if (this.validate(manifest) !== true) return false;
    try {
      validateManifestSemantics(manifest as PluginManifest);
      return true;
    } catch {
      return false;
    }
  }
}

export function validateManifestSemantics(manifest: PluginManifest): void {
  if (!manifest.compatibleWorkflowSchema.includes('1.0.0')) {
    throw new ManifestValidationError(
      'Manifest must declare compatibleWorkflowSchema including "1.0.0"',
      null
    );
  }

  if (!manifest.id.includes('.') && manifest.category !== 'utility') {
    throw new ManifestValidationError(
      'Plugin id should use namespace format e.g. action.http',
      null
    );
  }
}

export const manifestValidator = new ManifestValidator();
