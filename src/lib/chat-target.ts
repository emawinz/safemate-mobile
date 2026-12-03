import type { ChatUser } from '@/components/chat-room';

let target: ChatUser | null = null;

export const setChatTarget = (u: ChatUser) => {
  target = u;
};

export const getChatTarget = () => target;

export const clearChatTarget = () => {
  target = null;
};