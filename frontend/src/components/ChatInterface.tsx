import React, { useState, useRef, useEffect } from 'react';
import { Send, Sparkles, MessageSquare, AlertTriangle } from 'lucide-react';

interface Message {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at?: string;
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
  const [activeConflict, setActiveConflict] = useState<{ details: string; original_memory: string } | null>(null);
  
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
    setActiveConflict(null);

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
                if (parsed.conflict && parsed.conflict.has_conflict) {
                  setActiveConflict({
                    details: parsed.conflict.conflict_details,
                    original_memory: parsed.conflict.original_memory
                  });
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
      <div className="flex items-center justify-between px-6 py-3.5 border-b border-gray-800/40 bg-gradient-to-r from-gray-950/60 to-purple-950/5 backdrop-blur-md z-10">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-accent to-purple-500 flex items-center justify-center shadow-md shadow-purple-900/20">
            <MessageSquare className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-gray-100 m-0 tracking-tight">Nexus Chat</h1>
            <p className="text-[9px] text-gray-500 m-0 font-medium">AI-Powered Meeting Intelligence</p>
          </div>
        </div>
        
        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-1.5 px-3 py-1.5 text-[10px] font-semibold rounded-full bg-emerald-950/25 border border-emerald-800/30 text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>Memory Active</span>
          </div>

          {retrievedMemories && (
            <button
              onClick={() => setShowMemoriesDrawer(!showMemoriesDrawer)}
              className="text-[10px] text-gray-400 hover:text-gray-200 border border-gray-800 hover:border-purple-800/40 bg-gray-900/40 px-3 py-1.5 rounded-full transition-all hover:bg-purple-950/15"
            >
              📡 Recall ({retrievedMemories.split('\n').length})
            </button>
          )}
        </div>
      </div>

      {/* Conflict & Contradiction Alert Banner */}
      {activeConflict && (
        <div className="bg-yellow-950/15 border-b border-yellow-900/30 px-6 py-4 text-xs text-yellow-200 animate-slide-down flex items-start space-x-3 z-10">
          <AlertTriangle className="w-5 h-5 text-yellow-500 flex-shrink-0 mt-0.5 animate-pulse" />
          <div className="flex-1 space-y-1">
            <span className="font-bold uppercase tracking-wider text-[10px] text-yellow-500">
              Conflict & Contradiction Detected
            </span>
            <p className="leading-relaxed text-yellow-100">{activeConflict.details}</p>
            {activeConflict.original_memory && (
              <div className="mt-2 text-[10px] font-mono text-yellow-400/80 bg-yellow-950/30 border border-yellow-900/20 p-2 rounded">
                <span className="font-semibold text-yellow-500">Contradicts Past Memory:</span> {activeConflict.original_memory}
              </div>
            )}
          </div>
          <button 
            onClick={() => setActiveConflict(null)}
            className="text-yellow-500 hover:text-yellow-200 transition-colors text-[11px] font-semibold px-2 py-1 rounded hover:bg-yellow-950/30"
          >
            Dismiss
          </button>
        </div>
      )}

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
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-5">
            <div className="relative">
              <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-accent via-purple-500 to-fuchsia-500 flex items-center justify-center shadow-2xl shadow-purple-900/30">
                <Sparkles className="w-10 h-10 text-white" />
              </div>
              <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-[#0a0b0f] flex items-center justify-center">
                <span className="text-[8px] text-white font-bold">✓</span>
              </div>
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold text-gray-100 tracking-tight nexus-brand">NEXUS</h2>
              <p className="text-gray-400 text-sm leading-relaxed max-w-sm mx-auto">
                Your AI meeting intelligence partner. Mention meetings, contacts, promises, or decisions naturally — I'll remember everything.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 w-full max-w-md pt-2">
              <button 
                onClick={() => setInputValue("Meeting with John. John promised API documentation. Budget approval pending.")}
                className="group p-3.5 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/30 hover:bg-purple-950/20 border border-gray-800/60 hover:border-purple-800/40 rounded-xl transition-all hover:shadow-lg hover:shadow-purple-950/10"
              >
                <span className="text-purple-400 text-[9px] font-bold uppercase tracking-wider block mb-1">Log Meeting</span>
                "Meeting with John. He promised API docs..."
              </button>
              <button 
                onClick={() => setInputValue("Prepare me for my meeting with John.")}
                className="group p-3.5 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/30 hover:bg-purple-950/20 border border-gray-800/60 hover:border-purple-800/40 rounded-xl transition-all hover:shadow-lg hover:shadow-purple-950/10"
              >
                <span className="text-purple-400 text-[9px] font-bold uppercase tracking-wider block mb-1">Prep Brief</span>
                "Prepare me for my meeting with John."
              </button>
              <button 
                onClick={() => setInputValue("I need to send John the slide deck by Friday.")}
                className="group p-3.5 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/30 hover:bg-purple-950/20 border border-gray-800/60 hover:border-purple-800/40 rounded-xl transition-all hover:shadow-lg hover:shadow-purple-950/10"
              >
                <span className="text-purple-400 text-[9px] font-bold uppercase tracking-wider block mb-1">Track Action</span>
                "I need to send slides to John..."
              </button>
              <button 
                onClick={() => setInputValue("What is the capital of France?")}
                className="group p-3.5 text-left text-xs text-gray-400 hover:text-gray-200 bg-gray-900/30 hover:bg-purple-950/20 border border-gray-800/60 hover:border-purple-800/40 rounded-xl transition-all hover:shadow-lg hover:shadow-purple-950/10"
              >
                <span className="text-purple-400 text-[9px] font-bold uppercase tracking-wider block mb-1">Ask Anything</span>
                Ask a general knowledge question
              </button>
            </div>
          </div>
        )}

