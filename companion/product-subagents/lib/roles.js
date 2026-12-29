import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Declarative role library: one JSON file per role (like Claude Code's
 * `.claude/agents/*.md`), loaded from `rolesDir` (default: this plugin's
 * `roles/` directory).
 *
 * Role schema:
 *   id             — stable identifier (file basename)
 *   description    — when to use this role (shown to the delegating model)
 *   provider       — product to delegate to ("" = caller chooses)
 *   permissionMode — "readonly" | "default" | "full" — applies to the REMOTE
 *                    PRODUCT agent, never to the relay model (the relay is
 *                    always a read-only pipe: only product_submit and, when
 *                    allowDelegation, product_delegate).
 *   allowDelegation— whether the subagent may spawn its own subagents
 *   instructions   — extra instructions prepended to the product's task
 *
 * Only an omitted role selects `general`. A typo must not grant its permissions.
 */
export function createRoleLibrary(rolesDir) {
  let cache

  const load = () => {
    if (cache !== undefined) return cache
    cache = Object.create(null)
    try {
      for (const file of readdirSync(rolesDir)) {
        if (!file.endsWith('.json')) continue
        const id = file.slice(0, -'.json'.length)
        try {
          const raw = JSON.parse(readFileSync(join(rolesDir, file), 'utf8'))
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
          if (raw.permissionMode !== undefined && !['readonly', 'default', 'full'].includes(raw.permissionMode)) continue
          if (raw.allowDelegation !== undefined && typeof raw.allowDelegation !== 'boolean') continue
          if (['provider', 'instructions', 'description'].some(key => raw[key] !== undefined && typeof raw[key] !== 'string')) continue
          cache[id] = {
            id,
            description: raw.description || '',
            provider: raw.provider || '',
            permissionMode: raw.permissionMode ?? 'default',
            // delegation defaults ON for standard roles (like Claude Code's
            // general-purpose agents); an explicit `false` bans it (e.g. the
            // Explore role, which must never spawn subagents)
            allowDelegation: raw.allowDelegation !== false,
            instructions: raw.instructions || '',
          }
        } catch {
          // a malformed role file is skipped (never breaks the plugin)
        }
      }
    } catch {
      // roles dir missing → only the built-in fallbacks below
    }
    // A missing or malformed role library must not silently create a full-access role.
    if (!cache.general) {
      cache.general = {
        id: 'general',
        description: '角色目录缺少有效的 general 配置；回退到只读，不允许继续委派。',
        provider: '',
        permissionMode: 'readonly',
        allowDelegation: false,
        instructions: 'Read-only fallback: inspect the task without modifying files or delegating.',
      }
    }
    return cache
  }

  return {
    list() {
      return Object.values(load())
    },
    get(id = 'general') {
      return load()[id] ?? null
    },
  }
}

export function defaultRolesDir() {
  // fileURLToPath (not `.pathname`): on Windows, `import.meta.url` pathname
  // starts with `/C:/…`, which join() would corrupt.
  return join(fileURLToPath(new URL('.', import.meta.url)), '..', 'roles')
}
