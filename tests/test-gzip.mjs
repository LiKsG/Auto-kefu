// 底层测量：直接拿传输字节数（不让 fetch 自动解压）
import http from 'node:http';
import zlib from 'node:zlib';

const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const u = new URL(BASE);

function raw(pathname, gzip) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: u.hostname, port: u.port || 80, path: pathname, method: 'GET',
      headers: gzip ? { 'Accept-Encoding': 'gzip' } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let body = buf;
        if (res.headers['content-encoding'] === 'gzip') {
          try { body = zlib.gunzipSync(buf); } catch {}
        }
        resolve({ bytes: buf.length, bodyBytes: body.length, enc: res.headers['content-encoding'] || '无' });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

for (const p of ['/', '/lab.html']) {
  const plain = await raw(p, false);
  const gz = await raw(p, true);
  const saved = plain.bytes ? ((1 - gz.bytes / plain.bytes) * 100).toFixed(1) : '0';
  console.log(`${p.padEnd(12)} 传输 ${(plain.bytes / 1024).toFixed(1)} KB → gzip ${(gz.bytes / 1024).toFixed(1)} KB　省 ${saved}%　编码 ${gz.enc}　解压后 ${(gz.bodyBytes / 1024).toFixed(1)} KB（应等于原始）`);
}
