export function createChatController(chatRepository) {
  return {
    async startSession(req, res, next) {
      try {
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
        if (!name || name.length > 150 || !phone || phone.length > 30) {
          return res.status(400).json({
            error: 'invalid_customer',
            message: 'Nama (maksimal 150 karakter) dan nomor telepon (maksimal 30 karakter) wajib diisi.',
          });
        }

        const session = await chatRepository.startChatSession({ name, phone });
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
        if (!messageText || messageText.length > 10000) {
          return res.status(400).json({
            error: 'invalid_message',
            message: 'Isi pesan wajib diisi dan maksimal 10000 karakter.',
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
