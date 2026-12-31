/**
 * Run Neon migrations
 * This script runs all SQL files in neon-migrations/ folder in order
 */
import { neon } from '@neondatabase/serverless';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

// Load environment variables from .dev.vars
const envFile = readFileSync('.dev.vars', 'utf-8');
const env: Record<string, string> = {};
for (const line of envFile.split('\n')) {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#')) {
    const [key, ...valueParts] = trimmed.split('=');
    if (key && valueParts.length > 0) {
      env[key.trim()] = valueParts.join('=').trim();
    }
  }
}

const connectionString = env.NEON_DATABASE_URL;
if (!connectionString || connectionString.includes('PLACEHOLDER')) {
  console.error('❌ NEON_DATABASE_URL not set in .dev.vars');
  process.exit(1);
}

const sql = neon(connectionString);

async function runMigrations() {
  const migrationsDir = join(process.cwd(), 'neon-migrations');
  const files = readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  console.log(`📁 Found ${files.length} migration files\n`);

  for (const file of files) {
    console.log(`⏳ Running ${file}...`);
    const filePath = join(migrationsDir, file);
    const content = readFileSync(filePath, 'utf-8');

    try {
      // Split SQL into statements, but keep all statements including COMMENT
      const statements = content
        .split(';')
        .map(s => s.trim())
        .filter(s => {
          // Only skip empty lines and pure comment lines (starting with --)
          if (!s) return false;
          const lines = s.split('\n').filter(l => l.trim() && !l.trim().startsWith('--'));
          return lines.length > 0;
        });

      for (let i = 0; i < statements.length; i++) {
        const statement = statements[i];
        if (statement) {
          try {
            // Use .query() for plain SQL execution
            await sql.query(statement, []);
          } catch (err: any) {
            // Skip errors for COMMENT ON statements and duplicate key violations
            if (err.code === '42704' || err.code === '23505') {
              // 42704: undefined_object (comment on non-existent object)
              // 23505: unique_violation (data already exists)
              console.log(`  ⚠️  Skipping: ${err.message}`);
              continue;
            }
            throw err;
          }
        }
      }

      console.log(`✅ ${file} completed\n`);
    } catch (error) {
      console.error(`❌ Error in ${file}:`, error);
      process.exit(1);
    }
  }

  console.log('✨ All migrations completed successfully!');
}

runMigrations().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
