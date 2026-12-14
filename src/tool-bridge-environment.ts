import type { HarnessToolBridge } from './tool-bridge.ts'

/** Extend the managed child's config without writing a project's config file. */
export async function toolBridgeEnvironment(bridge: HarnessToolBridge, pluginDirectory: string): Promise<Record<string, string>> {
  const address = await bridge.start()
  let config: Record<string, unknown> = {}
  if (process.env.OPENCODE_CONFIG_CONTENT !== undefined) {
    let parsed: unknown
    try {
      parsed = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT)
    } catch {
      // Do not echo the raw environment value (it may carry credentials)
      // into logs or error surfaces.
      throw new Error('OPENCODE_CONFIG_CONTENT must be valid JSON')
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('OPENCODE_CONFIG_CONTENT must be a JSON object')
    config = parsed as Record<string, unknown>
  }
  if (config.plugins !== undefined && !Array.isArray(config.plugins)) throw new Error('OpenCode plugins must be an array')
  if (Array.isArray(config.plugins) && config.plugins.some((entry) => typeof entry !== 'string')) {
    throw new Error('OpenCode plugins must be strings')
  }
  return {
    DSH_OPENCODE_BRIDGE_URL: address.baseUrl,
    DSH_OPENCODE_BRIDGE_TOKEN: address.token,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, plugins: [...(config.plugins as unknown[] | undefined ?? []), pluginDirectory] }),
  }
}
