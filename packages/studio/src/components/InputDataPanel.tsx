import { useMemo, useState } from 'react';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { ConnectedNode } from '../lib/nodeGraph';
import {
  buildOutputTree,
  filterOutputTree,
  flattenOutputTree,
  type OutputTreeNode,
} from '../lib/outputTree';
import { OutputSchemaTree } from './OutputSchemaTree';
import { setDragToken } from './ExpressionInput';

type InputView = 'schema' | 'table' | 'json';

interface InputDataPanelProps {
  upstream: ConnectedNode[];
  manifests: Map<string, PluginManifest>;
  upstreamOutputCache?: Record<string, Record<string, unknown>>;
  isTrigger?: boolean;
  triggerType?: string;
  mockPayload?: Record<string, unknown>;
  onMockPayloadChange?: (payload: Record<string, unknown>) => void;
  onTestTrigger?: () => void;
  executing?: boolean;
  listening?: boolean;
}

function triggerListenTitle(triggerType?: string): string {
  if (triggerType === 'trigger.webhook') return 'Pull in events from Webhook';
  if (triggerType === 'trigger.voice.twilio') return 'Listen for Twilio voice calls';
  if (triggerType === 'trigger.sms.twilio') return 'Listen for Twilio SMS';
  if (triggerType === 'trigger.chat') return 'Listen for chat messages';
  if (triggerType === 'trigger.whatsapp') return 'Listen for WhatsApp messages';
  if (triggerType === 'trigger.email.inbound') return 'Listen for inbound email';
  if (triggerType?.startsWith('trigger.')) return 'Listen for trigger events';
  return 'Pull in events from Webhook';
}

function triggerListenHint(triggerType?: string): string {
  if (triggerType === 'trigger.webhook') {
    return 'Keeps listening after each request. Incoming webhook test URL, production URL (when published), and booking widget submissions run the full workflow automatically. Use "Test this trigger" above to run only this node with mock data.';
  }
  if (triggerType === 'trigger.voice.twilio') {
    return 'Studio test-listen survives page refresh and stays active until you click Stop (toolbar or here). Production Twilio calls use the published webhook on your API server. Receptionist mode loops until Voice Speak or Voice Respond sets endCall. Use Simulate inbound for unsigned tests.';
  }
  if (triggerType === 'trigger.chat') {
    return 'Send chat messages from Parameters or POST to the chat API. Each message runs the full workflow while listening. Connect AI Agent with prompt source From input data so body_text becomes the agent prompt. Use the same session ID for memory across turns.';
  }
  if (triggerType === 'trigger.sms.twilio') {
    return 'Keeps listening after each SMS. Incoming messages run the full workflow. Use "Simulate inbound" in Parameters for local testing. Use "Test this trigger" above for mock data only.';
  }
  return 'Keeps listening after each event and runs the full workflow automatically. Use "Test this trigger" above to run only this node with mock data.';
}

