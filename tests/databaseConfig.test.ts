import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDatabaseUrlConfig } from '../src/db/index.ts';

describe('Railway PostgreSQL DATABASE_URL parsing & SSL handling', () => {
  it('uses SSL=false for Railway internal hostname (postgres.railway.internal)', () => {
    const res = parseDatabaseUrlConfig(
      'postgresql://postgres:Sup3r%40Secret!@postgres.railway.internal:5432/railway'
    );
    assert.equal(res.meta.host, 'postgres.railway.internal');
    assert.equal(res.meta.database, 'railway');
    assert.equal(res.meta.sslEnabled, false);
    assert.equal(res.poolConfig.ssl, false);
    assert.equal(res.poolConfig.port, 5432);
    assert.equal(res.poolConfig.user, 'postgres');
    assert.equal(res.poolConfig.password, 'Sup3r@Secret!');
    assert.ok(!JSON.stringify(res.meta).includes('Secret'));
  });

  it('uses SSL for public Railway proxy hostname without requiring manual sslmode', () => {
    const res = parseDatabaseUrlConfig(
      'postgresql://postgres:secret@monorail.proxy.rlwy.net:12345/railway'
    );
    assert.equal(res.meta.host, 'monorail.proxy.rlwy.net');
    assert.equal(res.meta.database, 'railway');
    assert.equal(res.meta.sslEnabled, true);
    assert.deepEqual(res.poolConfig.ssl, { rejectUnauthorized: false });
    assert.equal(res.poolConfig.port, 12345);
  });

  it('respects explicit sslmode=disable on public URLs', () => {
    const res = parseDatabaseUrlConfig(
      'postgresql://postgres:secret@db.example.com:5432/goldtrader?sslmode=disable'
    );
    assert.equal(res.meta.sslEnabled, false);
    assert.equal(res.poolConfig.ssl, false);
  });

  it('respects explicit sslmode=require on internal URLs', () => {
    const res = parseDatabaseUrlConfig(
      'postgresql://postgres:secret@postgres.railway.internal:5432/railway?sslmode=require'
    );
    assert.equal(res.meta.sslEnabled, true);
    assert.deepEqual(res.poolConfig.ssl, { rejectUnauthorized: false });
  });

  it('rejects non-postgres URLs without leaking credentials', () => {
    assert.throws(
      () => parseDatabaseUrlConfig('mysql://user:TopSecretPass@host:3306/db'),
      (err: Error) => {
        assert.ok(err.message.includes('postgresql://'));
        assert.ok(!err.message.includes('TopSecretPass'));
        return true;
      }
    );
  });

  it('rejects malformed URLs without leaking credentials', () => {
    assert.throws(
      () => parseDatabaseUrlConfig('not-a-url-TopSecretPass'),
      (err: Error) => {
        assert.ok(err.message.includes('DATABASE_URL is invalid'));
        assert.ok(!err.message.includes('TopSecretPass'));
        return true;
      }
    );
  });
});
