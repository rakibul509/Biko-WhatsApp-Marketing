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

const diskStorage = multer.diskStorage({
    destination: 'uploads/',
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const uploadDisk = multer({ 
    storage: diskStorage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit for attachments
});

const storage = multer.memoryStorage();
const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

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
    app.use('/uploads', express.static('uploads'));

    // API Routes
    app.get('/api/status', (req, res) => {
        res.json({ status: connectionStatus, qr: qrCode });
    });

    app.post('/api/upload-attachment', uploadDisk.single('file'), (req, res) => {
        const file = (req as any).file;
        if (!file) return res.status(400).json({ error: 'No file uploaded' });
        
        const fileUrl = `/uploads/${file.filename}`;
        res.json({ 
            url: fileUrl,
            name: file.originalname,
            type: file.mimetype.startsWith('image/') ? 'image' : 'document'
        });
    });

    app.post('/api/upload-csv', (req, res, next) => {
        console.log('CSV Upload Request received');
        upload.single('file')(req, res, (err) => {
            if (err) {
                console.error('Multer error:', err);
                return res.status(400).json({ error: `File upload error: ${err.message}` });
            }
            next();
        });
    }, (req, res) => {
        const file = (req as any).file;
        if (!file) {
            console.log('No file in request');
            return res.status(400).json({ error: 'No file uploaded' });
        }
        
        console.log(`Processing file: ${file.originalname}, size: ${file.size}`);
        
        try {
            const fileContent = file.buffer.toString('utf-8');
            
            // Better delimiter detection
            const delimiters = [',', ';', '\t', '|'];
            const counts = delimiters.map(d => ({
                delimiter: d,
                count: (fileContent.match(new RegExp(`\\${d}`, 'g')) || []).length
            }));
            
            // Sort by count descending and pick the most frequent one
            const detected = counts.sort((a, b) => b.count - a.count)[0];
            const delimiter = detected.count > 0 ? detected.delimiter : ',';

            console.log(`Detected delimiter: "${delimiter}" (count: ${detected.count})`);

            // Common options for loose parsing
            const parseOptions = {
                skip_empty_lines: true,
                trim: true,
                bom: true,
                delimiter,
                relax_column_count: true,
                skip_records_with_error: true
            };

            // First parse with columns: true to see if we can find headers
            let records = [];
            try {
                records = parse(fileContent, {
                    ...parseOptions,
                    columns: true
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
                        const rawNumber = phoneKey ? String(row[phoneKey] || '').replace(/\D/g, '') : '';
                        return {
                            name: nameKey ? (row[nameKey] || 'Unknown') : 'Unknown',
                            number: rawNumber
                        };
                    });
                }
            }

            // Fallback: If no headers found or no contacts extracted, try positional parsing
            if (contacts.length === 0) {
                console.log('No matching headers (Name/Phone) found. Attempting to read columns by position...');
                try {
                    const rawRecords = parse(fileContent, {
                        ...parseOptions,
                        columns: false
                    });

                    contacts = rawRecords.map((row: any, index: number) => {
                        if (!Array.isArray(row)) return null;
                        // Skip first row if it looks like headers but we couldn't match them
                        if (index === 0 && isNaN(Number(String(row[row.length-1]).replace(/\D/g, '')))) {
                            return null;
                        }
                        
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
                } catch (e) {
                    console.error('Positional parse failed:', e);
                }
            }

            // Final filter for valid numbers
            const validContacts = contacts.filter((c: any) => c.number && c.number.length >= 8);
            
            console.log(`Extracted ${validContacts.length} valid contacts`);

            res.json(validContacts);
        } catch (error: any) {
            console.error('CSV Parse Error:', error);
            res.status(500).json({ error: `Failed to parse CSV: ${error.message}` });
        }
    });

    app.post('/api/send-campaign', async (req, res) => {
        const { recipients, messageTemplate, attachments } = req.body;

        if (connectionStatus !== 'open' || !sock) {
            return res.status(400).json({ error: 'WhatsApp not connected or session not ready' });
        }

        res.json({ status: 'started' });

        for (let i = 0; i < recipients.length; i++) {
            // Check connection status before each message
            if (connectionStatus !== 'open' || !sock) {
                const errorMsg = 'Campaign paused: WhatsApp connection lost';
                io.emit('monitor:log', { 
                    timestamp: new Date().toISOString(),
                    type: 'error',
                    message: errorMsg
                });
                io.emit('campaign:progress', { 
                    index: i, 
                    status: 'error',
                    recipient: recipients[i].number,
                    error: 'Connection Lost'
                });
                break; // Stop the campaign
            }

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
                        let mediaSource: any = { url: attachment.url };
                        
                        // If it's a local upload, use the absolute file path
                        if (attachment.url.startsWith('/uploads/')) {
                            const fileName = attachment.url.replace('/uploads/', '');
                            const filePath = path.join(__dirname, 'uploads', fileName);
                            if (fs.existsSync(filePath)) {
                                mediaSource = fs.readFileSync(filePath);
                            }
                        }

                        if (attachment.type === 'image') {
                            await sock.sendMessage(jid, { 
                                image: mediaSource, 
                                caption: personalizedMessage 
                            });
                        } else if (attachment.type === 'document') {
                            await sock.sendMessage(jid, { 
                                document: mediaSource, 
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

    // Catch-all for API routes that don't match
    app.all('/api/*', (req, res) => {
        res.status(404).json({ error: `API route not found: ${req.method} ${req.url}` });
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
