#!/usr/bin/env node
/**
 * Promote an existing user to super_admin or create a new super_admin account.
 * Usage:
 *   node backend/scripts/create-super-admin.js <email> [password] [fullName]
 */
const path = require('path');
const bcrypt = require('bcrypt');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Client } = require('pg');

const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';

async function main() {
  const [, , rawEmail, password, fullName] = process.argv;
  if (!rawEmail) {
    console.error('Usage: node backend/scripts/create-super-admin.js <email> [password] [fullName]');
    process.exit(1);
  }
  const email = rawEmail.toLowerCase().trim();
  const databaseUrl = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('Missing POSTGRES_URL or DATABASE_URL in backend/.env');
    process.exit(1);
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const existing = await client.query('SELECT id, email, role FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      await client.query(
        `UPDATE users SET role = 'super_admin', approved_at = COALESCE(approved_at, NOW()), disabled_at = NULL, deleted_at = NULL, is_active = true WHERE email = $1`,
        [email]
      );
      console.log(`Promoted existing user ${email} to super_admin.`);
    } else {
      if (!password || password.length < 8) {
        console.error('User not found. Provide a password (min 8 chars) to create a new super_admin.');
        process.exit(1);
      }
      const hash = await bcrypt.hash(password, 12);
      await client.query(
        `INSERT INTO users (tenant_id, email, password_hash, full_name, role, approved_at, is_active)
         VALUES ($1, $2, $3, $4, 'super_admin', NOW(), true)`,
        [DEFAULT_TENANT_ID, email, hash, fullName || 'Platform Super Admin']
      );
      console.log(`Created new super_admin account: ${email}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
