/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Send, 
  Users, 
  MessageSquare, 
  Link as LinkIcon, 
  Plus, 
  Trash2, 
  Upload, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  QrCode,
  Smartphone,
  X,
  Edit2,
  Paperclip,
  FileText,
  Image as ImageIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { io, Socket } from 'socket.io-client';

interface Recipient {
  name: string;
  number: string;
  status: 'pending' | 'sending' | 'sent' | 'failed';
}

interface SavedLink {
  id: string;
  name: string;
  url: string;
}

interface Attachment {
  id: string;
  name: string;
  type: 'image' | 'document';
  url: string;
}

interface MonitorLog {
  timestamp: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [whatsappStatus, setWhatsappStatus] = useState<'connecting' | 'open' | 'close' | 'qr'>('connecting');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [messageTemplate, setMessageTemplate] = useState('');
  const [savedLinks, setSavedLinks] = useState<SavedLink[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isCampaignRunning, setIsCampaignRunning] = useState(false);
  const [campaignFinished, setCampaignFinished] = useState(false);
  const [newRecipient, setNewRecipient] = useState({ name: '', number: '' });
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [monitorLogs, setMonitorLogs] = useState<MonitorLog[]>([]);
  const [showMonitor, setShowMonitor] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const monitorEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const newSocket = io();
    setSocket(newSocket);

    fetch('/api/status')
      .then(res => res.json())
      .then(data => {
        setWhatsappStatus(data.status);
        setQrCode(data.qr);
      });

