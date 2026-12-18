const CHAT_TIMEOUT_MS = 20000;

export class AIServiceClient {
  constructor({
    baseUrl = process.env.AI_SERVICE_URL,
    fetchImpl = fetch,
  } = {}) {
    if (!baseUrl) throw new Error('AI_SERVICE_URL harus diatur.');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  async sendChatToAI({ sessionId, visitorId, message }) {
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          visitor_id: visitorId,
          session_type: 'customer',
          message,
        }),
        signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
      });
    } catch (cause) {
      const error = new Error('AI Service tidak dapat dihubungi.', { cause });
      error.status = 503;
      error.code = 'ai_service_unavailable';
      throw error;
    }

    let data;
    try {
      data = await response.json();
    } catch (cause) {
      const error = new Error('AI Service mengembalikan respons yang tidak valid.', { cause });
      error.status = 502;
      error.code = 'invalid_ai_service_response';
      throw error;
    }

    if (!response.ok && [429, 503].includes(response.status)
      && typeof data?.reply === 'string' && data.reply.trim()) {
      return { ...data, degraded: true, httpStatus: response.status };
    }

    if (!response.ok) {
      const error = new Error(data?.detail || `AI Service error (${response.status}).`);
      error.status = response.status >= 500 ? 503 : 502;
      error.code = 'ai_service_error';
      throw error;
    }

    if (!Number.isInteger(data?.session_id)
      || typeof data?.reply !== 'string'
      || !data.reply.trim()) {
      const error = new Error('AI Service mengembalikan data chat yang tidak lengkap.');
      error.status = 502;
      error.code = 'invalid_ai_service_response';
      throw error;
    }

    return { ...data, degraded: false, httpStatus: response.status };
  }
}
