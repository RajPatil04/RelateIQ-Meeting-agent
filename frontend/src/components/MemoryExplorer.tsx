import React, { useState, useEffect } from 'react';
import { 
  Search, Calendar, Info, Plus, Sparkles, 
  AlertCircle, BookOpen, Users, Pin, CheckSquare, ChevronRight, User, Hash
} from 'lucide-react';

interface Memory {
  id: string;
  content: string;
  type: string;
  timestamp: string;
  source: string;
  contact: string;
  meeting: string;
}

interface MemoryExplorerProps {
  filterType?: "Meeting Notes" | "Contacts" | "Action Items" | ""; // Sidebar shortcuts
}

export const MemoryExplorer: React.FC<MemoryExplorerProps> = ({ filterType = "" }) => {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [searchQuery, setSearchQuery] = useState('');
  
  // Set default tab based on sidebar shortcut
  const getDefaultTab = React.useCallback(() => {
    if (filterType === "Meeting Notes") return "meetings";
    if (filterType === "Contacts") return "contacts";
    if (filterType === "Action Items") return "action_items";
    return "meetings"; // default for full explorer
  }, [filterType]);
  
  const [activeTab, setActiveTab] = useState<'meetings' | 'contacts' | 'promises' | 'action_items'>(getDefaultTab());
  const [selectedMemory, setSelectedMemory] = useState<Memory | null>(null);

  // Direct Retain Form State
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState('meeting');
  const [newContact, setNewContact] = useState('');
  const [newMeeting, setNewMeeting] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const getTabTypeString = (tab: string) => {
    if (tab === "meetings") return "meeting";
    if (tab === "contacts") return "contact";
    if (tab === "promises") return "promise";
    if (tab === "action_items") return "action_item";
    return "meeting";
  };

  const fetchMemories = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('http://localhost:8000/memories');
      if (!response.ok) {
        throw new Error('Failed to fetch memories');
      }
      const data = await response.json();
      setMemories(data);
      if (data.length > 0 && !selectedMemory) {
        // Find first memory in active tab to show details
        const initialTabType = getTabTypeString(getDefaultTab());
        const firstInTab = data.find((m: Memory) => m.type.toLowerCase() === initialTabType.toLowerCase());
        if (firstInTab) setSelectedMemory(firstInTab);
      }
    } catch (err) {
      console.error('Error fetching memories:', err);
      setError('Could not connect to Hindsight Memory API. Ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  }, [getDefaultTab, selectedMemory]);

  useEffect(() => {
    fetchMemories();
  }, [fetchMemories]);

  useEffect(() => {
    if (filterType) {
      setActiveTab(getDefaultTab());
    }
  }, [filterType, getDefaultTab]);

  const handleDirectRetain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;

    setSubmitting(true);
    try {
      const response = await fetch('http://localhost:8000/test-memory', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content: newContent,
          category: newCategory,
          contact: newContact || undefined,
          meeting: newMeeting || undefined
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to retain memory');
      }

      setNewContent('');
      setNewContact('');
      setNewMeeting('');
      setShowAddForm(false);
      await fetchMemories(); // Refresh list
    } catch (err) {
      console.error('Error retaining memory:', err);
      alert('Failed to retain memory. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Filter memories matching search + active tab type
  const targetType = getTabTypeString(activeTab);
  const filteredMemories = memories.filter((mem) => {
    const matchesSearch = mem.content.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (mem.contact && mem.contact.toLowerCase().includes(searchQuery.toLowerCase())) ||
                          (mem.meeting && mem.meeting.toLowerCase().includes(searchQuery.toLowerCase()));
    
    const matchesTab = mem.type.toLowerCase() === targetType.toLowerCase();
    return matchesSearch && matchesTab;
  });

  const getTabIcon = (tab: string, sizeClass = "w-4 h-4") => {
    switch (tab) {
      case 'meetings': return <BookOpen className={sizeClass} />;
      case 'contacts': return <Users className={sizeClass} />;
      case 'promises': return <Pin className={sizeClass} />;
      case 'action_items': return <CheckSquare className={sizeClass} />;
      default: return <Info className={sizeClass} />;
    }
  };

  return (
    <div className="flex flex-col h-full bg-background relative overflow-hidden">
      {/* Top Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800/60 bg-gray-950/40 backdrop-blur-md z-10">
        <div className="flex items-center space-x-2">
          <Sparkles className="w-5 h-5 text-accent" />
          <h1 className="text-base font-medium text-gray-200">
            {filterType ? `${filterType} Library` : 'Memory Explorer'}
          </h1>
        </div>

        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-accent hover:bg-accent-hover text-white transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Custom Memory</span>
        </button>
      </div>

      {/* Main Panel Layout */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Left Column: Explorer Content */}
        <div className="flex-1 overflow-y-auto px-6 py-6 border-r border-gray-900/60 space-y-5">
          
          {/* Direct Retain Form */}
          {showAddForm && (
            <form onSubmit={handleDirectRetain} className="bg-card border border-gray-800 rounded-xl p-5 space-y-4 animate-slide-up">
              <h2 className="text-xs font-semibold text-gray-200">Retain Custom Meeting Memory</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-[9px] uppercase font-bold text-gray-500 mb-1">Memory Content</label>
                  <input
                    type="text"
                    required
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="e.g. John promised to send the slides by Friday."
                    className="w-full glass-input rounded-lg px-3 py-2 text-xs text-gray-100 placeholder-gray-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] uppercase font-bold text-gray-500 mb-1">Memory Type</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-xs text-gray-300 focus:outline-none"
                  >
                    <option value="meeting">📅 Meeting Note</option>
                    <option value="contact">👤 Contact Info</option>
                    <option value="promise">📌 Promise</option>
                    <option value="action_item">📝 Action Item</option>
                    <option value="decision">💡 Decision</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] uppercase font-bold text-gray-500 mb-1">Linked Contact (Optional)</label>
                  <input
                    type="text"
                    value={newContact}
                    onChange={(e) => setNewContact(e.target.value)}
                    placeholder="e.g. John"
                    className="w-full glass-input rounded-lg px-3 py-2 text-xs text-gray-100 placeholder-gray-500 focus:outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[9px] uppercase font-bold text-gray-500 mb-1">Linked Meeting (Optional)</label>
                  <input
                    type="text"
                    value={newMeeting}
                    onChange={(e) => setNewMeeting(e.target.value)}
                    placeholder="e.g. Project Alignment Meeting"
                    className="w-full glass-input rounded-lg px-3 py-2 text-xs text-gray-100 placeholder-gray-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1 text-xs text-gray-400 hover:text-gray-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 text-xs bg-accent hover:bg-accent-hover text-white rounded-lg font-medium transition"
                >
                  {submitting ? 'Retaining...' : 'Save Memory'}
                </button>
              </div>
            </form>
          )}

          {/* Grouped View Navigation (Only show if not restricted by sidebar shortcuts) */}
          {!filterType && (
            <div className="flex space-x-2 border-b border-gray-900 pb-1">
              {(['meetings', 'contacts', 'promises', 'action_items'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    // Reset selected memory to first item in the new tab if list not empty
                    const tabType = getTabTypeString(tab);
                    const firstInTab = memories.find((m) => m.type.toLowerCase() === tabType.toLowerCase());
                    setSelectedMemory(firstInTab || null);
                  }}
                  className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-semibold border-b-2 transition-all ${
                    activeTab === tab
                      ? 'border-accent text-accent bg-accent/5'
                      : 'border-transparent text-gray-400 hover:text-gray-200 hover:bg-gray-900/35'
                  }`}
                >
                  {getTabIcon(tab)}
                  <span className="capitalize">{tab.replace('_', ' ')}</span>
                </button>
              ))}
            </div>
          )}

          {/* Search bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${targetType} memories...`}
              className="w-full glass-input rounded-xl pl-9.5 pr-4 py-2.5 text-xs text-gray-100 placeholder-gray-500 focus:outline-none"
            />
          </div>

          {/* List content */}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 space-y-3">
              <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin"></div>
              <p className="text-[11px] text-gray-400">Loading Hindsight memories...</p>
            </div>
          ) : error ? (
            <div className="flex items-center space-x-2.5 p-4 rounded-xl border border-red-950/45 bg-red-950/15 text-red-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : filteredMemories.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center space-y-2">
              <Info className="w-7 h-7 text-gray-700" />
              <p className="text-xs font-bold text-gray-400">No {targetType} records found</p>
              <p className="text-[10px] text-gray-500 max-w-xs leading-relaxed">
                Connect your chat sessions or add custom notes to see memories listed here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMemories.map((mem) => (
                <div
                  key={mem.id}
                  onClick={() => setSelectedMemory(mem)}
                  className={`flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all ${
                    selectedMemory?.id === mem.id
                      ? 'bg-purple-950/10 border-purple-800/40 text-purple-200'
                      : 'bg-card border-gray-850 hover:border-gray-800 text-gray-300'
                  }`}
                >
                  <div className="flex-1 pr-4">
                    <p className="text-xs font-semibold line-clamp-2 leading-relaxed">
                      {mem.content}
                    </p>
                    <div className="flex items-center space-x-3 mt-2 text-[10px] text-gray-500">
                      {mem.contact && (
                        <span className="flex items-center space-x-1">
                          <User className="w-3 h-3 text-purple-400" />
                          <span>{mem.contact}</span>
                        </span>
                      )}
                      <span className="flex items-center space-x-1">
                        <Calendar className="w-3 h-3" />
                        <span>
                          {mem.timestamp ? new Date(mem.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'N/A'}
                        </span>
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-gray-500 shrink-0" />
                </div>
              ))}
            </div>
          )}

        </div>

        {/* Right Column: Selected Memory Detail Panel */}
        <div className="w-96 bg-sidebar border-l border-gray-900/60 p-5 overflow-y-auto space-y-5 hidden md:block">
          {selectedMemory ? (
            <div className="space-y-5 animate-fade-in">
              {/* Header */}
              <div className="flex items-center space-x-2">
                {getTabIcon(selectedMemory.type + "s", "w-5 h-5 text-accent")}
                <span className="text-[10px] font-bold px-2 py-0.5 border rounded-full uppercase tracking-wider bg-accent/10 border-accent/20 text-accent">
                  {selectedMemory.type}
                </span>
              </div>

              {/* Content Card */}
              <div className="bg-card border border-gray-850 rounded-xl p-4 space-y-3 shadow-sm">
                <h3 className="text-[10px] uppercase font-bold text-gray-500 m-0">Memory Content</h3>
                <p className="text-xs text-gray-200 font-medium leading-relaxed m-0">
                  {selectedMemory.content}
                </p>
              </div>

              {/* Linked Metadata */}
              <div className="space-y-3 bg-gray-950/20 border border-gray-850 p-4 rounded-xl">
                {selectedMemory.contact && (
                  <div className="flex items-center justify-between text-xs pb-2.5 border-b border-gray-900">
                    <span className="text-gray-500 flex items-center space-x-1.5 font-bold text-[10px] uppercase">
                      <User className="w-3.5 h-3.5" />
                      <span>Linked Contact</span>
                    </span>
                    <span className="text-gray-300 font-semibold">{selectedMemory.contact}</span>
                  </div>
                )}
                
                {selectedMemory.meeting && (
                  <div className="flex items-center justify-between text-xs pb-2.5 border-b border-gray-900">
                    <span className="text-gray-500 flex items-center space-x-1.5 font-bold text-[10px] uppercase">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Linked Meeting</span>
                    </span>
                    <span className="text-gray-300 font-semibold truncate max-w-[150px]">{selectedMemory.meeting}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-xs pb-2.5 border-b border-gray-900">
                  <span className="text-gray-500 flex items-center space-x-1.5 font-bold text-[10px] uppercase">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Captured At</span>
                  </span>
                  <span className="text-gray-300">
                    {selectedMemory.timestamp ? new Date(selectedMemory.timestamp).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Unknown'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 flex items-center space-x-1.5 font-bold text-[10px] uppercase">
                    <Hash className="w-3.5 h-3.5" />
                    <span>ID Reference</span>
                  </span>
                  <span className="font-mono text-[10px] text-gray-500">{selectedMemory.id.slice(0, 8)}...</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-gray-600 px-4 space-y-2">
              <Info className="w-6 h-6 text-gray-700" />
              <p className="text-xs font-semibold text-gray-400 font-medium">Select a memory</p>
              <p className="text-[10px] text-gray-500 leading-relaxed">
                Click any item in the list to inspect its linked meeting contexts, relationships, and capture details.
              </p>
            </div>
          )}
        </div>

      </div>

    </div>
  );
};
