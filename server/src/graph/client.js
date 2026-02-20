import axios from 'axios';

async function refreshAccessToken({ tenantId, clientId, clientSecret, refreshToken }) {
  const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
  const data = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: 'https://graph.microsoft.com/.default offline_access'
  });

  const res = await axios.post(tokenUrl, data, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  return res.data; // access_token, refresh_token (may rotate), expires_in
}

export async function getGraphAccessToken(app) {
  const prisma = app.locals.prisma;

  const tokenRow = await prisma.oAuthToken.findFirst();
  if (!tokenRow) throw new Error('No OAuth token stored. Visit /auth/login first.');

  if (tokenRow.expiresAt.getTime() > Date.now() + 30_000) {
    return { accessToken: tokenRow.accessToken, upn: tokenRow.userPrincipalName };
  }

  const refreshed = await refreshAccessToken({
    tenantId: process.env.TENANT_ID,
    clientId: process.env.CLIENT_ID,
    clientSecret: process.env.CLIENT_SECRET,
    refreshToken: tokenRow.refreshToken
  });

  const expiresAt = new Date(Date.now() + (Number(refreshed.expires_in) - 60) * 1000);
  await prisma.oAuthToken.update({
    where: { userPrincipalName: tokenRow.userPrincipalName },
    data: {
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token || tokenRow.refreshToken,
      expiresAt
    }
  });

  return { accessToken: refreshed.access_token, upn: tokenRow.userPrincipalName };
}

export async function graphGet(accessToken, url) {
  return axios.get(url, { headers: { Authorization: `Bearer ${accessToken}` } });
}
export async function graphPost(accessToken, url, body) {
  return axios.post(url, body, { headers: { Authorization: `Bearer ${accessToken}` } });
}
export async function graphPatch(accessToken, url, body) {
  return axios.patch(url, body, { headers: { Authorization: `Bearer ${accessToken}` } });
}
export async function graphDelete(accessToken, url) {
  return axios.delete(url, { headers: { Authorization: `Bearer ${accessToken}` } });
}
