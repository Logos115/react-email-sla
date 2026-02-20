import express from 'express';
import crypto from 'crypto';
import axios from 'axios';

export const authRouter = express.Router();

const STATE_SECRET = process.env.WEBHOOK_CLIENT_STATE || 'oauth-state-secret';

function base64url(input) {
  return (Buffer.isBuffer(input) ? input : Buffer.from(input))
    .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createSignedState() {
  const state = base64url(crypto.randomBytes(24));
  const sig = crypto.createHmac('sha256', STATE_SECRET).update(state).digest();
  return `${state}.${base64url(sig)}`;
}

function verifySignedState(signed) {
  if (!signed || typeof signed !== 'string') return null;
  const dot = signed.indexOf('.');
  if (dot === -1) return null;
  const state = signed.slice(0, dot);
  let sigB64 = signed.slice(dot + 1).replace(/-/g, '+').replace(/_/g, '/');
  sigB64 += '='.repeat((4 - (sigB64.length % 4)) % 4);
  const expected = crypto.createHmac('sha256', STATE_SECRET).update(state).digest();
  const received = Buffer.from(sigB64, 'base64');
  if (received.length !== expected.length || !crypto.timingSafeEqual(expected, received)) return null;
  return state;
}

authRouter.get('/login', async (req, res) => {
  const state = createSignedState();

  const params = new URLSearchParams({
    client_id: process.env.CLIENT_ID,
    response_type: 'code',
    redirect_uri: process.env.REDIRECT_URI,
    response_mode: 'query',
    scope: 'openid profile offline_access User.Read https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send',
    state,
    prompt: 'select_account'
  });

  const url = `https://login.microsoftonline.com/${process.env.TENANT_ID}/oauth2/v2.0/authorize?${params.toString()}`;
  res.redirect(url);
});

authRouter.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  const verified = verifySignedState(state);
  if (!code || !verified) return res.status(400).send('Invalid OAuth state');

  const tokenUrl = `https://login.microsoftonline.com/${process.env.TENANT_ID}/oauth2/v2.0/token`;
  const data = new URLSearchParams({
    client_id: process.env.CLIENT_ID,
    client_secret: process.env.CLIENT_SECRET,
    grant_type: 'authorization_code',
    code: String(code),
    redirect_uri: process.env.REDIRECT_URI
  });

  let tokenRes;
  try {
    tokenRes = await axios.post(tokenUrl, data, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  } catch (err) {
    const msg = err.response?.data?.error_description || err.response?.data?.error || err.message;
    return res.status(400).send(`Token exchange failed: ${msg}`);
  }

  const { access_token, refresh_token, expires_in } = tokenRes.data;

  // Get signed-in user UPN to key token storage
  const me = await axios.get('https://graph.microsoft.com/v1.0/me', {
    headers: { Authorization: `Bearer ${access_token}` }
  });

  const upn = me.data.userPrincipalName;

  const prisma = req.app.locals.prisma;
  const expiresAt = new Date(Date.now() + (Number(expires_in) - 60) * 1000);

  await prisma.oAuthToken.upsert({
    where: { userPrincipalName: upn },
    update: { accessToken: access_token, refreshToken: refresh_token, expiresAt },
    create: { userPrincipalName: upn, accessToken: access_token, refreshToken: refresh_token, expiresAt }
  });

  res.send('Auth OK. You can now create the Graph subscription at /graph/subscription/create');
});

/** Clear stored token so you can re-authenticate (e.g. after changing Azure app config).
 *  Requires ADMIN_API_KEY in header (x-admin-key) when set in .env */
authRouter.post('/clear-token', async (req, res) => {
  const key = process.env.ADMIN_API_KEY;
  if (key) {
    const provided = req.headers['x-admin-key'] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (provided !== key) return res.status(401).json({ error: 'Unauthorized' });
  }
  const prisma = req.app.locals.prisma;
  const deleted = await prisma.oAuthToken.deleteMany({});
  res.json({ ok: true, cleared: deleted.count });
});
