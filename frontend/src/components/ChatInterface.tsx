import React, { useState, useRef, useEffect } from 'react';
import { Send, Sparkles, MessageSquare } from 'lucide-react';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

interface ChatInterfaceProps {
  chatId: string | null;
  setChatId: (id: string) => void;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  onRefreshHistory: () => void;
  onMessageComplete?: () => void;
}

// Inline Markdown Parser
const Markdown: React.FC<{ content: string }> = ({ content }) => {
  const renderMarkdown = (text: string) => {
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Headings
    html = html.replace(/^### (.*$)/gim, '<h3 class="text-lg font-semibold mt-4 mb-2 text-purple-300">$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2 class="text-xl font-bold mt-5 mb-2 text-purple-200">$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1 class="text-2xl font-extrabold mt-6 mb-3 text-purple-100">$1</h1>');

    // Code Blocks (```lang ... ```)
    html = html.replace(/```([\s\S]*?)```/gm, (_match, codeBlock) => {
      const lines = codeBlock.split('\n');
      let lang = 'code';
      let code = codeBlock;
      if (lines.length > 0 && lines[0].trim().length < 15 && !lines[0].includes(' ') && lines[0].trim() !== '') {
        lang = lines[0].trim();
        code = lines.slice(1).join('\n');
      }
      return `<div class="bg-gray-900 border border-gray-800 rounded-lg p-4 my-3 font-mono text-sm overflow-x-auto text-gray-100">
        <div class="flex justify-between items-center text-xs text-gray-500 mb-2 border-b border-gray-800 pb-2">
          <span>${lang}</span>
        </div>
        <pre><code>${code.trim()}</code></pre>
      </div>`;
    });

    // Inline Code (`code`)
    html = html.replace(/`([^`]+)`/g, '<code class="bg-purple-950/40 text-purple-300 border border-purple-800/40 px-1.5 py-0.5 rounded font-mono text-sm">$1</code>');

    // Bold (**text**)
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // Italic (*text*)
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Unordered Lists
    html = html.replace(/^\s*[-*+]\s+(.+)$/gim, '<li class="ml-4 list-disc">$1</li>');
    html = html.replace(/(<li.*?>[\s\S]*?<\/li>)/g, '<ul class="my-2 space-y-1">$1</ul>');
    html = html.replace(/<\/ul>\s*<ul.*?>/g, ''); // merge adjacent lists

    // Line breaks
    html = html.replace(/\n/g, '<br />');

    return { __html: html };
  };

  return <div className="space-y-1 text-gray-200 text-sm leading-relaxed" dangerouslySetInnerHTML={renderMarkdown(content)} />;
};

export const ChatInterface: React.FC<ChatInterfaceProps> = ({
  chatId,
  setChatId,
  messages,
  setMessages,
  onRefreshHistory,
  onMessageComplete,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState('');
  const [retrievedMemories, setRetrievedMemories] = useState<string>('');
  const [showMemoriesDrawer, setShowMemoriesDrawer] = useState(false);
  
  // Store confirmation strings mapped by assistant message ID
  const [confirmations, setConfirmations] = useState<Record<string, string>>({});

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingMessage]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputValue.trim() || isStreaming) return;

    const userText = inputValue;
    setInputValue('');
    setRetrievedMemories('');
    setShowMemoriesDrawer(false);

    // Append user message immediately
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: userText,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setIsStreaming(true);
    setStreamingMessage('');

    try {
      const response = await fetch('http://localhost:8000/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: userText,
          chat_id: chatId || undefined,
        }),
      });

      if (!response.body) {
        throw new Error('No response stream available');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let done = false;
      let fullAssistantText = '';
      let extractedSummary = '';

      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n\n');
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;

            try {
              const parsed = JSON.parse(jsonStr);
              if (parsed.type === 'meta') {
                if (parsed.is_new_chat) {
                  setChatId(parsed.chat_id);
                }
                if (parsed.memories_context && parsed.memories_context.trim() !== 'No previous relevant memories found.') {
                  setRetrievedMemories(parsed.memories_context);
                  setShowMemoriesDrawer(true);
                }
              } else if (parsed.type === 'chunk') {
                fullAssistantText += parsed.text;
                setStreamingMessage(fullAssistantText);
              } else if (parsed.type === 'memory_extracted') {
                extractedSummary = parsed.summary;
              } else if (parsed.type === 'done') {
                done = true;
              }
            } catch (err) {
              console.error('Failed to parse SSE JSON:', jsonStr, err);
            }
          }
        }
      }

      // Add finalized assistant message to state
      const assistantMessageId = (Date.now() + 1).toString();
      const assistantMessage: Message = {
        id: assistantMessageId,
        role: 'assistant',
        content: fullAssistantText,
        created_at: new Date().toISOString(),
      };
      
      if (extractedSummary) {
        setConfirmations(prev => ({ ...prev, [assistantMessageId]: extractedSummary }));
      }
      
      setMessages((prev) => [...prev, assistantMessage]);
      setStreamingMessage('');
      onRefreshHistory(); // Refresh left sidebar list
      
      if (onMessageComplete) {
        onMessageComplete(); // Refresh right panel context
      }

    } catch (err) {
      console.error('Chat error:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: 'I encountered an error connecting to the server. Please ensure the backend is running.',
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background relative">
      {/* Top Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800/60 bg-gray-950/40 backdrop-blur-md z-10">
        <div className="flex items-center space-x-2">
          <MessageSquare className="w-5 h-5 text-accent animate-pulse" />
          <div>
            <h1 className="text-sm font-semibold text-gray-200 m-0">Meeting Intelligence Mode</h1>
            <p className="text-[10px] text-gray-500 m-0">Powered by RelateIQ Agent</p>
          </div>
        </div>
        
        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-purple-950/45 border border-purple-800/40 text-purple-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>🧠 Memory Active (Hindsight)</span>
          </div>

          {retrievedMemories && (
            <button
              onClick={() => setShowMemoriesDrawer(!showMemoriesDrawer)}
              className="text-xs text-gray-400 hover:text-gray-200 border border-gray-800 hover:border-gray-700 bg-gray-900/40 px-3 py-1.5 rounded-full transition-colors"
            >
              Recall Logs ({retrievedMemories.split('\n').length})
            </button>
          )}
        </div>
      </div>

      {/* Memory Insights Banner (Slide Drawer) */}
      {showMemoriesDrawer && retrievedMemories && (
        <div className="bg-purple-950/20 border-b border-purple-900/30 px-6 py-3.5 text-xs text-purple-200 animate-slide-up">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold uppercase tracking-wider flex items-center space-x-1">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span>Retrieved context from Hindsight Memory</span>
            </span>
            <button 
              onClick={() => setShowMemoriesDrawer(false)}
              className="text-purple-400 hover:text-purple-200"
            >
              Dismiss
            </button>
          </div>
          <div className="space-y-1 font-mono text-[11px] bg-purple-950/40 p-2.5 rounded-lg border border-purple-900/40">
            {retrievedMemories.split('\n').map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </div>
        </div>
      )}

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-8 space-y-6">
        {messages.length === 0 && !streamingMessage && (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-accent to-purple-600 flex items-center justify-center shadow-lg shadow-purple-900/20">
              <Sparkles className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-gray-100 tracking-tight">RELATEIQ</h2>
            <p className="text-gray-400 text-sm leading-relaxed">
              I am your **Meeting Intelligence Agent**. Mention meetings, contacts, promises, action items, or decisions naturally. I will track them in Hindsight Memory and recall them when needed.
            </p>
            <div className="grid grid-cols-2 gap-3 w-full max-w-md pt-4">
              <button 
                onClick={() => setInputValue("Meeting with John. John promised API documentation. Budget approval pending.")}
                className="p-3 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/50 hover:bg-gray-800/50 border border-gray-850 hover:border-gray-800 rounded-xl transition"
              >
                "Meeting with John. He promised API docs..."
              </button>
              <button 
                onClick={() => setInputValue("Prepare me for my meeting with John.")}
                className="p-3 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/50 hover:bg-gray-800/50 border border-gray-850 hover:border-gray-800 rounded-xl transition"
              >
                "Prepare me for my meeting with John."
              </button>
              <button 
                onClick={() => setInputValue("I need to send John the slide deck by Friday.")}
                className="p-3 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/50 hover:bg-gray-800/50 border border-gray-850 hover:border-gray-800 rounded-xl transition"
              >
                "I need to send slides to John..."
              </button>
              <button 
                onClick={() => setInputValue("What is the capital of France?")}
                className="p-3 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/50 hover:bg-gray-800/50 border border-gray-850 hover:border-gray-800 rounded-xl transition"
              >
                Ask a general question (Paris test)
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className="space-y-3">
            {/* Standard Message bubble */}
            <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in`}>
              <div className={`max-w-[75%] rounded-2xl px-5 py-4 border shadow-sm ${
                msg.role === 'user'
                  ? 'bg-purple-950/40 border-purple-800/40 text-gray-100 rounded-tr-none'
                  : 'bg-card border-gray-800/80 text-gray-200 rounded-tl-none'
              }`}>
                <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1">
                  <span className="font-semibold uppercase tracking-wider">
                    {msg.role === 'user' ? 'You' : 'RELATEIQ'}
                  </span>
                  <span>
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <Markdown content={msg.content} />
              </div>
            </div>

            {/* Inline Memory Sync Confirmation Box */}
            {msg.role === 'assistant' && confirmations[msg.id] && (
              <div className="flex justify-start animate-fade-in pl-4">
                <div className="max-w-[70%] bg-green-950/15 border border-green-900/20 rounded-xl p-3.5 text-xs text-green-200 flex flex-col space-y-1.5 shadow-sm">
                  <div className="flex items-center space-x-1.5 font-bold text-[10px] uppercase tracking-wider text-green-400">
                    <Sparkles className="w-3.5 h-3.5 text-green-500 animate-pulse" />
                    <span>Memory Synced (Hindsight)</span>
                  </div>
                  <div className="whitespace-pre-line font-mono text-[10px] leading-relaxed">
                    {confirmations[msg.id]}
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}

        {/* Streaming Message */}
        {streamingMessage && (
          <div className="flex justify-start animate-fade-in">
            <div className="max-w-[75%] rounded-2xl px-5 py-4 border bg-card border-gray-850 text-gray-200 rounded-tl-none shadow-sm">
              <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1">
                <span className="font-semibold uppercase tracking-wider text-purple-400">
                  RELATEIQ (Streaming...)
                </span>
              </div>
              <div className="cursor-blink">
                <Markdown content={streamingMessage} />
              </div>
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Input Form */}
      <div className="px-6 py-4 border-t border-gray-800/60 bg-gray-950/20 backdrop-blur-md">
        <form onSubmit={handleSend} className="flex space-x-3 items-center">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            disabled={isStreaming}
            placeholder={isStreaming ? "RELATEIQ is extracting context..." : "Message RELATEIQ..."}
            className="flex-1 glass-input rounded-xl px-4 py-3.5 text-sm text-gray-100 placeholder-gray-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isStreaming || !inputValue.trim()}
            className="p-3.5 rounded-xl bg-accent hover:bg-accent-hover disabled:bg-gray-800 text-white disabled:text-gray-500 transition-colors shadow-lg shadow-purple-950/45"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
        <div className="text-[10px] text-gray-500 text-center mt-2.5">
          RELATEIQ automatically extracts contacts, promises, action items, and decisions from your chat.
        </div>
      </div>
    </div>
  );
};
