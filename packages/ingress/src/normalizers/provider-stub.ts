export interface ProviderStubResult {
  supported: false;
  provider: string;
  message: string;
  docHint: string;
}

export function providerStubResponse(provider: string): ProviderStubResult {
  return {
    supported: false,
    provider,
    message: `Provider "${provider}" ingress adapter is not implemented yet (Phase 5b).`,
    docHint: 'See docs/LAYER5_INTEGRATION_GUIDE.md for planned provider webhooks.',
  };
}

export function normalizeProviderStubBody(
  provider: string,
  body: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...body,
    _ingress: {
      channel: 'webhook',
      provider,
      stub: true,
    },
  };
}