        {messages.map((msg, index) => (
          <div key={msg.id || index} className="space-y-3">
            {/* Standard Message bubble */}
            <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in`}>
              <div className={`max-w-[75%] rounded-2xl px-5 py-4 border shadow-sm ${
                msg.role === 'user'
                  ? 'bg-purple-950/40 border-purple-800/40 text-gray-100 rounded-tr-none'
                  : 'bg-card border-gray-800/80 text-gray-200 rounded-tl-none'
              }`}>
                <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1.5">
                  <span className="font-bold uppercase tracking-wider">
                    {msg.role === 'user' ? 'You' : '✦ NEXUS'}
                  </span>
                  <span>
                    {msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>
                <Markdown content={msg.content} />
              </div>
            </div>

            {/* Inline Memory Sync Confirmation Box */}
            {msg.role === 'assistant' && msg.id && confirmations[msg.id] && (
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
              <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1.5">
                <span className="font-bold uppercase tracking-wider text-purple-400">
                  ✦ NEXUS (Streaming...)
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
      <div className="px-6 py-4 border-t border-gray-800/40 bg-gradient-to-r from-gray-950/40 to-gray-950/20 backdrop-blur-md">
        <form onSubmit={handleSend} className="flex space-x-3 items-center">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            disabled={isStreaming}
            placeholder={isStreaming ? "Nexus is thinking..." : "Message Nexus..."}
            className="flex-1 glass-input rounded-xl px-4 py-3.5 text-sm text-gray-100 placeholder-gray-500 focus:outline-none font-medium"
          />
          <button
            type="submit"
            disabled={isStreaming || !inputValue.trim()}
            className="p-3.5 rounded-xl bg-gradient-to-r from-accent to-purple-600 hover:from-accent-hover hover:to-purple-700 disabled:from-gray-800 disabled:to-gray-800 text-white disabled:text-gray-500 transition-all shadow-lg shadow-purple-950/35 hover:shadow-purple-900/40"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
        <div className="text-[9px] text-gray-600 text-center mt-2 font-medium tracking-wide">
          Nexus extracts meetings, contacts, promises & action items automatically.
        </div>
      </div>
    </div>
  );
};
