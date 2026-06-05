import { describe, expect, it } from 'vitest';
import { resolveAgentConfigTokens, resolveTokensInValue } from './resolve-tokens.js';

describe('resolveTokensInValue', () => {
  it('partially resolves a single missing token to empty string instead of null', () => {
    const context = {
      node_trigger_1: { output: { body_text: 'Hello caller' } },
    };

    expect(
      resolveTokensInValue('Reply to: {{node_trigger_1.output.body_text}}', context)
    ).toBe('Reply to: Hello caller');

    expect(
      resolveTokensInValue('{{node_trigger_1.output.missing}}', context)
    ).toBe('{{node_trigger_1.output.missing}}');
  });

  it('resolves agent prompt templates without nulling the whole field', () => {
    const config = resolveAgentConfigTokens(
      { promptSource: 'define', prompt: 'Reply to: {{node_trigger_1.output.body_text}}' },
      {},
      {
        node_trigger_1: {
          body_text: "Hello. I'd like to book a table for 2.",
        },
      },
      'node_trigger_1'
    );

    expect(config.prompt).toBe("Reply to: Hello. I'd like to book a table for 2.");
  });
});
