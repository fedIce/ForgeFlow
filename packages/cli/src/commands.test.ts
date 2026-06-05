import { describe, expect, it } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cmdValidate, cmdTest, cmdRun, cmdPack, cmdPublish } from '../src/commands.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const samplePlugin = join(__dirname, '../../plugins/samples/action.http');

describe('CLI commands', () => {
  it('validates sample plugin manifest', () => {
    const result = cmdValidate(samplePlugin);
    expect(result.ok).toBe(true);
  });

  it('tests sample plugin manifest I/O', () => {
    const result = cmdTest(samplePlugin);
    expect(result.ok).toBe(true);
  });

  it('runs linear-workflow fixture', async () => {
    const result = await cmdRun({ fixture: 'linear-workflow' });
    expect(result.ok).toBe(true);
  });

  it('packs sample plugin', () => {
    const outDir = join(__dirname, '../../.test-output');
    const result = cmdPack(samplePlugin, outDir);
    expect(result.ok).toBe(true);
    expect(result.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it('publishes to in-memory catalog', async () => {
    const result = await cmdPublish(samplePlugin);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('action.http');
  });
});
