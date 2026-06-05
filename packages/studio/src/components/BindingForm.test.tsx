import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BindingForm } from './SchemaForm';
import type { PluginManifest } from '@flowforge/plugin-sdk';

const manifest: PluginManifest = {
  id: 'action.http',
  version: '1.0.0',
  name: 'HTTP Request',
  category: 'action',
  configSchema: { type: 'object', properties: {} },
  inputs: {
    type: 'object',
    properties: {
      url: { type: 'string', title: 'URL' },
    },
  },
  outputs: {
    type: 'object',
    properties: {
      statusCode: { type: 'integer' },
    },
  },
};

const triggerManifest: PluginManifest = {
  id: 'trigger.webhook',
  version: '1.0.0',
  name: 'Webhook',
  category: 'trigger',
  outputs: {
    properties: {
      customer_name: { type: 'string' },
    },
  },
};

describe('BindingForm', () => {
  it('renders expression input with inline binding value', () => {
    render(
      <BindingForm
        manifest={manifest}
        bindings={{ url: 'C:/files/{{node_trigger_1.output.customer_name}}' }}
        upstreamNodes={[{ id: 'node_trigger_1', manifest: triggerManifest }]}
        onChange={() => {}}
      />
    );

    expect(screen.getByText('URL')).toBeTruthy();
    expect(
      screen.getByDisplayValue('C:/files/{{node_trigger_1.output.customer_name}}')
    ).toBeTruthy();
    expect(screen.getByText('Result')).toBeTruthy();
    expect(screen.getByText('C:/files/example')).toBeTruthy();
  });

  it('shows placeholder when manifest has no inputs', () => {
    render(
      <BindingForm
        manifest={{ ...manifest, inputs: undefined }}
        bindings={{}}
        upstreamNodes={[]}
        onChange={() => {}}
      />
    );
    expect(screen.getByText('No input bindings')).toBeTruthy();
  });
});
