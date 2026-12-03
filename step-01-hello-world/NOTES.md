Live server URL: https://learn-mcp-step-01.munzaashrafmalik.workers.dev/mcp

# Step 01: Hello World - Notes

## Package Updates

### Vitest Plugin Switch
- Replaced deprecated `@cloudflare/vitest-pool-workers@0.23.0` with `@cloudflare/vitest-plugin@1.8.4`
- Old package will not receive future updates
- New package uses plugin-based approach instead of pool-based

### Wrangler Version
- Using `wrangler@4.164.0` (pinned, 14+ days old)
- Updated alongside vitest-plugin for compatibility

### Beta Miniflare
- Using `miniflare@5.20261117.0-beta` (shared by wrangler and vitest-plugin)
- Used only for local dev (`wrangler dev`) and tests (`vitest run`)
- Does NOT appear in the deployed Worker

### Compatibility Date
- Using `compatibility_date: "2026-11-24"` (not the day of writing) because wrangler 4.164.0 supports up to that date

### Security
- Zero vulnerabilities after package updates
- All packages are 14+ days old to ensure stability

## Development Commands
- Local dev: `npm run dev`
- Type check: `npm run typecheck`
- Run tests: `npm test`

## Testing
- The server accepted tools/call without an initialize step (verified by the test).
- Response Content-Type: `text/event-stream` (Streamable HTTP)

## Bundle Check
- Command: `wrangler deploy --dry-run --outdir dist`
- Size: 1233.51 KiB uncompressed, 213.07 KiB gzipped
- Packages in bundle (from source map): `@modelcontextprotocol/core`, `core-internal`, `server`, `agents`, `zod`
- Dev dependencies verified absent: `miniflare` and `sharp` (0 matches), `undici` (one match inside another library's comment text, not a bundled file)

## Tools
- `greet`: Takes a required name and returns a friendly greeting
- `get_time`: Takes an optional IANA timezone and returns current time (with error handling for invalid timezones)
