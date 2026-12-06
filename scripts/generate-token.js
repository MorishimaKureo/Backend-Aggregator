import 'dotenv/config';

const baseUrl = (process.env.API_BASE_URL ?? process.env.GRAB_API ?? 'http://localhost:3001')
  .replace(/\/+$/, '');
const { CLIENT_ID: clientId, CLIENT_SECRET: clientSecret } = process.env;

if (!clientId || !clientSecret) {
  console.error('CLIENT_ID dan CLIENT_SECRET harus diatur di .env.');
  process.exitCode = 1;
} else {
  try {
    const response = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: process.env.SCOPE ?? 'food.partner_api',
      }),
    });
    const result = await response.json();

    if (!response.ok || !result.access_token) {
      console.error(`Gagal meminta token (HTTP ${response.status}): ${result.error_description ?? result.error ?? 'respons tidak valid'}`);
      process.exitCode = 1;
    } else {
      console.log(`Authorization: Bearer ${result.access_token}`);
    }
  } catch (error) {
    console.error(`Tidak dapat meminta token dari ${baseUrl}: ${error.message}`);
    process.exitCode = 1;
  }
}