    newSocket.on('whatsapp:status', (data) => {
      setWhatsappStatus(data.status);
      if (data.status === 'open') setQrCode(null);
      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: data.status === 'open' ? 'success' : 'error',
        message: `WhatsApp connection status: ${data.status}`
      }]);
    });

    newSocket.on('whatsapp:qr', (qr) => {
      setQrCode(qr);
      setWhatsappStatus('qr');
      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: 'info',
        message: 'New QR Code generated'
      }]);
    });

    newSocket.on('campaign:progress', (data) => {
      setRecipients(prev => {
        const next = [...prev];
        if (next[data.index]) {
          next[data.index].status = data.status;
        }
        return next;
      });
    });

    newSocket.on('monitor:log', (log: MonitorLog) => {
      setMonitorLogs(prev => [...prev.slice(-49), log]); // Keep last 50 logs
    });

    newSocket.on('campaign:finished', () => {
      setIsCampaignRunning(false);
      setCampaignFinished(true);
      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: 'success',
        message: 'Campaign processing finished'
      }]);
      setTimeout(() => setCampaignFinished(false), 5000);
    });

    return () => {
      newSocket.close();
    };
  }, []);

  useEffect(() => {
    if (showMonitor) {
      monitorEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [monitorLogs, showMonitor]);

  const handleAddRecipient = () => {
    if (newRecipient.name && newRecipient.number) {
      setRecipients(prev => [...prev, { ...newRecipient, status: 'pending' }]);
      setNewRecipient({ name: '', number: '' });
    }
  };

    const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Basic client-side validation
    if (!file.name.toLowerCase().endsWith('.csv') && !file.name.toLowerCase().endsWith('.txt')) {
      alert('Please upload a .csv or .txt file.');
      if (e.target) e.target.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/upload-csv', {
        method: 'POST',
        body: formData,
        headers: {
          'Accept': 'application/json'
        }
      });
      
      const contentType = res.headers.get("content-type");
      if (!res.ok) {
        let errorMessage = 'Failed to upload CSV';
        if (contentType && contentType.includes("application/json")) {
          const errorData = await res.json();
          errorMessage = errorData.error || errorMessage;
        } else {
          errorMessage = `Server error: ${res.status} ${res.statusText}. The server might be restarting or unavailable.`;
        }
        alert(errorMessage);
        return;
      }

      if (contentType && contentType.includes("application/json")) {
        const data = await res.json();
        if (Array.isArray(data)) {
          if (data.length === 0) {
            alert('No valid contacts found in CSV. \n\nPlease ensure your CSV has:\n1. Columns named "Name" and "Phone"\n2. OR just a list of phone numbers\n3. Valid phone numbers (at least 8 digits)');
          } else {
            setRecipients(prev => [...prev, ...data.map(c => ({ ...c, status: 'pending' }))]);
            setMonitorLogs(prev => [...prev, {
              timestamp: new Date().toISOString(),
              type: 'success',
              message: `Imported ${data.length} contacts from CSV`
            }]);
          }
        }
      } else {
        throw new Error("Expected JSON response from server but received " + (contentType || "nothing"));
      }
    } catch (error: any) {
      console.error('CSV upload failed', error);
      alert(`An error occurred while uploading the CSV: ${error.message || 'Unknown error'}. Please check your internet connection and try again.`);
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const handleAddLink = () => {
    const newLink: SavedLink = {
      id: Math.random().toString(36).substr(2, 9),
      name: 'New Link',
      url: 'https://'
    };
    setSavedLinks([...savedLinks, newLink]);
  };

  const updateLink = (id: string, updates: Partial<SavedLink>) => {
    setSavedLinks(savedLinks.map(l => l.id === id ? { ...l, ...updates } : l));
  };

  const insertLink = (url: string) => {
    setMessageTemplate(prev => prev + ' ' + url);
  };

  const handleLaunchCampaign = async () => {
    if (recipients.length === 0) {
      alert('Please add at least one recipient.');
      return;
    }
    if (!messageTemplate.trim()) {
      alert('Please enter a message template.');
      return;
    }
    if (whatsappStatus !== 'open') {
      alert('WhatsApp is not connected. Please scan the QR code first.');
      return;
    }

    setIsCampaignRunning(true);
    setRecipients(prev => prev.map(r => ({ ...r, status: 'pending' })));

    try {
      const res = await fetch('/api/send-campaign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipients,
          messageTemplate,
          attachments: attachments.map(a => ({ url: a.url, type: a.type, name: a.name }))
        }),
      });

      if (!res.ok) {
        const contentType = res.headers.get("content-type");
        let errorMessage = 'Failed to launch campaign';
        
        if (contentType && contentType.includes("application/json")) {
          const errorData = await res.json();
          errorMessage = errorData.error || errorMessage;
        } else {
          errorMessage = `Server error (${res.status}): ${res.statusText}. This may happen if the connection is unstable.`;
        }
        
        throw new Error(errorMessage);
      }
      
      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: 'info',
        message: 'Campaign started successfully'
      }]);
    } catch (error: any) {
      console.error('Campaign launch failed', error);
      alert(error.message || 'Campaign launch failed. Please check the connection and try again.');
      setIsCampaignRunning(false);
    }
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: 'info',
        message: `Uploading attachment: ${file.name}...`
      }]);

      const res = await fetch('/api/upload-attachment', {
        method: 'POST',
        body: formData
      });

      if (!res.ok) throw new Error('Failed to upload attachment');

      const data = await res.json();
      
      setAttachments(prev => [...prev, {
        id: Math.random().toString(36).substr(2, 9),
        name: data.name,
        type: data.type,
        url: data.url
      }]);

      setMonitorLogs(prev => [...prev, {
        timestamp: new Date().toISOString(),
        type: 'success',
        message: `Attachment uploaded: ${file.name}`
      }]);
    } catch (error: any) {
      console.error('Attachment upload failed', error);
      alert('Failed to upload attachment: ' + error.message);
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const removeRecipient = (index: number) => {
    setRecipients(prev => prev.filter((_, i) => i !== index));
  };

  const removeAttachment = (id: string) => {
    setAttachments(attachments.filter(a => a.id !== id));
  };

  return (
    <div className="min-h-screen bg-[#F0F2F5] text-[#111B21] font-sans">
      {/* Header */}
      <header className="bg-[#00A884] text-white p-4 shadow-md flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="bg-white p-2 rounded-lg">
            <Send className="text-[#00A884] w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold">WhatsApp Bulk Sender Pro</h1>
        </div>
        
        <div className="flex items-center gap-4">
          <button
            onClick={() => setShowMonitor(!showMonitor)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
              showMonitor ? 'bg-white text-[#00A884]' : 'bg-white/20 text-white hover:bg-white/30'
            }`}
          >
            <Loader2 className={`w-4 h-4 ${isCampaignRunning ? 'animate-spin' : ''}`} />
            Live Monitor
          </button>

          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium ${
            whatsappStatus === 'open' ? 'bg-[#005C4B] text-white' : 'bg-white/20 text-white'
          }`}>
            {whatsappStatus === 'open' ? (
              <><CheckCircle2 className="w-4 h-4" /> Connected</>
            ) : whatsappStatus === 'connecting' ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Connecting...</>
            ) : (
              <><AlertCircle className="w-4 h-4" /> Disconnected</>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Configuration */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* WhatsApp Connection Card */}
          {whatsappStatus !== 'open' && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white rounded-xl shadow-sm border border-black/5 p-6"
            >
              <div className="flex items-center gap-3 mb-4">
                <Smartphone className="text-[#00A884]" />
                <h2 className="text-lg font-semibold">Connect WhatsApp</h2>
              </div>
              
              <div className="flex flex-col md:flex-row items-center gap-8">
                {qrCode ? (
                  <div className="bg-white p-4 border-2 border-[#00A884] rounded-xl shadow-inner">
                    <img src={qrCode} alt="WhatsApp QR Code" className="w-48 h-48" />
                  </div>
                ) : (
                  <div className="w-48 h-48 bg-gray-100 rounded-xl flex items-center justify-center border-2 border-dashed border-gray-300">
                    <Loader2 className="w-8 h-8 text-gray-400 animate-spin" />
                  </div>
                )}
                
                <div className="flex-1 space-y-4">
                  <p className="text-gray-600 text-sm leading-relaxed">
                    1. Open WhatsApp on your phone<br />
                    2. Tap Menu or Settings and select Linked Devices<br />
                    3. Tap on Link a Device<br />
                    4. Point your phone to this screen to capture the code
                  </p>
                  <div className="flex items-center gap-2 text-[#00A884] font-medium text-sm">
                    <QrCode className="w-4 h-4" />
                    Waiting for scan...
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* Message Composer */}
          <div className="bg-white rounded-xl shadow-sm border border-black/5 overflow-hidden">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <div className="flex items-center gap-2">
                <MessageSquare className="text-[#00A884] w-5 h-5" />
                <h2 className="font-semibold">Message Template</h2>
              </div>
              <span className={`text-xs font-medium ${messageTemplate.length > 500 ? 'text-red-500' : 'text-gray-400'}`}>
                {messageTemplate.length}/500 characters
              </span>
            </div>
            
            <div className="p-6 space-y-4">
              <textarea
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
                maxLength={500}
                placeholder="Type your message here... Use {name} for personalization."
                className="w-full h-40 p-4 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#00A884] focus:border-transparent outline-none transition-all resize-none"
              />
              
              <div className="flex flex-wrap gap-2">
                <button 
                  onClick={() => setMessageTemplate(prev => prev + ' {name}')}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add {'{name}'}
                </button>
                
                <div className="h-8 w-px bg-gray-200 mx-1" />
                
                {savedLinks.map(link => (
                  <div key={link.id} className="group relative flex items-center">
                    <button
                      onClick={() => insertLink(link.url)}
                      className="px-3 py-1.5 bg-[#E7F7F2] hover:bg-[#D1F0E6] text-[#005C4B] rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5"
                    >
                      <LinkIcon className="w-3.5 h-3.5" /> {link.name}
                    </button>
                  </div>
                ))}
                
                <button 
                  onClick={handleAddLink}
                  className="px-3 py-1.5 border border-dashed border-gray-300 hover:border-[#00A884] hover:text-[#00A884] text-gray-400 rounded-lg text-sm font-medium transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Attachments Section */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <Paperclip className="w-4 h-4" /> Attachments
                  </div>
                  <button 
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs text-[#00A884] hover:underline font-medium"
                  >
                    Add File
                  </button>
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    className="hidden" 
                    onChange={handleAttachment}
                  />
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {attachments.map(file => (
                    <div key={file.id} className="relative group bg-gray-50 border border-gray-200 rounded-lg p-2 flex items-center gap-2">
                      {file.type === 'image' ? <ImageIcon className="w-4 h-4 text-blue-500" /> : <FileText className="w-4 h-4 text-orange-500" />}
                      <span className="text-xs truncate flex-1">{file.name}</span>
                      <button 
                        onClick={() => removeAttachment(file.id)}
                        className="opacity-0 group-hover:opacity-100 absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 shadow-sm transition-opacity"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Links Management */}
          <div className="bg-white rounded-xl shadow-sm border border-black/5 p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <LinkIcon className="text-[#00A884] w-5 h-5" />
                <h2 className="font-semibold">Link Library</h2>
              </div>
            </div>
            
            <div className="space-y-3">
              {savedLinks.map(link => (
                <div key={link.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100 group">
                  <div className="flex-1 grid grid-cols-2 gap-4">
                    <input
                      value={link.name}
                      onChange={(e) => updateLink(link.id, { name: e.target.value })}
                      className="bg-transparent border-none focus:ring-0 text-sm font-medium"
                      placeholder="Link Name"
                    />
                    <input
                      value={link.url}
                      onChange={(e) => updateLink(link.id, { url: e.target.value })}
                      className="bg-transparent border-none focus:ring-0 text-sm text-gray-500"
                      placeholder="URL"
                    />
                  </div>
                  <button 
                    onClick={() => setSavedLinks(savedLinks.filter(l => l.id !== link.id))}
                    className="p-1.5 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {savedLinks.length === 0 && (
                <p className="text-center text-gray-400 text-sm py-4">No saved links yet.</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Recipients & Actions */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Recipients Card */}
          <div className="bg-white rounded-xl shadow-sm border border-black/5 flex flex-col h-[600px]">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <div className="flex items-center gap-2">
                <Users className="text-[#00A884] w-5 h-5" />
                <div className="flex flex-col">
                  <h2 className="font-semibold">Recipients ({recipients.length})</h2>
                  <p className="text-[10px] text-gray-500">CSV: Name, Phone or just Phone</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => csvInputRef.current?.click()}
                  className="p-1.5 text-[#00A884] hover:bg-[#E7F7F2] rounded-lg transition-colors border border-transparent hover:border-[#00A884]/20"
                  title="Upload CSV (Name, Phone)"
                >
                  <Upload className="w-5 h-5" />
                </button>
              </div>
              <input 
                type="file" 
                accept=".csv" 
                ref={csvInputRef} 
                className="hidden" 
                onChange={handleCsvUpload}
              />
            </div>
            
            <div className="p-4 border-b border-gray-100 bg-white">
              <div className="space-y-2">
                <input
                  value={newRecipient.name}
                  onChange={(e) => setNewRecipient({ ...newRecipient, name: e.target.value })}
                  placeholder="Name"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-[#00A884] outline-none"
                />
                <div className="flex gap-2">
                  <input
                    value={newRecipient.number}
                    onChange={(e) => setNewRecipient({ ...newRecipient, number: e.target.value })}
                    placeholder="Phone (e.g. 1234567890)"
                    className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-[#00A884] outline-none"
                  />
                  <button 
                    onClick={handleAddRecipient}
                    className="bg-[#00A884] text-white p-2 rounded-lg hover:bg-[#008F6F] transition-colors"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              <AnimatePresence initial={false}>
                {recipients.map((recipient, index) => (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    className="flex items-center justify-between p-3 rounded-lg hover:bg-gray-50 group border border-transparent hover:border-gray-100"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{recipient.name}</p>
                      <p className="text-xs text-gray-500">{recipient.number}</p>
                    </div>
                    
                    <div className="flex items-center gap-2">
                      {recipient.status === 'sending' && (
                        <Loader2 className="w-4 h-4 text-[#00A884] animate-spin" />
                      )}
                      {recipient.status === 'sent' && (
                        <CheckCircle2 className="w-4 h-4 text-[#00A884]" />
                      )}
                      {recipient.status === 'failed' && (
                        <AlertCircle className="w-4 h-4 text-red-500" />
                      )}
                      {recipient.status === 'pending' && (
                        <div className="w-2 h-2 rounded-full bg-gray-300" />
                      )}
                      
                      <button 
                        onClick={() => removeRecipient(index)}
                        className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-all"
                        title="Remove Recipient"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              {recipients.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-gray-400 p-8 text-center">
                  <Users className="w-12 h-12 mb-2 opacity-20" />
                  <p className="text-sm">No recipients added yet. Add manually or upload a CSV.</p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-gray-100 bg-gray-50/50 space-y-3">
              {recipients.length > 0 && (
                <button
                  disabled={isCampaignRunning}
                  onClick={() => {
                    if (window.confirm('Are you sure you want to clear all recipients?')) {
                      setRecipients([]);
                      setMonitorLogs(prev => [...prev, {
                        timestamp: new Date().toISOString(),
                        type: 'info',
                        message: 'Recipient list cleared'
                      }]);
                    }
                  }}
                  className={`w-full py-2 text-xs font-medium rounded-lg transition-colors border flex items-center justify-center gap-2 ${
                    isCampaignRunning
                      ? 'bg-gray-50 text-gray-400 border-gray-100 cursor-not-allowed'
                      : 'text-red-500 hover:bg-red-50 border-red-100'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All Recipients
                </button>
              )}
              <button
                disabled={isCampaignRunning || recipients.length === 0 || whatsappStatus !== 'open'}
                onClick={handleLaunchCampaign}
                className={`w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-sm ${
                  isCampaignRunning || recipients.length === 0 || whatsappStatus !== 'open'
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                    : 'bg-[#00A884] text-white hover:bg-[#008F6F] active:scale-[0.98]'
                }`}
              >
                {isCampaignRunning ? (
                  <><Loader2 className="w-5 h-5 animate-spin" /> Sending...</>
                ) : (
                  <><Send className="w-5 h-5" /> Launch Campaign</>
                )}
              </button>
              
              {whatsappStatus !== 'open' && (
                <p className="text-[10px] text-center text-red-500 mt-2 font-medium uppercase tracking-wider">
                  Connect WhatsApp to enable campaign
                </p>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Live Monitor Overlay */}
      <AnimatePresence>
        {showMonitor && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 h-full w-full md:w-96 bg-white shadow-2xl z-40 flex flex-col border-l border-gray-200"
          >
            <div className="p-4 border-b border-gray-100 bg-[#F0F2F5] flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Loader2 className={`w-5 h-5 text-[#00A884] ${isCampaignRunning ? 'animate-spin' : ''}`} />
                <h3 className="font-bold text-[#111B21]">Live Monitoring</h3>
              </div>
              <button 
                onClick={() => setShowMonitor(false)}
                className="p-1.5 hover:bg-gray-200 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 font-mono text-[11px]">
              {monitorLogs.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-gray-400 text-center px-8">
                  <Smartphone className="w-8 h-8 mb-2 opacity-20" />
                  <p>No activity logs yet. Start a campaign or connect WhatsApp to see real-time events.</p>
                </div>
              )}
              {monitorLogs.map((log, i) => (
                <div key={i} className="flex gap-2 group">
                  <span className="text-gray-400 shrink-0">
                    [{new Date(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}]
                  </span>
                  <span className={`
                    ${log.type === 'success' ? 'text-green-600' : ''}
                    ${log.type === 'error' ? 'text-red-600' : ''}
                    ${log.type === 'info' ? 'text-blue-600' : ''}
                  `}>
                    {log.message}
                  </span>
                </div>
              ))}
              <div ref={monitorEndRef} />
            </div>

            <div className="p-4 bg-gray-50 border-t border-gray-100">
              <div className="flex items-center justify-between text-[10px] text-gray-500 uppercase tracking-wider font-bold">
                <span>Status: {whatsappStatus}</span>
                <span>Logs: {monitorLogs.length}</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Campaign Finished Notification */}
      <AnimatePresence>
        {campaignFinished && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-[#111B21] text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 z-50"
          >
            <div className="bg-[#00A884] rounded-full p-1">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <span className="font-semibold">Campaign Finished!</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
