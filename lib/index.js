/**
 * Host half of the Agent Workbench.
 *
 * Intentionally empty: the workbench reads the host's existing
 * `subagentCatalog` projections and reuses the native client conversation
 * factories. It must not register tools, providers, presets, or a second
 * session/chat source.
 */

export const name = 'dsh-plugin-agent-workbench'
export const inject = []

/** No host-side state, tools, or services are installed. */
export function apply() {}
