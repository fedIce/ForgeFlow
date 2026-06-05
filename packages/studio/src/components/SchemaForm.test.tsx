import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SchemaForm } from './SchemaForm';

describe('SchemaForm', () => {
  it('renders config schema fields', () => {
    render(
      <SchemaForm
        schema={{
          type: 'object',
          properties: {
            baseUrl: { type: 'string', title: 'Base URL' },
            retries: { type: 'integer', default: 3 },
          },
          required: ['baseUrl'],
        }}
        values={{ baseUrl: 'https://example.com' }}
        onChange={() => {}}
      />
    );

    expect(screen.getByText('Base URL *')).toBeTruthy();
    expect(screen.getByDisplayValue('https://example.com')).toBeTruthy();
  });
});
