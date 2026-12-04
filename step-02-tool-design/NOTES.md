Live server URL: https://learn-mcp-step-02.munzaashrafmalik.workers.dev/mcp

# Step 02: Designing Good Tools - Notes

## What I Built

Replaced Step 01's demo tools with a **notes management system** using 4 well-designed tools:

### Tools:

1. **`list_notes`** - List all notes (read-only)
   - Returns ID, title, and creation date
   - Marked with `readOnlyHint: true`
   - Empty input schema

2. **`get_note`** - Read a specific note
   - Required field: `id` (from list_notes)
   - Returns full content with structured JSON
   - Marked with `readOnlyHint: true`

3. **`create_note`** - Create new note
   - Required fields: `title` (1-100 chars), `content` (1-5000 chars)
   - Tight input schema prevents bad calls
   - Returns generated note ID

4. **`delete_note`** - Delete a note (destructive)
   - Required field: `id`
   - Marked with `destructiveHint: true` (warns user)
   - Checks if note exists before deleting

## Key Design Principles Applied

✅ **Clear descriptions** - Each tool explains when to use it  
✅ **Tight schemas** - String length limits, required fields  
✅ **Structured output** - Text summary + JSON resource  
✅ **Useful errors** - "Note not found" with recovery hints  
✅ **Proper annotations** - Read-only vs destructive marked  
✅ **Stateless** - Data in Workers KV, NOT Worker memory  

## Storage: Workers KV

- **Why KV?** Cloudflare runs many Worker copies - data must survive between requests
- **Why NOT memory?** Worker memory resets between requests
- **Namespace:** `NOTES` (ID: `b13bf70e8a444ad5904a3a5e8abe4af5`)
- **Local dev:** Uses local KV (safe)
- **Production:** Uses remote KV automatically

## Bundle Size

- Uncompressed: 1238.37 KiB
- Gzipped: 213.75 KiB
