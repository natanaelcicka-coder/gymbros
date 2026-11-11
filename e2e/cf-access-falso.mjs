// Cloudflare Access de mentira, SOLO para los E2E: publica una clave pública en /cdn-cgi/access/certs
// y firma tokens en /token. La Admin corre con CF_ACCESS_TEAM_DOMAIN apuntando acá, así el E2E
// ejercita la verificación real del JWT (proxy.ts) en vez de saltearla.
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const PORT = Number(process.env.CF_FALSO_PORT ?? 3999);
const ISSUER = `http://127.0.0.1:${PORT}`;
const AUDIENCE = 'e2e';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'RS256', use: 'sig' };

createServer(async (req, res) => {
  if (req.url === '/cdn-cgi/access/certs') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [jwk] }));
  } else if (req.url === '/token') {
    const token = await new SignJWT({ email: 'e2e@gymbros.test' })
      .setProtectedHeader({ alg: 'RS256', kid: 'e2e' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(privateKey);
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(token);
  } else {
    res.writeHead(404).end();
  }
}).listen(PORT, '127.0.0.1');
