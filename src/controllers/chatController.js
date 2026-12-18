export function createChatController({ chatRepository, aiClient }) {
  return {
    async startSession(req, res, next) {
      try {
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
        const visitorId = typeof req.body?.visitorId === 'string'
          ? req.body.visitorId.trim()
          : '';
        const hasCustomerIdentity = Boolean(name && phone);
        const hasPartialCustomerIdentity = Boolean(name || phone);
        if ((hasPartialCustomerIdentity
          && (!hasCustomerIdentity || name.length > 150 || phone.length > 30))
          || (!hasCustomerIdentity && (!visitorId || visitorId.length > 100))) {
          return res.status(400).json({
            error: 'invalid_customer',
            message: 'Isi nama dan nomor telepon yang valid, atau ID pengunjung (maksimal 100 karakter).',
          });
        }

        const session = await chatRepository.startChatSession({
          name: hasCustomerIdentity ? name : null,
          phone: hasCustomerIdentity ? phone : null,
          visitorId: hasCustomerIdentity ? null : visitorId,
        });
        return res.status(201).json({ success: true, data: session });
      } catch (error) {
        return next(error);
      }
    },

    async addMessage(req, res, next) {
      try {
        const sessionId = req.params.sessionId;
        if (!/^[1-9]\d{0,18}$/.test(sessionId)
          || BigInt(sessionId) > 9223372036854775807n) {
          return res.status(400).json({
            error: 'invalid_chat_session_id',
            message: 'ID sesi chat harus berupa bilangan bulat positif.',
          });
        }

        const messageText = typeof req.body?.messageText === 'string'
          ? req.body.messageText.trim()
          : '';
        const maxMessageLength = aiClient ? 1000 : 10000;
        if (!messageText || messageText.length > maxMessageLength) {
          return res.status(400).json({
            error: 'invalid_message',
            message: `Isi pesan wajib diisi dan maksimal ${maxMessageLength} karakter.`,
          });
        }

        if (aiClient) {
          const session = await chatRepository.getActiveChatSession(sessionId);
          if (!session) {
            return res.status(404).json({
              error: 'chat_session_not_found',
              message: 'Sesi chat tidak ditemukan atau sudah berakhir.',
            });
          }

          const numericSessionId = Number(sessionId);
          if (!Number.isSafeInteger(numericSessionId)) {
            return res.status(400).json({
              error: 'invalid_chat_session_id',
              message: 'ID sesi chat tidak dapat digunakan oleh layanan AI.',
            });
          }

          const aiResponse = await aiClient.sendChatToAI({
            sessionId: numericSessionId,
            visitorId: session.visitorId || `backend_session_${sessionId}`,
            message: messageText,
          });
          if (aiResponse.session_id !== numericSessionId) {
            const error = new Error('Sesi AI tidak cocok dengan sesi chat.');
            error.status = 502;
            error.code = 'ai_session_mismatch';
            throw error;
          }

          let message;
          if (!chatRepository.hasSharedDatabase) {
            message = await chatRepository.addChatMessage(sessionId, messageText);
            await chatRepository.addChatMessage(sessionId, aiResponse.reply, 'ASSISTANT');
          } else {
            message = {
              messageId: null,
              chatSessionId: session.chatSessionId,
              senderRole: 'CUSTOMER',
              messageText,
              createdAt: new Date().toISOString(),
            };
          }

          return res.status(201).json({
            success: true,
            data: {
              ...message,
              reply: aiResponse.reply,
              intent: aiResponse.intent,
              confidence: aiResponse.confidence,
              escalated: aiResponse.escalated,
              orderInfo: aiResponse.order_info,
              degraded: aiResponse.degraded,
            },
          });
        }

        const message = await chatRepository.addChatMessage(
          sessionId,
          messageText,
        );
        if (!message) {
          return res.status(404).json({
            error: 'chat_session_not_found',
            message: 'Sesi chat tidak ditemukan atau sudah berakhir.',
          });
        }
        return res.status(201).json({ success: true, data: message });
      } catch (error) {
        return next(error);
      }
    },
  };
}
