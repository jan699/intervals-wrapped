import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createArenaServer } from '../server/index.js';

function rawGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('HTTP compression (br/gzip) and ETag 304 Not Modified work on API and static assets', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-bw-'));
  const { server } = createArenaServer({
    dataDir: tmpDir,
    remotePersistence: null,
    rateLimitEnabled: false,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Uncompressed vs gzip vs brotli on /api/rooms/DEMO-POLO/race?period=season
    const rawApi = await rawGet(port, '/api/rooms/DEMO-POLO/race?period=season&layer=all', {
      'Accept-Encoding': 'identity',
    });
    assert.equal(rawApi.status, 200);
    assert.equal(rawApi.headers['content-encoding'], undefined);
    assert.ok(rawApi.headers.etag, 'API GET response should include ETag');
    assert.ok(rawApi.body.length > 100_000, 'Expected large uncompressed season JSON');

    const gzApi = await rawGet(port, '/api/rooms/DEMO-POLO/race?period=season&layer=all', {
      'Accept-Encoding': 'gzip',
    });
    assert.equal(gzApi.status, 200);
    assert.equal(gzApi.headers['content-encoding'], 'gzip');
    assert.ok(gzApi.body.length < rawApi.body.length * 0.2, 'gzip should shrink JSON by >80%');
    const decodedGz = JSON.parse(zlib.gunzipSync(gzApi.body).toString('utf8'));
    assert.equal(decodedGz.room.code, 'DEMO-POLO');

    const brApi = await rawGet(port, '/api/rooms/DEMO-POLO/race?period=season&layer=all', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(brApi.status, 200);
    assert.equal(brApi.headers['content-encoding'], 'br');
    assert.ok(brApi.body.length < rawApi.body.length * 0.18, 'brotli should shrink JSON by >82%');
    const decodedBr = JSON.parse(zlib.brotliDecompressSync(brApi.body).toString('utf8'));
    assert.equal(decodedBr.room.code, 'DEMO-POLO');

    // 2. ETag conditional GET -> 304 Not Modified with 0-byte body on API
    const notModApi = await rawGet(port, '/api/rooms/DEMO-POLO/race?period=season&layer=all', {
      'Accept-Encoding': 'br, gzip',
      'If-None-Match': brApi.headers.etag,
    });
    assert.equal(notModApi.status, 304);
    assert.equal(notModApi.body.length, 0);

    // 3. Static asset compression + ETag 304 on /styles/main.css
    const rawCss = await rawGet(port, '/styles/main.css', { 'Accept-Encoding': 'identity' });
    assert.equal(rawCss.status, 200);
    assert.ok(rawCss.headers.etag, 'Static CSS should include ETag');

    const brCss = await rawGet(port, '/styles/main.css', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(brCss.status, 200);
    assert.equal(brCss.headers['content-encoding'], 'br');
    assert.ok(brCss.body.length < rawCss.body.length * 0.3, 'brotli should shrink CSS by >70%');

    const notModCss = await rawGet(port, '/styles/main.css', {
      'Accept-Encoding': 'br, gzip',
      'If-None-Match': brCss.headers.etag,
    });
    assert.equal(notModCss.status, 304);
    assert.equal(notModCss.body.length, 0);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
