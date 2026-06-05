import React, { useState, useEffect } from 'react';
import { ChatInterface } from './components/ChatInterface';
import { MemoryExplorer } from './components/MemoryExplorer';
import { 
  Plus, MessageSquare, BookOpen, Brain, 
  Trash2, Sparkles, Menu, X, Users, CheckSquare, Calendar, User, Info, Download, Upload
} from 'lucide-react';

interface Message {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at?: string;
}

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  messages: Message[];
}

interface MeetingContextType {
  contact: string | null;
  last_meeting: string | null;
  promises: string[];
  action_items: string[];
}

export default function App() {
  const [activeView, setActiveView] = useState<'chat' | 'memory_explorer' | 'meeting_notes' | 'contacts' | 'action_items'>('chat');
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [exportingPDF, setExportingPDF] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadSummary, setUploadSummary] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [meetingContext, setMeetingContext] = useState<MeetingContextType>({
    contact: null,
    last_meeting: null,
    promises: [],
    action_items: []
  });

  const fetchHistory = async () => {
    try {
      const response = await fetch('http://localhost:8000/chat-history');
      if (response.ok) {
        const data = await response.json();
        setChatSessions(data);
        
        // If there is an active chat session, load its messages
        if (chatId) {
          const active = data.find((c: ChatSession) => c.id === chatId);
          if (active) {
            setMessages(active.messages);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load chat history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const fetchMeetingContext = async (id: string | null) => {
    if (!id) {
      setMeetingContext({
        contact: null,
        last_meeting: null,
        promises: [],
        action_items: []
      });
      return;
    }

    try {
      const response = await fetch(`http://localhost:8000/chats/${id}/meeting-context`);
      if (response.ok) {
        const data = await response.json();
        setMeetingContext(data);
      }
    } catch (err) {
      console.error('Failed to load active meeting context:', err);
    }
  };

  useEffect(() => {
    fetchHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchMeetingContext(chatId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  const handleNewChat = () => {
    setChatId(null);
    setMessages([]);
    setActiveView('chat');
  };

  const handleSelectChat = (session: ChatSession) => {
    setChatId(session.id);
    setMessages(session.messages);
    setActiveView('chat');
  };

  const handleDeleteChat = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation(); // prevent selecting chat
    if (!confirm('Are you sure you want to delete this chat session?')) return;
    
    try {
      const response = await fetch(`http://localhost:8000/chats/${id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        if (chatId === id) {
          handleNewChat();
        }
        fetchHistory();
      }
    } catch (err) {
      console.error('Error deleting chat:', err);
    }
  };

  const handleExportPDF = async () => {
    if (!chatId || !meetingContext.contact) return;
    setExportingPDF(true);
    try {
      const response = await fetch(`http://localhost:8000/chats/${chatId}/export-brief`);
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Meeting_Brief_${meetingContext.contact}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        const errData = await response.json();
        alert(`Failed to export PDF: ${errData.detail || 'Unknown error'}`);
      }
    } catch (err) {
      console.error('Failed to export brief PDF:', err);
      alert('Failed to connect to backend server. Make sure it is running.');
    } finally {
      setExportingPDF(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    
    setUploading(true);
    setUploadSummary(null);
    
    const formData = new FormData();
    formData.append("file", file);
    if (meetingContext.contact) {
      formData.append("contact_name", meetingContext.contact);
    }
    
    try {
      const response = await fetch("http://localhost:8000/upload-document", {
        method: "POST",
        body: formData,
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data && data.length > 0) {
          const lines = data.map((item: { type: string; content: string }) => `✔ [${item.type.toUpperCase()}] ${item.content}`);
          setUploadSummary(lines.join("\n"));
        } else {
          setUploadSummary("✔ Document parsed. No new tasks were extracted.");
        }
        
        // Refresh context
        await fetchMeetingContext(chatId);
        await fetchHistory();
      } else {
        const errData = await response.json();
        alert(`Upload failed: ${errData.detail || 'Unknown error'}`);
      }
    } catch (err) {
      console.error("Error uploading file:", err);
      alert("Error connecting to server to upload file.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="flex h-screen w-screen bg-[#0b0c10] text-gray-100 overflow-hidden font-sans">
      
      {/* Mobile Sidebar Toggle */}
      <button 
        onClick={() => setSidebarOpen(!sidebarOpen)}
        className="md:hidden fixed bottom-4 right-4 z-50 p-3 bg-accent hover:bg-accent-hover text-white rounded-full shadow-lg"
      >
        {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* LEFT SIDEBAR */}
      <div 
        className={`${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } fixed md:static inset-y-0 left-0 w-72 bg-sidebar border-r border-gray-900 flex flex-col z-30 transition-transform duration-300 ease-in-out`}
      >
        {/* Title / Logo */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800/40 bg-gradient-to-r from-gray-950/80 to-purple-950/10">
          <div className="flex items-center space-x-2.5">
            <div className="bg-gradient-to-tr from-accent to-purple-500 p-2 rounded-xl shadow-lg shadow-purple-900/30 pulse-ring">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <span className="text-base font-extrabold tracking-wide nexus-brand">NEXUS</span>
              <p className="text-[9px] text-gray-500 font-medium tracking-wider uppercase m-0">Meeting Intelligence</p>
            </div>
          </div>
          <span className="text-[8px] font-mono text-gray-600 bg-gray-900/50 px-1.5 py-0.5 rounded">v1.0</span>
        </div>

        {/* Action Button: New Chat */}
        <div className="px-4 pt-4 pb-2">
          <button
            onClick={handleNewChat}
            className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-accent to-purple-600 hover:from-accent-hover hover:to-purple-700 text-white font-semibold text-sm transition-all shadow-lg shadow-purple-950/40 hover:shadow-purple-900/50 hover:scale-[1.02] active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>

        {/* Navigation Categories */}
        <div className="px-3 py-2 space-y-1">
          <button
            onClick={() => {
              setActiveView('meeting_notes');
              setChatId(null);
            }}
            className={`w-full flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-colors ${
              activeView === 'meeting_notes'
                ? 'bg-purple-950/30 text-purple-300 border border-purple-900/40'
                : 'text-gray-400 hover:bg-gray-900/50 hover:text-gray-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Meeting Notes</span>
          </button>

          <button
            onClick={() => {
              setActiveView('contacts');
              setChatId(null);
            }}
            className={`w-full flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-colors ${
              activeView === 'contacts'
                ? 'bg-purple-950/30 text-purple-300 border border-purple-900/40'
                : 'text-gray-400 hover:bg-gray-900/50 hover:text-gray-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Contacts</span>
          </button>

          <button
            onClick={() => {
              setActiveView('action_items');
              setChatId(null);
            }}
            className={`w-full flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-colors ${
              activeView === 'action_items'
                ? 'bg-purple-950/30 text-purple-300 border border-purple-900/40'
                : 'text-gray-400 hover:bg-gray-900/50 hover:text-gray-200'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            <span>Action Items</span>
          </button>

          <button
            onClick={() => {
              setActiveView('memory_explorer');
              setChatId(null);
            }}
            className={`w-full flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-colors ${
              activeView === 'memory_explorer'
                ? 'bg-purple-950/30 text-purple-300 border border-purple-900/40'
                : 'text-gray-400 hover:bg-gray-900/50 hover:text-gray-200'
            }`}
          >
            <Brain className="w-4 h-4" />
            <span>Memory Explorer</span>
          </button>
        </div>

        {/* Chats History Section */}
        <div className="flex-1 flex flex-col overflow-hidden mt-4">
          <div className="px-6 py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500 flex items-center space-x-1">
            <MessageSquare className="w-3 h-3" />
            <span>Conversations</span>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
            {loadingHistory ? (
              <div className="px-4 py-3 text-xs text-gray-500 italic">Loading conversations...</div>
            ) : chatSessions.length === 0 ? (
              <div className="px-4 py-3 text-xs text-gray-500 italic">No recent chats</div>
            ) : (
              chatSessions.map((session) => (
                <div
                  key={session.id}
                  onClick={() => handleSelectChat(session)}
                  className={`group w-full flex items-center justify-between px-4 py-3 rounded-xl cursor-pointer text-xs transition ${
                    chatId === session.id
                      ? 'bg-gray-900 border border-gray-800 text-gray-100 font-semibold'
                      : 'text-gray-400 hover:bg-gray-900/40 hover:text-gray-200'
                  }`}
                >
                  <span className="truncate max-w-[80%] pr-2">
                    {session.title || 'Conversation'}
                  </span>
                  <button
                    onClick={(e) => handleDeleteChat(e, session.id)}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-gray-800 rounded text-gray-500 hover:text-red-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* CENTER PANEL */}
      <div className="flex-1 h-full overflow-hidden flex flex-col bg-background">
        {activeView === 'chat' && (
          <div className="flex-1 h-full overflow-hidden flex flex-col relative">
            <ChatInterface
              chatId={chatId}
              setChatId={setChatId}
              messages={messages}
              setMessages={setMessages}
              onRefreshHistory={fetchHistory}
              onMessageComplete={() => fetchMeetingContext(chatId)}
            />
            {/* Quick Context Toggle on Mobile Header */}
            <button
              onClick={() => setRightSidebarOpen(!rightSidebarOpen)}
              className="lg:hidden absolute top-4 right-4 z-20 px-3 py-1.5 text-xs font-semibold rounded-full bg-purple-950/45 border border-purple-800/40 text-purple-300"
            >
              {rightSidebarOpen ? 'Close Brief' : 'View Brief'}
            </button>
          </div>
        )}
        {activeView === 'memory_explorer' && (
          <MemoryExplorer />
        )}
        {activeView === 'meeting_notes' && (
          <MemoryExplorer filterType="Meeting Notes" />
        )}
        {activeView === 'contacts' && (
          <MemoryExplorer filterType="Contacts" />
        )}
        {activeView === 'action_items' && (
          <MemoryExplorer filterType="Action Items" />
        )}
      </div>

      {/* RIGHT PANEL - Current Meeting Context */}
      <div 
        className={`${
          rightSidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        } fixed lg:static right-0 top-0 bottom-0 z-40 w-80 bg-sidebar border-l border-gray-900 flex flex-col h-full overflow-hidden transition-transform duration-300 ease-in-out`}
      >
        {/* Mobile Sidebar Close Button */}
        <div className="lg:hidden flex justify-end p-2 border-b border-gray-900 bg-gray-950/20">
          <button 
            onClick={() => setRightSidebarOpen(false)}
            className="p-1 text-gray-400 hover:text-gray-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Header */}
        <div className="px-6 py-5 border-b border-gray-900/60 bg-gray-950/20 flex items-center space-x-2">
          <Calendar className="w-4 h-4 text-accent" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 m-0">Current Meeting Context</h2>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {meetingContext.contact ? (
            <div className="space-y-6 animate-fade-in">
              {/* Export PDF Brief Button */}
              <button
                onClick={handleExportPDF}
                disabled={exportingPDF}
                className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-purple-950/45 hover:bg-purple-900/35 disabled:bg-gray-900 border border-purple-800/40 disabled:border-gray-800 text-purple-300 disabled:text-gray-600 text-xs font-bold transition shadow-sm hover:scale-[1.01] active:scale-[0.99]"
              >
                <Download className={`w-4 h-4 ${exportingPDF ? 'animate-bounce' : ''}`} />
                <span>{exportingPDF ? 'Exporting PDF...' : 'Export Pre-Meeting PDF'}</span>
              </button>

              {/* Sync Meeting Files (Upload) */}
              <div className="space-y-2 bg-card border border-gray-850 p-4 rounded-xl shadow-sm">
                <h4 className="text-[10px] uppercase font-bold tracking-wider text-gray-500 flex items-center space-x-1">
                  <Upload className="w-3.5 h-3.5 text-accent" />
                  <span>Sync Meeting Files</span>
                </h4>
                <p className="text-[10px] text-gray-500 leading-relaxed m-0">
                  Upload meeting notes, slides, or transcripts to automatically extract action items, decisions, and promises.
                </p>
                
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".txt,.md,.pdf"
                  className="hidden"
                  disabled={uploading}
                />
                
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="w-full mt-2 py-2 px-3 text-xs font-semibold rounded-lg bg-gray-900 hover:bg-gray-850 border border-gray-800 hover:border-gray-700 text-gray-300 transition flex items-center justify-center space-x-2 disabled:opacity-50 hover:scale-[1.01] active:scale-[0.99]"
                >
                  {uploading ? (
                    <span className="flex items-center space-x-1.5">
                      <span className="w-3.5 h-3.5 border-2 border-accent border-t-transparent rounded-full animate-spin"></span>
                      <span>Extracting...</span>
                    </span>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload file (.pdf, .txt)</span>
                    </>
                  )}
                </button>

                {uploadSummary && (
                  <div className="mt-3 p-3 rounded-lg bg-green-950/15 border border-green-900/20 text-green-300 text-[10px] font-mono whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto relative animate-fade-in">
                    <div className="flex justify-between items-center mb-1 font-bold text-[9px] uppercase tracking-wider text-green-400">
                      <span>Extraction Summary</span>
                      <button onClick={() => setUploadSummary(null)} className="text-green-500 hover:text-green-300 font-normal normal-case">Dismiss</button>
                    </div>
                    {uploadSummary}
                  </div>
                )}
              </div>

              {/* Contact Card */}
              <div className="bg-card border border-gray-850 rounded-xl p-4 flex items-center space-x-3 shadow-sm">
                <div className="w-10 h-10 rounded-full bg-accent/15 flex items-center justify-center border border-accent/25">
                  <User className="w-5 h-5 text-accent" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-200">{meetingContext.contact}</h3>
                  <p className="text-[10px] text-gray-500 uppercase font-bold">Active Contact</p>
                </div>
              </div>

              {/* Last Meeting */}
              <div className="space-y-2">
                <h4 className="text-[10px] uppercase font-bold tracking-wider text-gray-500">Last Meeting Summary</h4>
                <div className="bg-card border border-gray-850 rounded-xl p-4 text-xs text-gray-300 leading-relaxed shadow-sm">
                  {meetingContext.last_meeting}
                </div>
              </div>

              {/* Pending Promises */}
              <div className="space-y-2">
                <h4 className="text-[10px] uppercase font-bold tracking-wider text-gray-500">Pending Promises</h4>
                {meetingContext.promises.length === 0 ? (
                  <p className="text-xs text-gray-500 italic px-1">No pending promises</p>
                ) : (
                  <div className="space-y-2">
                    {meetingContext.promises.map((promise, index) => (
                      <div key={index} className="bg-purple-950/15 border border-purple-900/20 rounded-xl p-3.5 text-xs text-purple-200 leading-relaxed shadow-sm">
                        {promise}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Items */}
              <div className="space-y-2">
                <h4 className="text-[10px] uppercase font-bold tracking-wider text-gray-500">Open Action Items</h4>
                {meetingContext.action_items.length === 0 ? (
                  <p className="text-xs text-gray-500 italic px-1">No open action items</p>
                ) : (
                  <div className="space-y-2">
                    {meetingContext.action_items.map((action, index) => (
                      <div key={index} className="bg-red-950/15 border border-red-900/20 rounded-xl p-3.5 text-xs text-red-200 leading-relaxed shadow-sm">
                        {action}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-gray-500 px-4 space-y-3">
              <Info className="w-6 h-6 text-gray-700" />
              <p className="text-xs font-medium text-gray-400">No active meeting context</p>
              <p className="text-[11px] text-gray-600 leading-relaxed">
                As you chat about meetings and contacts, their summary, promises, and action items will load here dynamically.
              </p>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
