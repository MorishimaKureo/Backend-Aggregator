import { Router } from 'express';
import { createChatController } from '../controllers/chatController.js';

export function createChatRouter({ chatRepository, aiClient }) {
  const router = Router();
  const controller = createChatController({ chatRepository, aiClient });

  router.post('/chat/sessions', controller.startSession);
  router.post('/chat/sessions/:sessionId/messages', controller.addMessage);
  return router;
}
