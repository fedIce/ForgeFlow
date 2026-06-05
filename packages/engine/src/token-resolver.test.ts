import { describe, expect, it } from 'vitest';
import { TokenHydrationResolver, TokenResolutionError, buildExecutionContext, prepareNodeExecutionFields } from '../src/token-resolver.js';

describe('TokenHydrationResolver', () => {
  const context = buildExecutionContext(
    'node_trigger_1',
    { customer_name: 'Alice', party_size: 4 },
    {
      node_action_1: { output: { formatted_name: 'ALICE' }, status: 'success' },
    }
  );

  it('resolves simple token paths', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    expect(resolver.resolveValue('{{node_trigger_1.output.customer_name}}', context)).toBe('Alice');
  });

  it('resolves nested binding objects', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    const result = resolver.resolveBindings(
      {
        name: '{{node_trigger_1.output.customer_name}}',
        size: '{{node_trigger_1.output.party_size}}',
      },
      context
    );
    expect(result).toEqual({ name: 'Alice', size: 4 });
  });

  it('interpolates partial string tokens', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    const result = resolver.resolveValue(
      'Booking for {{node_trigger_1.output.customer_name}}',
      context
    );
    expect(result).toBe('Booking for Alice');
  });

  it('returns null for missing keys in null mode', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
    expect(resolver.resolveValue('{{missing.path}}', context)).toBeNull();
  });

  it('returns default for missing keys in default mode', () => {
    const resolver = new TokenHydrationResolver({
      missingKeyMode: 'default',
      defaultValue: 'N/A',
    });
    expect(resolver.resolveValue('{{missing.path}}', context)).toBe('N/A');
  });

  it('throws in fail mode for missing keys', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    expect(() => resolver.resolveValue('{{missing.path}}', context)).toThrow(TokenResolutionError);
  });

  it('rejects unsafe token paths', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    expect(() => resolver.resolveValue('{{__proto__.polluted}}', context)).toThrow(TokenResolutionError);
  });
});

describe('prepareNodeExecutionFields', () => {
  const context = buildExecutionContext(
    'node_trigger_1',
    { body_text: 'Table for two', provider_event_id: 'CA-123' },
    {}
  );

  it('resolves agent config tokens and merges trigger payload for fromInput', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
    const { config, inputContext } = prepareNodeExecutionFields(
      {
        type: 'ai_agent.tools',
        config: {
          promptSource: 'fromInput',
          sessionId: '{{node_trigger_1.output.provider_event_id}}',
          systemMessage: 'Caller said: {{node_trigger_1.output.body_text}}',
        },
      },
      context,
      { body_text: 'Table for two', provider_event_id: 'CA-123' },
      resolver
    );

    expect(config?.sessionId).toBe('CA-123');
    expect(config?.systemMessage).toBe('Caller said: Table for two');
    expect(inputContext.body_text).toBe('Table for two');
  });

  it('resolves define-mode prompt tokens and still exposes trigger speech in inputContext', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
    const { config, inputContext } = prepareNodeExecutionFields(
      {
        type: 'ai_agent.tools',
        config: {
          promptSource: 'define',
          prompt: 'Reply to: {{node_trigger_1.output.body_text}}',
        },
      },
      context,
      { body_text: 'Table for two', provider_event_id: 'CA-123' },
      resolver
    );

    expect(config?.prompt).toBe('Reply to: Table for two');
    expect(inputContext.body_text).toBe('Table for two');
  });

  it('passes upstream outputs through transform nodes without bindings', () => {
    const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
    const upstreamContext = buildExecutionContext(
      'node_trigger_1',
      { customer_name: 'Alice', party_size: 4 },
      {
        node_trigger_1: { status: 'success', output: { customer_name: 'Alice', party_size: 4 } },
      }
    );
    const { inputContext } = prepareNodeExecutionFields(
      { type: 'action.transform', config: {} },
      upstreamContext,
      { customer_name: 'Alice', party_size: 4 },
      resolver
    );

    expect(inputContext).toEqual({ customer_name: 'Alice', party_size: 4 });
  });
});
