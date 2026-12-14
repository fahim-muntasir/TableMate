import type { Metadata } from 'next';
import { ChatShell } from '../../components/chat/chat-shell';

export const metadata: Metadata = {
  title: 'Chat with the waiter · TableMate',
  description:
    'Ask the TableMate waiter about the menu, recommendations, and your order.',
};

export default function ChatPage() {
  return <ChatShell />;
}
