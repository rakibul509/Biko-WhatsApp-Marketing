/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  QrCode, 
  Send, 
  Users, 
  MessageSquare, 
  Paperclip, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  LogOut, 
  Smartphone,
  Plus,
  Trash2,
  AlertCircle,
  Clock,
  ExternalLink,
  FileUp,
  FileText
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { motion, AnimatePresence } from 'motion/react';
import { useDropzone } from 'react-dropzone';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Papa from 'papaparse';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Contact {
  id: string;
  name: string;
  number: string;
  status: 'pending' | 'sending' | 'sent' | 'failed';
}

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [qr, setQr] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [message, setMessage] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [campaignFinished, setCampaignFinished] = useState(false);
  const [newContact, setNewContact] = useState({ name: '', number: '' });
  const [showQrModal, setShowQrModal] = useState(false);
  const [links, setLinks] = useState<{ id: string; name: string; url: string }[]>([]);
  const [newLink, setNewLink] = useState({ name: '', url: '' });
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);

  const messageEndRef = useRef<HTMLDivElement>(null);

  const addLink = () => {
    if (!newLink.url) return;
    setLinks(prev => [
      ...prev,
      {
        id: Math.random().toString(36).substr(2, 9),
        name: newLink.name || 'My Link',
        url: newLink.url
      }
    ]);
    setNewLink({ name: '', url: '' });
  };

  const updateLinkName = (id: string, newName: string) => {
    setLinks(prev => prev.map(l => l.id === id ? { ...l, name: newName } : l));
  };

  const removeLink = (id: string) => {
    setLinks(prev => prev.filter(l => l.id !== id));
  };

  const insertLink = (url: string) => {
    setMessage(prev => prev + (prev ? '\n' : '') + url);
  };

  useEffect(() => {
    const newSocket = io();
    setSocket(newSocket);

    newSocket.on('status', (newStatus) => {
      setStatus(newStatus);
      if (newStatus === 'connected') {
        setShowQrModal(false);
        setQr(null);
      }
    });

    newSocket.on('qr', (qrData) => {
      setQr(qrData);
      setShowQrModal(true);
    });

    newSocket.on('message-status', ({ id, status: msgStatus }) => {
      setContacts(prev => prev.map(c => c.id === id ? { ...c, status: msgStatus } : c));
    });

    newSocket.on('campaign-finished', () => {
      setIsSending(false);
      setCampaignFinished(true);
      setTimeout(() => setCampaignFinished(false), 5000);
    });

    // Initial status check
    fetch('/api/status')
      .then(res => res.json())
      .then(data => {
        setStatus(data.status);
        if (data.qr) {
          setQr(data.qr);
          setShowQrModal(true);
        }
      });

    return () => {
      newSocket.close();
    };
  }, []);

  const handleConnect = async () => {
    try {
      await fetch('/api/connect', { method: 'POST' });
    } catch (error) {
      console.error('Failed to connect:', error);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
      setStatus('disconnected');
      setQr(null);
    } catch (error) {
      console.error('Failed to logout:', error);
    }
  };

  const addContact = () => {
    if (!newContact.number) return;
    setContacts(prev => [
      ...prev,
      {
        id: Math.random().toString(36).substr(2, 9),
        name: newContact.name || 'Customer',
        number: newContact.number,
        status: 'pending'
      }
    ]);
    setNewContact({ name: '', number: '' });
  };

  const removeContact = (id: string) => {
    setContacts(prev => prev.filter(c => c.id !== id));
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const newContacts: Contact[] = results.data.map((row: any) => ({
          id: Math.random().toString(36).substr(2, 9),
          name: row.name || row.Name || 'Customer',
          number: String(row.number || row.Number || row.phone || row.Phone || '').replace(/\D/g, ''),
          status: 'pending'
        })).filter(c => c.number.length >= 8);

        setContacts(prev => [...prev, ...newContacts]);
        // Reset input
        e.target.value = '';
      }
    });
  };

  const onDrop = useCallback((acceptedFiles: File[]) => {
    setAttachment(acceptedFiles[0]);
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    maxFiles: 1,
    accept: {
      'image/*': [],
      'video/*': [],
      'application/pdf': [],
      'application/msword': [],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': []
    }
  } as any);

  const startCampaign = async () => {
    if (contacts.length === 0 || !message || status !== 'connected') return;

    setIsSending(true);
    const formData = new FormData();
    formData.append('contacts', JSON.stringify(contacts));
    formData.append('message', message);
    if (attachment) {
      formData.append('attachment', attachment);
    }

    try {
      const res = await fetch('/api/send-bulk', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) throw new Error('Failed to start campaign');
    } catch (error) {
      console.error('Campaign error:', error);
      setIsSending(false);
    }
  };

  const charCount = message.length;
  const isOverLimit = charCount > 160;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="h-16 border-bottom bg-white flex items-center justify-between px-6 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-white">
            <Send size={18} />
          </div>
          <h1 className="font-bold text-lg tracking-tight">BulkSender<span className="text-emerald-500">Pro</span></h1>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className={cn(
              "w-2 h-2 rounded-full",
              status === 'connected' ? "bg-emerald-500 animate-pulse" : 
              status === 'connecting' ? "bg-amber-500 animate-pulse" : "bg-slate-300"
            )} />
            <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {status}
            </span>
          </div>

          {status === 'connected' ? (
            <button 
              onClick={handleLogout}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <LogOut size={14} />
              Disconnect
            </button>
          ) : (
            <button 
              onClick={handleConnect}
              disabled={status === 'connecting'}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-white hover:bg-emerald-600 transition-colors disabled:opacity-50"
            >
              {status === 'connecting' ? <Loader2 size={14} className="animate-spin" /> : <Smartphone size={14} />}
              Connect WhatsApp
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-w-7xl mx-auto w-full">
        {/* Left Column: Configuration */}
        <div className="lg:col-span-5 space-y-6">
          {/* Message Composer */}
          <section className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-900 font-semibold">
                <MessageSquare size={18} className="text-emerald-500" />
                <h2>Message Template</h2>
              </div>
              <span className={cn(
                "text-[10px] font-mono px-2 py-0.5 rounded border",
                isOverLimit ? "text-red-500 border-red-200 bg-red-50" : "text-slate-400 border-slate-100 bg-slate-50"
              )}>
                {charCount}/160
              </span>
            </div>

            <div className="space-y-2">
              <textarea 
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Hello {name}, your order is ready!"
                className="w-full h-32 p-4 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all resize-none text-sm leading-relaxed"
              />
              <p className="text-[10px] text-slate-400 italic">
                Use <code className="text-emerald-600 font-bold">{"{name}"}</code> to personalize your message.
              </p>
            </div>

            <div {...getRootProps()} className={cn(
              "border-2 border-dashed rounded-xl p-4 transition-all cursor-pointer flex flex-col items-center justify-center gap-2",
              isDragActive ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:border-slate-300 bg-slate-50/50",
              attachment && "border-emerald-500 bg-emerald-50"
            )}>
              <input {...getInputProps()} />
              {attachment ? (
                <div className="flex items-center gap-2 w-full">
                  <div className="w-10 h-10 bg-white rounded-lg flex items-center justify-center shadow-sm">
                    <Paperclip size={18} className="text-emerald-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{attachment.name}</p>
                    <p className="text-[10px] text-slate-400">{(attachment.size / 1024).toFixed(1)} KB</p>
                  </div>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setAttachment(null); }}
                    className="p-1.5 hover:bg-white rounded-md text-slate-400 hover:text-red-500 transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <Paperclip size={20} className="text-slate-400" />
                  <p className="text-xs text-slate-500 font-medium">Click or drag to attach file</p>
                  <p className="text-[10px] text-slate-400">Images, PDFs, Docs supported</p>
                </>
              )}
            </div>

            {/* Quick Links / Buttons Section */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <ExternalLink size={14} className="text-emerald-500" />
                  <h3>Quick Links / Buttons</h3>
                </div>
              </div>

              <div className="flex gap-2">
                <div className="flex-1 space-y-2">
                  <input 
                    type="text"
                    placeholder="Button Name (e.g. Visit Website)"
                    value={newLink.name}
                    onChange={(e) => setNewLink(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[10px] focus:ring-2 focus:ring-emerald-500/20 outline-none"
                  />
                  <input 
                    type="text"
                    placeholder="URL (https://...)"
                    value={newLink.url}
                    onChange={(e) => setNewLink(prev => ({ ...prev, url: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[10px] focus:ring-2 focus:ring-emerald-500/20 outline-none"
                  />
                </div>
                <button 
                  onClick={addLink}
                  className="bg-emerald-500 text-white px-3 rounded-lg hover:bg-emerald-600 transition-colors self-end h-10"
                >
                  <Plus size={18} />
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <AnimatePresence>
                  {links.map((link) => (
                    <motion.div 
                      key={link.id}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      className="group relative flex items-center gap-1 bg-white border border-slate-200 rounded-lg pl-3 pr-1 py-1 shadow-sm hover:border-emerald-200 transition-all"
                    >
                      {editingLinkId === link.id ? (
                        <input 
                          autoFocus
                          type="text"
                          value={link.name}
                          onChange={(e) => updateLinkName(link.id, e.target.value)}
                          onBlur={() => setEditingLinkId(null)}
                          onKeyDown={(e) => e.key === 'Enter' && setEditingLinkId(null)}
                          className="text-[10px] font-bold text-slate-700 outline-none bg-transparent w-24"
                        />
                      ) : (
                        <span 
                          className="text-[10px] font-bold text-slate-700 cursor-pointer hover:text-emerald-600"
                          onClick={() => setEditingLinkId(link.id)}
                        >
                          {link.name}
                        </span>
                      )}
                      
                      <button 
                        onClick={() => insertLink(link.url)}
                        className="p-1 text-emerald-500 hover:bg-emerald-50 rounded transition-colors"
                        title="Insert into message"
                      >
                        <Plus size={12} />
                      </button>
                      
                      <button 
                        onClick={() => removeLink(link.id)}
                        className="p-1 text-slate-300 hover:text-red-500 rounded transition-colors"
                      >
                        <Trash2 size={12} />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* Contact Manager */}
          <section className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-900 font-semibold">
                <Users size={18} className="text-emerald-500" />
                <h2>Recipients</h2>
              </div>
              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer">
                <FileUp size={12} />
                Upload CSV
                <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
              </label>
            </div>

            <div className="flex gap-2">
              <div className="flex-1 space-y-2">
                <input 
                  type="text"
                  placeholder="Name"
                  value={newContact.name}
                  onChange={(e) => setNewContact(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:ring-2 focus:ring-emerald-500/20 outline-none"
                />
                <input 
                  type="text"
                  placeholder="Phone (e.g. 1234567890)"
                  value={newContact.number}
                  onChange={(e) => setNewContact(prev => ({ ...prev, number: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:ring-2 focus:ring-emerald-500/20 outline-none"
                />
              </div>
              <button 
                onClick={addContact}
                className="bg-slate-900 text-white p-3 rounded-lg hover:bg-slate-800 transition-colors self-end"
              >
                <Plus size={20} />
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
              <AnimatePresence initial={false}>
                {contacts.map((contact) => (
                  <motion.div 
                    key={contact.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100 group"
                  >
                    <div>
                      <p className="text-xs font-bold">{contact.name}</p>
                      <p className="text-[10px] text-slate-500 font-mono">{contact.number}</p>
                    </div>
                    <button 
                      onClick={() => removeContact(contact.id)}
                      className="opacity-0 group-hover:opacity-100 p-1.5 text-slate-400 hover:text-red-500 transition-all"
                    >
                      <Trash2 size={14} />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
              {contacts.length === 0 && (
                <div className="text-center py-8 space-y-2">
                  <Users size={24} className="mx-auto text-slate-200" />
                  <p className="text-xs text-slate-400">No recipients added yet</p>
                </div>
              )}
            </div>
          </section>

          <button 
            onClick={startCampaign}
            disabled={isSending || contacts.length === 0 || !message || status !== 'connected' || isOverLimit}
            className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-bold shadow-lg shadow-emerald-500/20 hover:bg-emerald-600 transition-all disabled:opacity-50 disabled:shadow-none flex items-center justify-center gap-2"
          >
            {isSending ? <Loader2 className="animate-spin" /> : <Send size={18} />}
            {isSending ? 'Campaign in Progress...' : 'Launch Campaign'}
          </button>

          <AnimatePresence>
            {campaignFinished && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center gap-3"
              >
                <div className="w-8 h-8 bg-emerald-500 rounded-full flex items-center justify-center text-white shrink-0">
                  <CheckCircle2 size={18} />
                </div>
                <div>
                  <p className="text-sm font-bold text-emerald-900">Campaign Finished!</p>
                  <p className="text-xs text-emerald-700">All messages have been processed successfully.</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Column: Real-time Feed */}
        <div className="lg:col-span-7 space-y-6">
          <section className="glass-panel rounded-2xl p-6 h-full flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2 text-slate-900 font-semibold">
                <Clock size={18} className="text-emerald-500" />
                <h2>Live Activity Feed</h2>
              </div>
              <div className="flex items-center gap-4 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                  Pending: {contacts.filter(c => c.status === 'pending').length}
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Sent: {contacts.filter(c => c.status === 'sent').length}
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  Failed: {contacts.filter(c => c.status === 'failed').length}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
              {contacts.map((contact) => (
                <div 
                  key={contact.id}
                  className={cn(
                    "p-4 rounded-2xl border transition-all flex items-center justify-between",
                    contact.status === 'sent' ? "bg-emerald-50/50 border-emerald-100" :
                    contact.status === 'failed' ? "bg-red-50/50 border-red-100" :
                    contact.status === 'sending' ? "bg-amber-50/50 border-amber-100 animate-pulse" :
                    "bg-white border-slate-100"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      "w-10 h-10 rounded-full flex items-center justify-center",
                      contact.status === 'sent' ? "bg-emerald-100 text-emerald-600" :
                      contact.status === 'failed' ? "bg-red-100 text-red-600" :
                      contact.status === 'sending' ? "bg-amber-100 text-amber-600" :
                      "bg-slate-100 text-slate-400"
                    )}>
                      {contact.status === 'sent' ? <CheckCircle2 size={20} /> :
                       contact.status === 'failed' ? <XCircle size={20} /> :
                       contact.status === 'sending' ? <Loader2 size={20} className="animate-spin" /> :
                       <Smartphone size={20} />}
                    </div>
                    <div>
                      <p className="text-sm font-bold">{contact.name}</p>
                      <p className="text-xs text-slate-500 font-mono">{contact.number}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className={cn(
                      "status-badge",
                      contact.status === 'sent' ? "bg-emerald-100 text-emerald-700" :
                      contact.status === 'failed' ? "bg-red-100 text-red-700" :
                      contact.status === 'sending' ? "bg-amber-100 text-amber-700" :
                      "bg-slate-100 text-slate-500"
                    )}>
                      {contact.status}
                    </span>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {contact.status === 'sent' ? 'Delivered via WhatsApp' : 
                       contact.status === 'failed' ? 'Check number format' :
                       contact.status === 'sending' ? 'Sending...' : 'Waiting in queue'}
                    </p>
                  </div>
                </div>
              ))}
              {contacts.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-50">
                  <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center text-slate-300">
                    <Clock size={32} />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">No Activity Yet</p>
                    <p className="text-xs">Add recipients and launch a campaign to see live updates.</p>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* QR Modal */}
      <AnimatePresence>
        {showQrModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm"
              onClick={() => setShowQrModal(false)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl text-center space-y-6"
            >
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-slate-900">Connect WhatsApp</h3>
                <p className="text-sm text-slate-500">Scan this QR code with your WhatsApp mobile app to link your device.</p>
              </div>

              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 flex items-center justify-center aspect-square relative">
                {qr ? (
                  <img src={qr} alt="WhatsApp QR Code" className="w-full h-full" />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-slate-400">
                    <Loader2 size={48} className="animate-spin" />
                    <p className="text-xs font-medium">Generating QR Code...</p>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex items-start gap-3 text-left bg-emerald-50 p-4 rounded-xl border border-emerald-100">
                  <AlertCircle size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-emerald-900">How to link:</p>
                    <ol className="text-[10px] text-emerald-800 list-decimal list-inside space-y-1">
                      <li>Open WhatsApp on your phone</li>
                      <li>Tap Menu or Settings and select Linked Devices</li>
                      <li>Tap on Link a Device</li>
                      <li>Point your phone to this screen to scan the code</li>
                    </ol>
                  </div>
                </div>

                <button 
                  onClick={() => setShowQrModal(false)}
                  className="w-full py-3 text-sm font-bold text-slate-400 hover:text-slate-600 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="py-4 px-6 border-t bg-white text-center">
        <p className="text-[10px] text-slate-400 font-medium uppercase tracking-widest">
          WhatsApp Bulk Sender Pro • Real-time API Integration • v1.0.0
        </p>
      </footer>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #E2E8F0;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #CBD5E1;
        }
      `}</style>
    </div>
  );
}
