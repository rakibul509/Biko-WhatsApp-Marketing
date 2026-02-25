import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import QRCode from 'qrcode';
import makeWASocket, { 
    DisconnectReason, 
    useMultiFileAuthState, 
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    proto
} from '@whiskeysockets/baileys';
import pino from 'pino';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logger = pino({ level: 'silent' });

// Ensure uploads directory exists
if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads');
}

const upload = multer({ dest: 'uploads/' });

async function startServer() {
    const app = express();
    const httpServer = createServer(app);
    const io = new Server(httpServer, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"]
        }
    });

    const PORT = 3000;

    // WhatsApp Session State
    let sock: any = null;
    let qrCode: string | null = null;
    let connectionStatus: 'connecting' | 'open' | 'close' | 'qr' = 'close';

    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
    const { version } = await fetchLatestBaileysVersion();

    async function connectToWhatsApp() {
        sock = makeWASocket({
            version,
            printQRInTerminal: false,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, logger),
            },
            logger,
        });

        sock.ev.on('connection.update', async (update: any) => {
            const { connection, lastDisconnect, qr } = update;
            
            if (qr) {
                qrCode = await QRCode.toDataURL(qr);
                connectionStatus = 'qr';
                io.emit('whatsapp:qr', qrCode);
            }

            if (connection === 'close') {
                const shouldReconnect = (lastDisconnect?.error as any)?.output?.statusCode !== DisconnectReason.loggedOut;
                connectionStatus = 'close';
                qrCode = null;
                io.emit('whatsapp:status', { status: 'close' });
                if (shouldReconnect) {
                    connectToWhatsApp();
                }
            } else if (connection === 'open') {
                connectionStatus = 'open';
                qrCode = null;
                io.emit('whatsapp:status', { status: 'open' });
            }
        });

        sock.ev.on('creds.update', saveCreds);
    }

    // Initialize WhatsApp
    connectToWhatsApp();

    app.use(express.json());

    // API Routes
    app.get('/api/status', (req, res) => {
        res.json({ status: connectionStatus, qr: qrCode });
    });

    app.post('/api/upload-csv', upload.single('file'), (req, res) => {
        console.log('CSV Upload Request received');
        const file = (req as any).file;
        if (!file) {
            console.log('No file in request');
            return res.status(400).json({ error: 'No file uploaded' });
        }
        
        console.log(`Processing file: ${file.originalname}, size: ${file.size}`);
        
        try {
            const fileContent = fs.readFileSync(file.path, 'utf-8');
            
            // Try to detect delimiter
            let delimiter = ',';
            if (fileContent.includes(';') && !fileContent.includes(',')) delimiter = ';';
            if (fileContent.includes('\t') && !fileContent.includes(',')) delimiter = '\t';

            // First parse with columns: true to see if we can find headers
            let records = [];
            try {
                records = parse(fileContent, {
                    columns: true,
                    skip_empty_lines: true,
                    trim: true,
                    bom: true,
                    delimiter
                });
            } catch (e) {
                console.log('Parse with columns:true failed, trying without headers');
            }

            let contacts = [];

            if (records.length > 0) {
                const firstRow = records[0];
                const keys = Object.keys(firstRow);
                const nameKey = keys.find(k => k.toLowerCase().includes('name'));
                const phoneKey = keys.find(k => {
                    const lowK = k.toLowerCase();
                    return lowK.includes('phone') || lowK.includes('number') || lowK.includes('mobile') || lowK.includes('whatsapp') || lowK.includes('contact');
                });

                if (nameKey || phoneKey) {
                    console.log(`Found headers: name=${nameKey}, phone=${phoneKey}`);
                    contacts = records.map((row: any) => {
                        const rawNumber = phoneKey ? String(row[phoneKey]).replace(/\D/g, '') : '';
                        return {
                            name: nameKey ? row[nameKey] : 'Unknown',
                            number: rawNumber
                        };
                    });
                }
            }

            // Fallback: If no headers found or no contacts extracted, try positional parsing
            if (contacts.length === 0) {
                console.log('No headers found, falling back to positional parsing');
                const rawRecords = parse(fileContent, {
                    columns: false,
                    skip_empty_lines: true,
                    trim: true,
                    bom: true,
                    delimiter
                });

                contacts = rawRecords.map((row: any) => {
                    // Assume first column is name, second is phone
                    // Or if only one column, assume it's phone
                    if (row.length >= 2) {
                        return {
                            name: row[0] || 'Unknown',
                            number: String(row[1] || '').replace(/\D/g, '')
                        };
                    } else if (row.length === 1) {
                        return {
                            name: 'Unknown',
                            number: String(row[0] || '').replace(/\D/g, '')
                        };
                    }
                    return null;
                }).filter(Boolean);
            }

            // Final filter for valid numbers
            const validContacts = contacts.filter((c: any) => c.number && c.number.length >= 8);
            
            console.log(`Extracted ${validContacts.length} valid contacts`);

            if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
            res.json(validContacts);
        } catch (error) {
            console.error('CSV Parse Error:', error);
            if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
            res.status(500).json({ error: 'Failed to parse CSV' });
        }
    });

    app.post('/api/send-campaign', async (req, res) => {
        const { recipients, messageTemplate, attachments } = req.body;

        if (connectionStatus !== 'open') {
            return res.status(400).json({ error: 'WhatsApp not connected' });
        }

        res.json({ status: 'started' });

        for (let i = 0; i < recipients.length; i++) {
            const recipient = recipients[i];
            const personalizedMessage = messageTemplate.replace(/{name}/g, recipient.name);
            const jid = `${recipient.number}@s.whatsapp.net`;

            try {
                const logData = { 
                    timestamp: new Date().toISOString(),
                    type: 'info',
                    message: `Preparing message for ${recipient.name} (${recipient.number})`
                };
                io.emit('monitor:log', logData);

                io.emit('campaign:progress', { 
                    index: i, 
                    status: 'sending',
                    recipient: recipient.number 
                });

                // Simulate a small delay to avoid spam detection
                await new Promise(resolve => setTimeout(resolve, 2000));

                if (attachments && attachments.length > 0) {
                    io.emit('monitor:log', { 
                        timestamp: new Date().toISOString(),
                        type: 'info',
                        message: `Sending ${attachments.length} attachment(s) to ${recipient.number}`
                    });
                    for (const attachment of attachments) {
                        if (attachment.type === 'image') {
                            await sock.sendMessage(jid, { 
                                image: { url: attachment.url }, 
                                caption: personalizedMessage 
                            });
                        } else if (attachment.type === 'document') {
                            await sock.sendMessage(jid, { 
                                document: { url: attachment.url }, 
                                fileName: attachment.name,
                                caption: personalizedMessage 
                            });
                        }
                    }
                } else {
                    await sock.sendMessage(jid, { text: personalizedMessage });
                }

                io.emit('campaign:progress', { 
                    index: i, 
                    status: 'sent',
                    recipient: recipient.number 
                });

                io.emit('monitor:log', { 
                    timestamp: new Date().toISOString(),
                    type: 'success',
                    message: `Successfully sent to ${recipient.number}`
                });
            } catch (error: any) {
                console.error('Failed to send message:', error);
                io.emit('campaign:progress', { 
                    index: i, 
                    status: 'failed',
                    recipient: recipient.number,
                    error: 'Failed to send'
                });
                io.emit('monitor:log', { 
                    timestamp: new Date().toISOString(),
                    type: 'error',
                    message: `Failed to send to ${recipient.number}: ${error.message || 'Unknown error'}`
                });
            }
        }

        io.emit('campaign:finished');
    });

    // Vite middleware for development
    if (process.env.NODE_ENV !== 'production') {
        const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: 'spa',
        });
        app.use(vite.middlewares);
    } else {
        app.use(express.static(path.join(__dirname, 'dist')));
        app.get('*', (req, res) => {
            res.sendFile(path.join(__dirname, 'dist/index.html'));
        });
    }

    httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}

startServer();