export function InputDataPanel({
  upstream,
  manifests,
  upstreamOutputCache,
  isTrigger,
  triggerType,
  mockPayload,
  onMockPayloadChange,
  onTestTrigger,
  executing,
  listening,
}: InputDataPanelProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [view, setView] = useState<InputView>('schema');
  const [search, setSearch] = useState('');
  const active = upstream[activeIndex];
  const hasTriggerUpstream = upstream.some((entry) => entry.node.type === 'trigger.webhook');
  const showWorkflowMockPayload = !isTrigger && hasTriggerUpstream && onMockPayloadChange;

  const manifest = active ? manifests.get(active.node.type) : undefined;
  const cachedOutput = active ? upstreamOutputCache?.[active.node.id] : undefined;
  const tree = useMemo(
    () => (active ? buildOutputTree(active.node.id, manifest, cachedOutput) : null),
    [active, manifest, cachedOutput]
  );
  const filteredTree = useMemo(
    () => (tree && search ? filterOutputTree(tree, search) : tree),
    [tree, search]
  );
  const tableRows = useMemo(() => (tree ? flattenOutputTree(tree) : []), [tree]);
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tableRows;
    return tableRows.filter(
      (row) =>
        row.label.toLowerCase().includes(q) ||
        row.token.toLowerCase().includes(q) ||
        row.path.join('.').toLowerCase().includes(q)
    );
  }, [tableRows, search]);

  if (upstream.length === 0) {
    return (
      <div className="node-panel node-panel-input">
        <div className="node-panel-header">
          <h3>Input</h3>
        </div>
        <div className="node-panel-body node-panel-empty">
          {isTrigger ? (
            <div className="trigger-input-cta">
              <p className="trigger-cta-title">{triggerListenTitle(triggerType)}</p>
              <button
                type="button"
                className="btn-execute btn-execute-block"
                disabled={executing && !listening}
                onClick={onTestTrigger}
              >
                {listening ? 'Stop listening' : executing ? 'Listening…' : 'Listen for events'}
              </button>
              <p className="panel-hint muted">{triggerListenHint(triggerType)}</p>
              <label className="form-field mock-payload-field">
                <span>Mock payload (JSON)</span>
                <textarea
                  className="mock-payload-editor"
                  rows={8}
                  value={JSON.stringify(mockPayload ?? {}, null, 2)}
                  onChange={(e) => {
                    try {
                      onMockPayloadChange?.(JSON.parse(e.target.value) as Record<string, unknown>);
                    } catch {
                      /* allow invalid JSON while typing */
                    }
                  }}
                />
              </label>
            </div>
          ) : (
            <>
              <p className="muted">No upstream nodes connected.</p>
              <p className="muted panel-hint">Connect a node to this one to map its outputs as inputs.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="node-panel node-panel-input">
      <div className="node-panel-header">
        <h3>Input</h3>
        {upstream.length > 1 && (
          <div className="node-panel-tabs" role="tablist">
            {upstream.map((entry, index) => {
              const name = manifests.get(entry.node.type)?.name ?? entry.node.type;
              return (
                <button
                  key={entry.edgeId}
                  type="button"
                  role="tab"
                  aria-selected={index === activeIndex}
                  className={`node-panel-tab ${index === activeIndex ? 'active' : ''}`}
                  onClick={() => setActiveIndex(index)}
                >
                  {name}
                </button>
              );
            })}
          </div>
        )}
        <input
          type="search"
          className="input-search"
          placeholder="Search previous nodes' fields"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="view-toggle" role="tablist" aria-label="Input data view">
          {(['schema', 'table', 'json'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={view === mode}
              className={`view-toggle-btn ${view === mode ? 'active' : ''}`}
              onClick={() => setView(mode)}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {active && filteredTree && (
        <div className="node-panel-body">
          <div className="io-node-label">
            <span className="io-node-name">{manifest?.name ?? active.node.type}</span>
            <span className="io-node-id">{active.node.id}</span>
          </div>

          {view === 'schema' && (
            <>
              <div
                className="io-json-root io-field-draggable"
                draggable
                onDragStart={(e) => setDragToken(e, `{{${active.node.id}.output}}`)}
                title={`Drag entire output: {{${active.node.id}.output}}`}
              >
                <span className="io-json-root-label">Entire output</span>
                <span className="io-field-token">{`{{${active.node.id}.output}}`}</span>
              </div>
              <OutputSchemaTree tree={filteredTree} />
            </>
          )}

          {view === 'table' && (
            <div className="io-table-wrap">
              <table className="io-table">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Type</th>
                    <th>Sample</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="muted">
                        No matching fields
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => (
                      <tr
                        key={row.path.join('.') || 'root'}
                        className="io-table-row-draggable"
                        draggable
                        onDragStart={(e) => setDragToken(e, row.token)}
                        title={`Drag: ${row.token}`}
                      >
                        <td>{row.path.join('.') || row.label}</td>
                        <td>{row.type}</td>
                        <td className="io-table-sample">{row.sample}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {view === 'json' && (
            <JsonTreeView tree={filteredTree} nodeId={active.node.id} />
          )}

          <p className="panel-hint muted">Drag fields or objects into expression inputs. Tokens insert inline at the cursor.</p>

          {showWorkflowMockPayload && (
            <label className="form-field mock-payload-field">
              <span>Workflow test payload (JSON)</span>
              <p className="panel-hint muted">
                Used as webhook trigger input when you execute this node or downstream nodes.
              </p>
              <textarea
                className="mock-payload-editor"
                rows={6}
                value={JSON.stringify(mockPayload ?? {}, null, 2)}
                onChange={(e) => {
                  try {
                    onMockPayloadChange(JSON.parse(e.target.value) as Record<string, unknown>);
                  } catch {
                    /* allow invalid JSON while typing */
                  }
                }}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

function JsonTreeView({ tree, nodeId }: { tree: OutputTreeNode; nodeId: string }) {
  const json = JSON.stringify(tree.value, null, 2);

  return (
    <div className="io-json-view">
      <div
        className="io-json-root io-field-draggable"
        draggable
        onDragStart={(e) => setDragToken(e, `{{${nodeId}.output}}`)}
        title={`Drag entire output: {{${nodeId}.output}}`}
      >
        <span className="io-json-root-label">Entire output object</span>
        <span className="io-field-token">{`{{${nodeId}.output}}`}</span>
      </div>
      <pre className="io-json-block">{json}</pre>
      <ul className="io-json-paths">
        {flattenOutputTree(tree).map((row) => (
          <li key={row.path.join('.') || 'root'}>
            <div
              className="io-field io-field-draggable io-json-path-row"
              draggable
              onDragStart={(e) => setDragToken(e, row.token)}
            >
              <span className="io-field-name">{row.path.join('.') || row.label}</span>
              <span className="io-field-type">{row.type}</span>
              <span className="io-field-token">{row.token}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
