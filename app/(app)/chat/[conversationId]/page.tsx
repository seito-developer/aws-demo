import { ChatView } from "../../../../components/ChatView";

export default async function ConversationChatPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  // `key` remounts the view when the user opens another conversation.
  return <ChatView key={conversationId} conversationId={conversationId} />;
}
